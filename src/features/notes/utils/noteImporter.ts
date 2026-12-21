import { readArchive } from '../../../core/security/readArchive';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { getValidSupabaseAccessToken } from '../../../core/auth/supabaseAuthAdapter';
import { escapeHtml, sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import { isCloudSyncConfigured } from '../../../core/storage/cloudSyncAdapter';
import { toIsoDate } from '../../../domain/reminders/schedule';
import {
  cleanConversationalNoiseLine,
  cleanReminderTitle,
  detectDateAndTag
} from '../../../domain/reminders/parseReminder';

export interface ExtractedReminderCandidate {
  id: string;
  title: string;
  date: string | null;
  time: string | null;
  tag: 'General' | 'Today' | 'Urgent';
  selected: boolean;
}

export interface ImportedNoteResult {
  title: string;
  html: string;
  reminders: ExtractedReminderCandidate[];
  source: 'normal' | 'local' | 'gemini' | 'openai' | 'ollama';
  cached?: boolean;
}

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_AI_INPUT_CHARS = 6000;
export const TIDY_LIMIT_MESSAGE =
  'Select up to 6,000 characters to tidy at a time. For long imports, use Normal Import first.';

function formatInlineMarkdown(raw: string): string {
  let s = escapeHtml(raw);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return s;
}

/**
 * Pure client-side Markdown / plain-text -> TipTap-compatible HTML converter ($0 cost).
 * Supports # / ## / ### headings, - [ ] / - [x] task checklists, bullet lists, and 1. ordered lists.
 */
export function markdownToTipTapHtml(rawInput: string): string {
  const normalized = rawInput.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';

  const lines = normalized.split('\n');
  const out: string[] = [];
  let activeList: 'ul' | 'ol' | 'task' | null = null;

  const closeList = () => {
    if (activeList === 'task' || activeList === 'ul') {
      out.push('</ul>');
    } else if (activeList === 'ol') {
      out.push('</ol>');
    }
    activeList = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      closeList();
      out.push(`<h3>${formatInlineMarkdown(h3[1].trim())}</h3>`);
      continue;
    }

    const h2 = trimmed.match(/^##\s+(.+)$/);
    if (h2) {
      closeList();
      out.push(`<h2>${formatInlineMarkdown(h2[1].trim())}</h2>`);
      continue;
    }

    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      closeList();
      out.push(`<h1>${formatInlineMarkdown(h1[1].trim())}</h1>`);
      continue;
    }

    const taskMatch = trimmed.match(/^(?:[-*+]\s*)?\[([ xX])\]\s+(.+)$/) ||
      trimmed.match(/^([☐☑✓✔])\s+(.+)$/);
    if (taskMatch) {
      if (activeList !== 'task') {
        closeList();
        out.push('<ul data-type="taskList">');
        activeList = 'task';
      }
      const checked =
        taskMatch[1].toLowerCase() === 'x' ||
        taskMatch[1] === '☑' ||
        taskMatch[1] === '✓' ||
        taskMatch[1] === '✔';
      out.push(
        `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><p>${formatInlineMarkdown(taskMatch[2].trim())}</p></li>`
      );
      continue;
    }

    const olMatch = trimmed.match(/^\d+(?:\.\d+)*[.)]\s+(.+)$/);
    if (olMatch) {
      if (activeList !== 'ol') {
        closeList();
        out.push('<ol>');
        activeList = 'ol';
      }
      out.push(`<li><p>${formatInlineMarkdown(olMatch[1].trim())}</p></li>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*+•]\s+(.+)$/);
    if (ulMatch) {
      if (activeList !== 'ul') {
        closeList();
        out.push('<ul>');
        activeList = 'ul';
      }
      out.push(`<li><p>${formatInlineMarkdown(ulMatch[1].trim())}</p></li>`);
      continue;
    }

    closeList();
    out.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  return sanitizeRichHtml(out.join(''));
}

export function stripFileExtension(filename: string): string {
  return filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export function inferTitleFromContent(text: string, fallback = 'Imported Note'): string {
  const firstLine = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .find(Boolean);
  if (!firstLine) return fallback;
  return firstLine.length > 72 ? `${firstLine.slice(0, 69).trim()}...` : firstLine;
}

export function prepareTextForPrettify(rawText: string) {
  if (rawText.trim().length > MAX_AI_INPUT_CHARS) throw new Error(TIDY_LIMIT_MESSAGE);
  const cleaned = rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*(?:page\s+\d+(?:\s+of\s+\d+)?|\d+\s*\/\s*\d+)\s*$/i.test(line))
    .map((line) => cleanConversationalNoiseLine(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (cleaned.length > MAX_AI_INPUT_CHARS) throw new Error(TIDY_LIMIT_MESSAGE);
  if (!cleaned) throw new Error('No text to format. Your original is unchanged.');
  return { compactText: cleaned };
}

/**
 * Pure local $0 prettifier + deadline extractor used offline, for Guests, or as fallback.
 */
export function localPrettifyAndExtract(
  rawTitle: string,
  rawText: string,
  refDate = new Date()
): ImportedNoteResult {
  const { compactText } = prepareTextForPrettify(rawText);
  const title = rawTitle.trim() || inferTitleFromContent(compactText);
  const lines = compactText.split('\n');

  const mdLines: string[] = [];
  const reminders: ExtractedReminderCandidate[] = [];
  const seenTitles = new Set<string>();

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      mdLines.push('');
      continue;
    }

    const isHeadingCandidate =
      !/^[-*+•#\d☐☑]/.test(trimmed) &&
      !trimmed.startsWith('[') &&
      trimmed.length <= 54 &&
      (trimmed === trimmed.toUpperCase() || trimmed.endsWith(':')) &&
      /[a-zA-Z]/.test(trimmed);

    if (isHeadingCandidate && !/^https?:/i.test(trimmed)) {
      mdLines.push(`## ${trimmed.replace(/:$/, '')}`);
      continue;
    }

    const todoPrefix = trimmed.match(/^(?:todo|action|task)\s*:\s*(.+)$/i);
    if (todoPrefix) {
      const taskText = todoPrefix[1].trim();
      mdLines.push(`- [ ] ${taskText}`);
      const cleanedTitle = cleanReminderTitle(taskText);
      if (
        cleanedTitle.length >= 4 &&
        !seenTitles.has(cleanedTitle.toLowerCase()) &&
        reminders.length < 8
      ) {
        seenTitles.add(cleanedTitle.toLowerCase());
        const meta = detectDateAndTag(taskText, refDate);
        reminders.push({
          id: `rem_imp_${reminders.length + 1}`,
          title: cleanedTitle,
          date: meta.date,
          time: meta.time,
          tag: meta.tag,
          selected: true
        });
      }
      continue;
    }

    mdLines.push(trimmed);

    const hasDeadlineSignal =
      /\b(due|deadline|submit|turn in|deliver|pay|renew|book|schedule|appointment|dentist|doctor|call|meeting|mock|interview|exam|quiz|assignment|follow up)\b/i.test(
        trimmed
      );
    const isPassiveResearchLine =
      /\b(?:look\s+up|look\s+into|brain\s+dump|random\s+notes?)\b/i.test(trimmed);
    const meta = detectDateAndTag(trimmed, refDate);
    if (hasDeadlineSignal && !isPassiveResearchLine && reminders.length < 8) {
      const cleanTask = cleanReminderTitle(trimmed);
      if (cleanTask.length >= 4 && !seenTitles.has(cleanTask.toLowerCase())) {
        seenTitles.add(cleanTask.toLowerCase());
        reminders.push({
          id: `rem_imp_${reminders.length + 1}`,
          title: cleanTask,
          date: meta.date,
          time: meta.time,
          tag: meta.tag,
          selected: true
        });
      }
    }
  }

  return {
    title,
    html: markdownToTipTapHtml(mdLines.join('\n')),
    reminders,
    source: 'local'
  };
}

