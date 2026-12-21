import { readArchive } from '../../../core/security/readArchive';
import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import { toIsoDate } from '../../../domain/reminders/schedule';
import {
  cleanConversationalNoiseLine,
  cleanReminderTitle,
  detectDateAndTag
} from '../../../domain/reminders/parseReminder';
import type { CompactFilteredEmail, EmailReminderCandidate } from '../types';

const CHUNK_SIZE_BYTES = 2 * 1024 * 1024;
const MAX_EMAILS_FOR_AI = 18;
const MAX_TOTAL_SNIPPET_CHARS = 5600;
const MAX_ZIP_MBOX_BYTES = 250 * 1024 * 1024;

const PROMO_SKIP_RE =
  /\b(unsubscribe|opt[\s-]?out|manage\s+preferences|view\s+in\s+browser|flash\s+sale|%+\s*off|promo\s+code|coupon|weekly\s+digest|daily\s+digest|newsletter|privacy\s+policy\s+update|terms\s+of\s+service\s+update)\b/i;

const OTP_SKIP_RE =
  /\b(verification\s+code|one[\s-]?time\s+(?:pass(?:word|code)|pin)|security\s+code|\botp\b|confirm\s+your\s+email|2fa\s+code|sign[\s-]?in\s+code)\b/i;

const ACTION_SIGNAL_PATTERNS: Array<{ re: RegExp; weight: number }> = [
  { re: /\b(due|deadline|past\s+due|overdue|expires?|expiring|last\s+day)\b/i, weight: 4 },
  { re: /\b(invoice|bill|statement|payment|autopay|pay\s+by|balance\s+due|tuition|rent)\b/i, weight: 4 },
  { re: /\b(flight|boarding|itinerary|check[\s-]?in|reservation|booking|hotel|rental\s+car)\b/i, weight: 4 },
  { re: /\b(interview|appointment|dentist|doctor|clinic|meeting|calendar|invite|rsvp)\b/i, weight: 4 },
  { re: /\b(submit|turn\s+in|assignment|exam|quiz|project|renew|renewal|filing|tax|visa)\b/i, weight: 3 },
  { re: /\b(delivery|arriving|out\s+for\s+delivery|pickup|package|return\s+by)\b/i, weight: 3 },
  { re: /\b(action\s+required|urgent|important|reminder|follow\s+up|tomorrow|today)\b/i, weight: 2 },
  {
    re: /\b(?:\d{1,2}\/\d{1,2}|\d{1,2}(?::\d{2})?\s*(?:am|pm)|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i,
    weight: 2
  }
];

function decodeRfc2047Word(raw: string): string {
  return raw.replace(
    /=\?([^?]+)\?([bqBQ])\?([^?]*)\?=/g,
    (_, _charset: string, enc: string, payload: string) => {
      try {
        if (enc.toUpperCase() === 'B') {
          const bin = atob(payload);
          const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
          return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        }
        const spaced = payload.replace(/_/g, ' ');
        const bytes: number[] = [];
        for (let i = 0; i < spaced.length; i += 1) {
          if (spaced[i] === '=' && /^[0-9a-fA-F]{2}$/.test(spaced.slice(i + 1, i + 3))) {
            bytes.push(parseInt(spaced.slice(i + 1, i + 3), 16));
            i += 2;
          } else {
            bytes.push(spaced.charCodeAt(i));
          }
        }
        return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
      } catch {
        return payload;
      }
    }
  );
}

function decodeQuotedPrintable(input: string): string {
  const joined = input.replace(/=\r?\n/g, '');
  const outBytes: number[] = [];
  let hasNonAscii = false;

  for (let i = 0; i < joined.length; i += 1) {
    if (joined[i] === '=' && /^[0-9a-fA-F]{2}$/.test(joined.slice(i + 1, i + 3))) {
      const code = parseInt(joined.slice(i + 1, i + 3), 16);
      outBytes.push(code);
      if (code >= 128) hasNonAscii = true;
      i += 2;
    } else {
      outBytes.push(joined.charCodeAt(i) & 0xff);
    }
  }

  if (hasNonAscii) {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(outBytes));
    } catch {
      // Fall through cleanly.
    }
  }
  return joined.replace(/=([0-9a-fA-F]{2})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16))
  );
}

