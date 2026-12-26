import type { ReminderItem } from '../../domain/reminders/types';
import { embedLocalText, searchRuntimeAvailable } from '../ml/embeddings';
import { isBgeOptedIn } from '../ml/optIn';
import { localStore } from '../storage/localStore';
import { STORAGE_KEYS } from '../storage/keys';
import { getActiveUserScopeId } from '../storage/scope';
import { getE2eeState, isVaultLockedForUser } from '../crypto/e2eeSession';
import type { SearchNote } from './noteCopies';
import { extractNotePlainSections } from './searchEngine';
import { buildDejaVuKey, listDejaVuVectors, pruneDejaVuVectors, upsertDejaVuVector } from './dejaVuStore';
import { hashEmbeddingText, type DejaVuCandidate } from './similarity';

export type Passage = Omit<DejaVuCandidate, 'vector'> & { part: number; text: string };
export type ReadableNote = Pick<SearchNote, 'id' | 'html' | 'title' | 'copyOf'>;
type Note = ReadableNote;

// Bound each inference, including text without spaces. Later paragraphs are
// independent records so a changed ending doesn't invalidate the whole note.
function* passages(html: string): Generator<string> {
  const body = extractNotePlainSections(html).bodyText;
  for (let start = 0; start < body.length;) {
    let end = Math.min(start + 360, body.length);
    if (end < body.length) {
      const space = start + body.slice(start, end + 1).lastIndexOf(' ');
      if (space > start + 180) end = space;
    }
    yield body.slice(start, end).trim();
    start = end;
  }
}

export function* candidates(
  notes: Note[], reminders: ReminderItem[], cut: (html: string) => Generator<string> = passages
): Generator<Passage> {
  for (const rem of reminders) {
    if (!rem.id || !rem.title?.trim()) continue;
    yield {
      kind: 'reminder', itemId: rem.id, title: rem.title, part: 0, text: rem.title.slice(0, 440),
      meta: { completed: rem.completed, postponeCount: rem.postponeCount, completedAt: rem.completedAt }
    };
  }
  // Read each passage once per note. Shared copies go first, so a match in both
  // versions points at the shared one and only private-only text stays private.
  const seen = new Set<string>();
  const originals = new Set(notes.map(note => note.copyOf).filter(Boolean));
  function* once(passage: Passage, note: Note) {
    const group = note.copyOf ?? (originals.has(note.id) ? note.id : undefined);
    if (group) {
      const key = JSON.stringify([group, passage.text]);
      if (seen.has(key)) return;
      seen.add(key);
    }
    yield passage;
  }
  const ordered = originals.size ? [...notes.filter(n => n.copyOf), ...notes.filter(n => !n.copyOf)] : notes;
  const tails: { note: Note; parts: Generator<string> }[] = [];
  for (const note of ordered) {
    if (!note.id) continue;
    const parts = cut(note.html);
    const first = parts.next().value ?? '';
    if (!first && !note.title?.trim()) continue;
    yield* once(notePassage(note, first, 0), note);
    if (first) tails.push({ note, parts });
  }
  // Give every note a first pass before spending time on longer documents.
  for (const { note, parts } of tails) {
    let part = 1;
    for (const section of parts) yield* once(notePassage(note, section, part++), note);
  }
}

function notePassage(note: Note, section: string, part: number): Passage {
  const title = note.title?.trim() || '';
  return {
    kind: 'note', itemId: note.id, title: title || 'Untitled Note', part,
    snippet: section.slice(0, 140), text: [title.slice(0, 80), section].filter(Boolean).join('. ')
  };
}

export function idle() {
  return new Promise<void>(resolve => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve());
    else window.setTimeout(resolve, 32);
  });
}

// Build once per active search session, independently of individual keystrokes.
// Resolves true once everything within this device's limit was read, so callers
// can tell a finished index from one that stopped early. `whole` is false when
// that limit leaves something out.
export async function buildSemanticIndex(
  notes: Note[], reminders: ReminderItem[], workspace: boolean, signal: AbortSignal,
  publish: (rows: DejaVuCandidate[], total: number, whole: boolean) => void
): Promise<boolean> {
  const scope = getActiveUserScopeId() || 'guest';
  const vault = getE2eeState();
  const active = () => !signal.aborted && !document.hidden && isBgeOptedIn() &&
    scope === (getActiveUserScopeId() || 'guest') && getE2eeState() === vault && !isVaultLockedForUser(scope);
  if (!active() || (workspace && !await searchRuntimeAvailable())) return false;
  const existing = await listDejaVuVectors(scope);
  if (!active()) return false;
  const cache = new Map(existing.map(row => [row.key, row]));
  const valid = new Set<string>();
  const rows: DejaVuCandidate[] = [];
  const queue: (Passage & { textHash: string })[] = [];
  const compact = window.matchMedia?.('(max-width: 800px)').matches || navigator.hardwareConcurrency <= 4;
  const budget = compact ? 1024 : 4096;
  let whole = true;
  for (const item of candidates(notes, reminders)) {
    if (valid.size >= budget) {
      whole = false;
      break;
    }
    if (valid.size % 24 === 0) {
      await idle();
      if (!active()) return false;
    }
    const key = buildDejaVuKey(scope, item.kind, item.itemId, item.part);
    valid.add(key);
    const old = cache.get(key);
    const textHash = hashEmbeddingText(item.text);
    if (old?.textHash === textHash) {
      const { kind, itemId, title, snippet, meta } = item;
      rows.push({ kind, itemId, title, snippet, meta, vector: old.vector });
    } else queue.push({ ...item, textHash });
  }
  if (!active()) return false;
  const total = rows.length + queue.length;
  if (total) publish(rows.slice(), total, whole);
  if (existing.some(row => !valid.has(row.key))) await pruneDejaVuVectors(scope, valid);

  return embedQueue(scope, queue, rows, compact, active, () => publish(rows.slice(), total, whole));
}

async function embedQueue(
  scope: string, queue: (Passage & { textHash: string })[], rows: DejaVuCandidate[],
  compact: boolean, active: () => boolean, publish: () => void
) {
  const batchSize = compact ? 3 : 8;
  for (const [i, { text, ...row }] of queue.entries()) {
    await idle();
    if (!active()) return false;
    const vector = await embedLocalText(text);
    if (!active()) return false;
    if (vector) {
      const entry = { ...row, vector: Float32Array.from(vector) };
      rows.push(entry);
      const { kind, itemId, part, textHash, vector: values } = entry;
      await upsertDejaVuVector(scope, { kind, itemId, part, textHash, vector: values });
    }
    if (!active()) return false;
    if (i === 0 || (i + 1) % batchSize === 0 || i === queue.length - 1) {
      publish();
      if (i < queue.length - 1) await new Promise(resolve => { setTimeout(resolve, compact ? 400 : 100); });
    }
  }
  return true;
}

export async function loadLocalNotes() {
  const notes = await localStore.get<Note[]>(STORAGE_KEYS.NOTES, []);
  return Array.isArray(notes) ? notes : [];
}
