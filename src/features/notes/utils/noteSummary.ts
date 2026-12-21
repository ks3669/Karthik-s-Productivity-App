import type { NoteItem } from '../../../domain/notes/types';

const TRAILING_DANGLING_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'to',
  'of',
  'in',
  'on',
  'at',
  'by',
  'for',
  'with',
  'from',
  'about',
  'and',
  'or',
  'but',
  'as',
  'he',
  'she',
  'they',
  'we',
  'it',
  'who',
  'which',
  'that',
  'focuses',
  'enjoys',
  'includes',
  'covers'
]);

function trimDanglingEnd(text: string): string {
  const words = text.replace(/[,:;.\s]+$/g, '').trim().split(/\s+/).filter(Boolean);
  while (words.length > 1 && TRAILING_DANGLING_WORDS.has(words[words.length - 1].toLowerCase())) {
    words.pop();
  }
  return words.join(' ');
}

function splitListPhrase(phrase: string, maxItems = 3): string[] {
  const cleaned = phrase
    .replace(/[.!?]+$/g, '')
    .replace(/,\s*and\s+/gi, ', ')
    .replace(/\s+and\s+/gi, ', ');

  const rawItems = cleaned
    .split(',')
    .map((part) =>
      part
        .trim()
        .replace(/^(?:building|taking|exploring|discovering|managing|creating|using)\s+/i, '')
        .replace(/\s+(?:across|with)\s+.+$/i, (m) => (m.length > 26 ? '' : m))
        .trim()
    )
    .filter((item) => item.length > 1);

  return rawItems.slice(0, maxItems).map((item) => trimDanglingEnd(item)).filter(Boolean);
}

function joinNaturalItems(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function trimAtCleanBoundary(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return trimDanglingEnd(clean);
  const sliced = clean.slice(0, maxChars);
  const commaIdx = sliced.lastIndexOf(',');
  if (commaIdx > maxChars * 0.45) {
    return trimDanglingEnd(sliced.slice(0, commaIdx));
  }
  const wordBoundary = sliced.replace(/\s+\S*$/, '').trim();
  return trimDanglingEnd(wordBoundary || sliced);
}

function directItemText(el: Element): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('ol, ul').forEach((sub) => sub.remove());
  return (clone.textContent || '').replace(/\s+/g, ' ').trim();
}

export function isNoteEffectivelyEmpty(title: string, html: string): boolean {
  if ((title || '').replace(/\u00a0/g, ' ').trim().length > 0) {
    return false;
  }
  const rawHtml = (html || '').trim();
  if (!rawHtml) return true;

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const text = (doc.body.textContent || '').replace(/\u00a0/g, ' ').trim();
  return text.length === 0;
}

export function getNoteWordCount(html: string): number {
  if (!html || !html.trim()) return 0;
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.body.querySelectorAll('p, div, li, ol, ul, h1, h2, h3, br').forEach((el) => {
    el.before(' ');
    el.after(' ');
  });
  const txt = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  return txt ? txt.split(/\s+/).length : 0;
}

function trySummarizeBioProse(rawSentences: string[]): string | null {
  if (rawSentences.length === 0) return null;
  const sentences = rawSentences.map((s) => s.replace(/[.!?]+$/g, '').trim()).filter(Boolean);
  const first = sentences[0];
  if (!first) return null;

  const bioMatch = first.match(
    /^([A-Z][\w.'-]*(?:\s+[A-Z][\w.'-]*){0,4})\s+(?:is|works as)\s+(?:an?\s+)?([^.;]+)$/
  );
  if (!bioMatch) return null;

  const subject = bioMatch[1].trim();
  let roleClause = bioMatch[2]
    .replace(/\s+(?:with a background|from|who)\b.+$/i, '')
    .trim();
  roleClause = trimAtCleanBoundary(roleClause, 56);
  if (!subject || !roleClause) return null;

  let focusItems: string[] = [];
  let interestItems: string[] = [];

  for (const s of sentences.slice(1)) {
    const focusMatch = s.match(
      /(?:focuses on|specializes in|works on|builds|focused on)\s+(.+)$/i
    );
    if (focusMatch && focusItems.length === 0) {
      focusItems = splitListPhrase(focusMatch[1], 3);
      continue;
    }
    const interestMatch = s.match(/(?:enjoys|likes|loves|hobbies include)\s+(.+)$/i);
    if (interestMatch && interestItems.length === 0) {
      interestItems = splitListPhrase(interestMatch[1], 3);
    }
  }

  let summary = `Profiles ${subject}, a ${roleClause}`;
  if (focusItems.length > 0) {
    summary += ` focusing on ${joinNaturalItems(focusItems)}`;
  }
  if (interestItems.length > 0) {
    summary += `, with personal interests in ${joinNaturalItems(interestItems)}`;
  }
  return `${summary.replace(/[,\s]+$/, '')}.`;
}