function stripEmailNoiseToText(rawBody: string, isHtml: boolean): string {
  let text = rawBody;
  if (isHtml) {
    const safeHtml = sanitizeRichHtml(
      rawBody
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<\/(p|div|li|tr|h[1-6]|br)>/gi, '\n')
    );
    const parser = new DOMParser();
    const doc = parser.parseFromString(safeHtml, 'text/html');
    text = doc.body.textContent || '';
  }

  // Drop quoted thread history ("On Mon, ... wrote:"), signatures, and tracking URLs.
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      if (l.startsWith('>')) return false;
      if (/^On\s+.+\s+wrote:\s*$/i.test(l)) return false;
      if (/^--\s*$/.test(l)) return false;
      if (/^Sent from my (?:iPhone|iPad|Android)/i.test(l)) return false;
      if (/^https?:\/\/\S+$/i.test(l)) return false;
      return true;
    });

  return lines
    .join(' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBodyTextFromMime(rawBody: string, contentTypeHeader: string, transferEnc: string): string {
  const lowerCt = contentTypeHeader.toLowerCase();
  const boundaryMatch = contentTypeHeader.match(/boundary=["']?([^"';\s]+)["']?/i);

  if (lowerCt.includes('multipart/') && boundaryMatch) {
    const boundary = boundaryMatch[1];
    const parts = rawBody.split(`--${boundary}`);
    let plainCandidate = '';
    let htmlCandidate = '';

    for (const part of parts) {
      if (!part.trim() || part.trim() === '--') continue;
      const splitIdx = part.search(/\r?\n\r?\n/);
      if (splitIdx < 0) continue;
      const partHeadersRaw = part.slice(0, splitIdx);
      const partBodyRaw = part.slice(splitIdx).replace(/^\r?\n\r?\n/, '');
      const partCt = (partHeadersRaw.match(/^Content-Type:\s*(.+)$/im)?.[1] || '').trim();
      const partEnc = (partHeadersRaw.match(/^Content-Transfer-Encoding:\s*(.+)$/im)?.[1] || '').trim();

      if (/multipart\//i.test(partCt)) {
        const nested = extractBodyTextFromMime(partBodyRaw, partCt, partEnc);
        if (nested && !plainCandidate) plainCandidate = nested;
        continue;
      }
      if (/text\/plain/i.test(partCt) && !plainCandidate) {
        plainCandidate = extractBodyTextFromMime(partBodyRaw, partCt, partEnc);
      } else if (/text\/html/i.test(partCt) && !htmlCandidate) {
        htmlCandidate = extractBodyTextFromMime(partBodyRaw, partCt, partEnc);
      }
    }
    return plainCandidate || htmlCandidate;
  }

  let decoded = rawBody;
  if (/quoted-printable/i.test(transferEnc)) {
    decoded = decodeQuotedPrintable(decoded);
  } else if (/base64/i.test(transferEnc)) {
    try {
      const compact = decoded.replace(/\s+/g, '').slice(0, 64_000);
      const bin = atob(compact);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      decoded = '';
    }
  }

  const isHtml = /text\/html/i.test(lowerCt) || /<(?:html|body|div|table|p)\b/i.test(decoded.slice(0, 400));
  return stripEmailNoiseToText(decoded, isHtml);
}

function parseHeadersMap(rawHeaders: string): Record<string, string> {
  const unfolded = rawHeaders.replace(/\r?\n[ \t]+/g, ' ');
  const map: Record<string, string> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key && !map[key]) {
      map[key] = val;
    }
  }
  return map;
}