async function extractDocxText(file: File, signal?: AbortSignal): Promise<string> {
  const archive = await readArchive(file, {
    maxEntries: 2000,
    maxBytes: 8 * 1024 * 1024,
    accepts: name => name === 'word/document.xml',
    advice: 'Export the document as plain text and import that file.'
  }, signal);
  const document = archive.get('word/document.xml');
  if (!document) throw new Error('Could not find Word document content inside this .docx file.');
  const xml = await document.text();
  signal?.throwIfAborted();
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('The Word document is damaged.');
  const paragraphs = Array.from(doc.getElementsByTagName('w:p'));
  const lines: string[] = [];

  for (const p of paragraphs) {
    const pStyle = p.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') || '';
    const isList = p.getElementsByTagName('w:numPr').length > 0;
    const textRuns = Array.from(p.getElementsByTagName('w:t'))
      .map((el) => el.textContent || '')
      .join('')
      .trim();
    if (!textRuns) {
      lines.push('');
      continue;
    }

    if (/heading1|title/i.test(pStyle)) {
      lines.push(`# ${textRuns}`);
    } else if (/heading2|subtitle/i.test(pStyle)) {
      lines.push(`## ${textRuns}`);
    } else if (/heading3/i.test(pStyle)) {
      lines.push(`### ${textRuns}`);
    } else if (isList) {
      lines.push(`- ${textRuns}`);
    } else {
      lines.push(textRuns);
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function extractPdfText(file: File): Promise<string> {
  const [pdfjs, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;

  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data });
  try {
    const doc = await task.promise;
    if (doc.numPages > 40) {
      throw new Error('Split this PDF into files of up to 40 pages each to import every page.');
    }
    return await readPdfPages(doc);
  } finally {
    await task.destroy();
  }
}

async function readPdfPages(doc: import('pdfjs-dist').PDFDocumentProxy) {
  const pages: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentY: number | null = null;
    let currentTokens: string[] = [];

    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue;
      const y = Math.round(item.transform?.[5] ?? 0);
      if (currentY !== null && Math.abs(y - currentY) > 4) {
        const line = currentTokens.join(' ').replace(/\s+/g, ' ').trim();
        if (line) lines.push(line);
        currentTokens = [];
      }
      currentY = y;
      currentTokens.push(item.str);
    }

    if (currentTokens.length > 0) {
      const line = currentTokens.join(' ').replace(/\s+/g, ' ').trim();
      if (line) lines.push(line);
    }

    if (lines.length > 0) {
      pages.push(lines.join('\n'));
    }
  }

  return pages.join('\n\n').trim();
}