function summarizeGeneralProse(sentences: string[]): string {
  const bio = trySummarizeBioProse(sentences);
  if (bio) return bio;

  const cleaned = sentences
    .map((s) =>
      s
        .replace(/^(?:remember to|make sure to|don't forget to|note that|today we|overall,)\s+/i, '')
        .replace(/^(?:based in|outside of)\s+[^,]+,\s*/i, '')
        .replace(/[.!?]+$/g, '')
        .trim()
    )
    .filter(Boolean);

  if (cleaned.length === 0) {
    return 'Brief personal note with saved text.';
  }

  if (cleaned.length === 1) {
    const single = trimAtCleanBoundary(cleaned[0], 115);
    if (single.split(/\s+/).length <= 5) {
      return `Brief note capturing “${single}”.`;
    }
    const lowerLead =
      /^[A-Z][a-z]/.test(single) && !/^[A-Z][a-z]+ [A-Z]/.test(single)
        ? single.charAt(0).toLowerCase() + single.slice(1)
        : single;
    return `Notes ${lowerLead}.`;
  }

  const primary = trimAtCleanBoundary(cleaned[0], 68);
  const secondary = trimAtCleanBoundary(cleaned[1], 58);
  const normalizeClause = (c: string) =>
    /^[A-Z][a-z]/.test(c) && !/^[A-Z][a-z]+ [A-Z]/.test(c)
      ? c.charAt(0).toLowerCase() + c.slice(1)
      : c;

  return `Covers ${normalizeClause(primary)}, along with ${normalizeClause(secondary)}.`;
}

/**
 * Generates a semantic, readable 1-sentence summary of a note without awkward
 * mid-clause truncation or mangled proper nouns.
 */
export function summarizeNoteOneSentence(note: Pick<NoteItem, 'title' | 'html'>): string {
  const rawHtml = (note.html || '').trim();
  if (!rawHtml) {
    return 'Blank note ready for writing or checklists.';
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  const headings = Array.from(doc.body.querySelectorAll('h1, h2'))
    .map((h) => (h.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const openTasks: string[] = [];
  let doneTasks = 0;

  doc.body.querySelectorAll('li[data-type="taskItem"]').forEach((item) => {
    const txt = directItemText(item);
    if (!txt) return;
    if (item.getAttribute('data-checked') === 'true') {
      doneTasks += 1;
    } else {
      openTasks.push(trimAtCleanBoundary(txt, 46));
    }
  });

  doc.body.querySelectorAll('.note-check-row').forEach((row) => {
    const cb = row.querySelector('input[type="checkbox"]');
    const txt = (row.querySelector('.note-check-text')?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!txt) return;
    if (cb?.hasAttribute('checked')) {
      doneTasks += 1;
    } else {
      openTasks.push(trimAtCleanBoundary(txt, 46));
    }
  });

  const listItems = Array.from(
    doc.body.querySelectorAll('ol > li, ul:not([data-type="taskList"]) > li')
  )
    .map((li) => trimAtCleanBoundary(directItemText(li), 48))
    .filter(Boolean);

  const totalTasks = openTasks.length + doneTasks;
  if (totalTasks > 0) {
    const sectionTopic = headings[0] ? `${trimAtCleanBoundary(headings[0], 36)} checklist` : 'Checklist';
    if (openTasks.length > 0) {
      const taskPreview = joinNaturalItems(openTasks.slice(0, 2));
      return `${sectionTopic} with ${openTasks.length} open ${openTasks.length === 1 ? 'task' : 'tasks'}, including ${taskPreview}.`;
    }
    return `Completed ${sectionTopic} covering ${doneTasks} ${doneTasks === 1 ? 'item' : 'items'}.`;
  }

  if (headings.length > 0 || listItems.length > 0) {
    const leadHeading = headings[0] ? trimAtCleanBoundary(headings[0], 40) : '';
    const itemPreview = joinNaturalItems(listItems.slice(0, 2));
    if (leadHeading && itemPreview) {
      return `Structured outline on ${leadHeading} covering ${itemPreview}.`;
    }
    if (leadHeading) {
      return `Structured note organized under ${joinNaturalItems(headings.slice(0, 2))}.`;
    }
    if (itemPreview) {
      return `Structured ${listItems.length}-item list covering ${itemPreview}.`;
    }
  }

  const proseBlocks = Array.from(doc.body.querySelectorAll(':scope > p, :scope > div'))
    .filter((el) => !el.classList.contains('note-check-row') && !el.querySelector('ol, ul'))
    .map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const fullText = proseBlocks.join(' ').trim() || (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  const sentences = fullText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return summarizeGeneralProse(sentences);
}

export function formatMmDdYyyy(ts: number): string {
  const dt = new Date(ts);
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

export function formatNoteUpdatedLabel(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