function parseSingleEmailChunk(
  rawMessage: string,
  cutoffMs: number,
  maxRefMs: number,
  idx: number
): { candidate: CompactFilteredEmail | null; recent: boolean } {
  const headerEnd = rawMessage.search(/\r?\n\r?\n/);
  const headersRaw = headerEnd >= 0 ? rawMessage.slice(0, headerEnd) : rawMessage;
  const headers = parseHeadersMap(headersRaw);

  const dateRaw = headers['date'];
  if (!dateRaw) return { candidate: null, recent: false };
  const parsedDateMs = Date.parse(dateRaw);
  if (!Number.isFinite(parsedDateMs) || parsedDateMs < cutoffMs || parsedDateMs > maxRefMs + 86_400_000) {
    return { candidate: null, recent: false };
  }

  // Quick bulk/list/spam header discard before parsing body.
  const isBulk =
    Boolean(headers['list-unsubscribe']) ||
    /\b(bulk|list|junk)\b/i.test(headers['precedence'] || '') ||
    /\bauto-generated\b/i.test(headers['auto-submitted'] || '');

  const subject = decodeRfc2047Word(headers['subject'] || '').replace(/\s+/g, ' ').trim();
  const fromRaw = decodeRfc2047Word(headers['from'] || '').replace(/\s+/g, ' ').trim();
  const from = fromRaw.replace(/<[^>]+>/g, '').replace(/"/g, '').trim() || fromRaw;

  const rawBody = headerEnd >= 0 ? rawMessage.slice(headerEnd).replace(/^\r?\n\r?\n/, '') : '';
  const bodySnippet = extractBodyTextFromMime(
    rawBody.slice(0, 120_000),
    headers['content-type'] || 'text/plain',
    headers['content-transfer-encoding'] || ''
  ).slice(0, 360);

  const combined = `${subject} ${bodySnippet}`.trim();
  if (!combined || OTP_SKIP_RE.test(combined)) {
    return { candidate: null, recent: true };
  }
  if (PROMO_SKIP_RE.test(combined) && !/\b(invoice|bill|payment\s+due|flight|appointment|interview|due)\b/i.test(combined)) {
    return { candidate: null, recent: true };
  }

  let score = isBulk ? -2 : 1;
  for (const rule of ACTION_SIGNAL_PATTERNS) {
    if (rule.re.test(combined)) {
      score += rule.weight;
    }
  }
  // Ignore passive/bulk messages without any actionable cues.
  if (score < 3) {
    return { candidate: null, recent: true };
  }

  return {
    recent: true,
    candidate: {
      id: `gm_${idx + 1}`,
      subject: subject.slice(0, 140) || '(No subject)',
      from: from.slice(0, 80),
      sentIso: toIsoDate(new Date(parsedDateMs)),
      snippet: cleanConversationalNoiseLine(bodySnippet).slice(0, 320),
      score
    }
  };
}

function finalizeCandidates(raw: CompactFilteredEmail[]): CompactFilteredEmail[] {
  const sorted = [...raw].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.sentIso.localeCompare(a.sentIso);
  });

  const dedup = new Set<string>();
  const kept: CompactFilteredEmail[] = [];
  let charBudget = 0;

  for (const item of sorted) {
    const key = `${item.subject.toLowerCase()}|${item.sentIso}`;
    if (dedup.has(key)) continue;
    const itemCost = item.subject.length + item.from.length + item.snippet.length + 32;
    if (kept.length >= MAX_EMAILS_FOR_AI || charBudget + itemCost > MAX_TOTAL_SNIPPET_CHARS) {
      break;
    }
    dedup.add(key);
    kept.push(item);
    charBudget += itemCost;
  }

  return kept;
}

/**
 * Pure client-side streaming parser & actionability filter for `.mbox`, `.eml`, or Takeout `.zip`.
 * Uses chunked File.slice() reads for `.mbox` so multi-hundred-MB exports don't exhaust memory,
 * keeps ONLY emails from the last `windowDays` (default 7) with actionable signals, and strips noise.
 */