/**
 * Parses .txt, .md, .docx, or .pdf cleanly inside the browser ($0 cost).
 */
export async function extractTextFromImportedFile(file: File, signal?: AbortSignal): Promise<{
  title: string;
  text: string;
  format: 'pdf' | 'docx' | 'md' | 'txt';
}> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('File is larger than 10 MB. Please choose a smaller document.');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const baseTitle = stripFileExtension(file.name) || 'Imported Note';

  if (ext === 'txt' || ext === 'md' || ext === 'markdown') {
    const text = (await file.text()).trim();
    return {
      title: inferTitleFromContent(text, baseTitle),
      text,
      format: ext === 'txt' ? 'txt' : 'md'
    };
  }

  if (ext === 'docx') {
    const text = await extractDocxText(file, signal);
    return {
      title: inferTitleFromContent(text, baseTitle),
      text,
      format: 'docx'
    };
  }

  if (ext === 'pdf') {
    const text = await extractPdfText(file);
    if (!text) {
      throw new Error('No selectable text found in this PDF (scanned image PDFs need OCR first).');
    }
    return {
      title: inferTitleFromContent(text, baseTitle),
      text,
      format: 'pdf'
    };
  }

  throw new Error('Unsupported file type. Please choose a .pdf, .docx, .md, or .txt file.');
}

// Keep only recent successful AI results in memory. Never persist private note HTML
// in session storage or reuse a temporary offline fallback after reconnecting.
const recent = new Map<string, { until: number; result: ImportedNoteResult }>();
if (typeof window !== 'undefined') {
  window.addEventListener('playground:storage-scope-changed', () => recent.clear());
}

export async function prettifyNoteWithCache(
  rawTitle: string,
  rawText: string
): Promise<ImportedNoteResult> {
  const clean = rawText.trim();
  const titleTrimmed = rawTitle.trim();
  const todayIso = toIsoDate(new Date());
  const { compactText } = prepareTextForPrettify(clean);
  const account = getActiveUserScopeId();
  const cacheKey = JSON.stringify([account, todayIso, titleTrimmed, compactText]);
  const cached = recent.get(cacheKey);
  if (cached && cached.until > Date.now()) {
    return structuredClone({ ...cached.result, cached: true });
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let canCallCloudAi = true;
  if (isCloudSyncConfigured()) {
    const token = await getValidSupabaseAccessToken();
    if (!token) {
      canCallCloudAi = false;
    } else {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  if (account !== getActiveUserScopeId()) throw new Error('Account changed. Please try again.');
  let finalResult: ImportedNoteResult | null = null;
  if (canCallCloudAi) {
    try {
      const res = await fetch('/api/prettify', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          todayIso,
          title: titleTrimmed,
          text: compactText
        })
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          available?: boolean;
          cached?: boolean;
          result?: {
            title?: string;
            markdown: string;
            source?: ImportedNoteResult['source'];
            reminders?: Array<{
              id: string;
              title: string;
              date: string | null;
              time: string | null;
              tag: 'General' | 'Today' | 'Urgent';
            }>;
          };
        };
        if (data.ok && data.available && data.result?.markdown) {
          const mappedReminders: ExtractedReminderCandidate[] = (
            data.result.reminders ?? []
          ).map((r, idx) => ({
            id: r.id || `rem_ai_${idx + 1}`,
            title: r.title,
            date: r.date ?? null,
            time: r.time ?? null,
            tag: r.tag || 'General',
            selected: true
          }));
          finalResult = {
            title: titleTrimmed || data.result.title || inferTitleFromContent(compactText),
            html: markdownToTipTapHtml(data.result.markdown),
            reminders: mappedReminders,
            source: data.result.source || 'gemini',
            cached: Boolean(data.cached)
          };
        }
      }
    } catch {
      // Fall through cleanly to local $0 structurer.
    }
  }

  if (account !== getActiveUserScopeId()) throw new Error('Account changed. Please try again.');
  if (!finalResult?.html) return localPrettifyAndExtract(titleTrimmed, clean, new Date());

  if (recent.size >= 8) recent.delete(recent.keys().next().value!);
  recent.set(cacheKey, { until: Date.now() + 30 * 60_000, result: structuredClone(finalResult) });
  return finalResult;
}