export async function parseAndFilterGmailExport(
  file: File,
  { windowDays = 7, refDate = new Date(), signal }: { windowDays?: number; refDate?: Date; signal?: AbortSignal } = {}
): Promise<{
  scannedTotal: number;
  recentCount: number;
  filtered: CompactFilteredEmail[];
}> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const refEnd = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate(),
    23,
    59,
    59,
    999
  ).getTime();
  const cutoffMs = refEnd - Math.max(1, windowDays) * 86_400_000;

  if (ext === 'eml') {
    const raw = await readBlobText(file);
    const { candidate, recent } = parseSingleEmailChunk(raw, cutoffMs, refEnd, 0);
    return {
      scannedTotal: 1,
      recentCount: recent ? 1 : 0,
      filtered: candidate ? [candidate] : []
    };
  }

  if (ext === 'zip') {
    if (file.size > MAX_ZIP_MBOX_BYTES) {
      throw new Error(
        'This .zip file is over 250 MB. Unzip it on your computer and drop the .mbox file directly (supports large exports cleanly).'
      );
    }
    const mailEntries = await readArchive(file, {
      maxEntries: 2000,
      maxBytes: 64 * 1024 * 1024,
      accepts: name => /\.(?:mbox|eml)$/i.test(name),
      advice: 'Unzip your export locally and import the .mbox file directly.'
    }, signal);
    if (mailEntries.size === 0) {
      throw new Error('Could not find a .mbox or .eml email file inside this .zip export.');
    }

    let scannedTotal = 0;
    let recentCount = 0;
    const rawHits: CompactFilteredEmail[] = [];

    for (const [name, mail] of mailEntries) {
      signal?.throwIfAborted();
      if (/\.eml$/i.test(name)) {
        const text = await readBlobText(mail);
        scannedTotal += 1;
        const parsed = parseSingleEmailChunk(text, cutoffMs, refEnd, scannedTotal);
        if (parsed.recent) recentCount += 1;
        if (parsed.candidate) rawHits.push(parsed.candidate);
      } else {
        const res = await parseMboxBlob(mail, cutoffMs, refEnd, signal);
        scannedTotal += res.scannedTotal;
        recentCount += res.recentCount;
        rawHits.push(...res.rawHits);
      }
    }

    return {
      scannedTotal,
      recentCount,
      filtered: finalizeCandidates(rawHits)
    };
  }

  if (ext === 'mbox' || !ext) {
    const res = await parseMboxBlob(file, cutoffMs, refEnd, signal);
    return {
      scannedTotal: res.scannedTotal,
      recentCount: res.recentCount,
      filtered: finalizeCandidates(res.rawHits)
    };
  }

  throw new Error('Unsupported file type. Upload a Gmail .mbox, .eml, or Takeout .zip file.');
}

async function readBlobText(chunk: Blob): Promise<string> {
  if (typeof chunk.text === 'function') {
    return chunk.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read file chunk.'));
    reader.readAsText(chunk);
  });
}

async function parseMboxBlob(
  blob: Blob,
  cutoffMs: number,
  refEndMs: number,
  signal?: AbortSignal
): Promise<{ scannedTotal: number; recentCount: number; rawHits: CompactFilteredEmail[] }> {
  let scannedTotal = 0;
  let recentCount = 0;
  const rawHits: CompactFilteredEmail[] = [];

  let leftover = '';
  let offset = 0;
  const separatorRe = /\r?\n(?=From \S+ [^\n]*\d{4})/g;

  const processBlock = (msg: string) => {
    const trimmed = msg.trim();
    if (!trimmed) return;
    scannedTotal += 1;
    const { candidate, recent } = parseSingleEmailChunk(trimmed, cutoffMs, refEndMs, scannedTotal);
    if (recent) recentCount += 1;
    if (candidate) rawHits.push(candidate);
  };

  while (offset < blob.size) {
    signal?.throwIfAborted();
    const chunkText = await readBlobText(blob.slice(offset, offset + CHUNK_SIZE_BYTES));
    offset += CHUNK_SIZE_BYTES;
    const combined = leftover + chunkText;
    const parts = combined.split(separatorRe);
    leftover = parts.pop() || '';
    for (const part of parts) {
      processBlock(part);
    }
  }
  if (leftover.trim()) {
    processBlock(leftover);
  }

  return { scannedTotal, recentCount, rawHits };
}

/**
 * Pure $0 local fallback extractor if Gemini is unavailable or offline.
 */
export function localExtractGmailReminders(
  emails: CompactFilteredEmail[],
  refDate = new Date()
): EmailReminderCandidate[] {
  const out: EmailReminderCandidate[] = [];
  const seen = new Set<string>();

  for (const email of emails) {
    if (out.length >= 12) break;
    const sentBase = email.sentIso
      ? new Date(`${email.sentIso}T12:00:00`)
      : refDate;
    const probe = `${email.subject} ${email.snippet}`;
    const meta = detectDateAndTag(probe, Number.isNaN(sentBase.getTime()) ? refDate : sentBase);
    const title = cleanReminderTitle(email.subject) || email.subject.slice(0, 100);
    if (!title || title.length < 4 || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());

    out.push({
      id: `gm_loc_${out.length + 1}`,
      title: title.slice(0, 120),
      date: meta.date,
      time: meta.time,
      tag: meta.tag,
      sourceSubject: email.subject,
      reason: `Detected from ${email.from || 'Gmail'}`
    });
  }

  return out;
}
