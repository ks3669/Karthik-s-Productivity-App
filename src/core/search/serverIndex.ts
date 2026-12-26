import type { ReminderItem } from '../../domain/reminders/types';
import { SHARED_NOTE_ID_PREFIX } from '../contributions/sharedSearchCache';
import { fromBase64, toBase64 } from '../crypto/sealedBox';
import { getActiveUserScopeId } from '../storage/scope';
import { extractNoteLines } from './searchEngine';
import { candidates, idle, type Passage, type ReadableNote } from './semanticIndex';
import { itemKey, listCodes, updateCodes, type ItemCodes, type ItemName } from './serverCodes';
import { askDatabase, getServerSearchState, joinCodes, readOnServer, SERVER_MODEL, splitCodes } from './serverSearch';
import { hashEmbeddingText, type DejaVuCandidate } from './similarity';

// Short parts with one subject each are found more often than long ones with several.
const SHORTEST = 80;
const LONGEST = 160;
// A little less than the database keeps for each person.
const MAX_PARTS = 5000;
const MAX_ITEM_PARTS = 1000;
// One request keeps the server busy for a second or two at most.
const MAX_TEXTS = 16;
const MAX_LETTERS = 3000;
const SAVE_EVERY = 4;
const SAVE_ITEMS = 50;

function nextBatch(queue: [string, string][]) {
  let size = 0, letters = 0;
  for (const [, text] of queue) {
    if (size >= MAX_TEXTS || letters + text.length > MAX_LETTERS) break;
    letters += text.length;
    size++;
  }
  return queue.splice(0, size);
}

/**
 * Cuts a note into parts, best at the end of a line, else of a sentence, else of a word.
 * The words that follow decide which of several places it takes. So a new sentence at the top
 * of a long note only changes the parts near it, and the server does not read the rest again.
 */
export function* noteParts(html: string): Generator<string> {
  const text = extractNoteLines(html);
  const next = (at: number) => hashEmbeddingText(text.slice(at + 1, at + 17));
  let start = 0;
  while (text.length - start > LONGEST) {
    const lines: number[] = [], sentences: number[] = [], words: number[] = [];
    for (let at = start + SHORTEST; at <= start + LONGEST; at++) {
      if (text[at] === '\n') lines.push(at);
      else if (text[at] === ' ') ('.!?'.includes(text.charAt(at - 1)) ? sentences : words).push(at);
    }
    const places = [lines, sentences, words].find((list) => list.length) ?? [start + LONGEST];
    const end = places.reduce((best, at) => (next(at) < next(best) ? at : best));
    yield text.slice(start, end).replace(/\n/g, ' ').trim();
    start = end;
  }
  yield text.slice(start).replace(/\n/g, ' ').trim();
}

/** Tells whether a text is the same as before, without keeping the text. */
async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toBase64(new Uint8Array(digest).subarray(0, 9));
}

/** A note or reminder with a fingerprint for each part, and which of them are saved already. */
interface Item extends ItemName { prints: string[]; device?: string; database?: string }
// Other people can open a shared copy, so its codes stay on this device.
const isShared = ({ itemId }: ItemName) => itemId.startsWith(SHARED_NOTE_ID_PREFIX);

/**
 * Collects a code for every part of every note and reminder. Codes come from this device,
 * else from the database, and only new or changed text goes to our server.
 * Resolves true once everything has a code. `whole` is false when some text is left out.
 */
export async function buildServerIndex(
  uid: string, notes: ReadableNote[], reminders: ReminderItem[], signal: AbortSignal,
  publish: (rows: DejaVuCandidate[], total: number, whole: boolean) => void
): Promise<boolean> {
  const active = () => !signal.aborted && uid === getActiveUserScopeId() && getServerSearchState(uid) === 'on';
  const parts: (Passage & { print: string })[] = [];
  const items = new Map<string, Item>();
  // By fingerprint, because a sentence that moved to another place or note still means the same.
  const codes = new Map<string, Int8Array>();
  let whole = true;

  for (const passage of candidates(notes, reminders, noteParts)) {
    if (parts.length >= MAX_PARTS || passage.part >= MAX_ITEM_PARTS) {
      whole = false;
      continue;
    }
    if (parts.length % 100 === 0) {
      await idle();
      if (!active()) return false;
    }
    const print = await fingerprint(passage.text);
    parts.push({ ...passage, print });
    const { kind, itemId } = passage;
    const item = items.get(itemKey(passage)) ?? { kind, itemId, prints: [] };
    if (!item.prints.includes(print)) item.prints.push(print);
    items.set(itemKey(passage), item);
  }

  const remember = ({ prints, vector }: ItemCodes) =>
    splitCodes(vector).forEach((code, i) => {
      const print = prints[i];
      if (print !== undefined) codes.set(print, code);
    });
  const show = () => publish(parts.flatMap(({ print, kind, itemId, title, snippet, meta }) => {
    const vector = codes.get(print);
    return vector ? [{ kind, itemId, title, snippet, meta, vector }] : [];
  }), parts.length, whole);

  /** What this place does not have yet, also of a long note that was only read halfway. */
  const unsaved = (place: 'device' | 'database') => [...items.values()].flatMap((item): ItemCodes[] => {
    const prints = item.prints.filter((print) => codes.has(print));
    if (!prints.length || item[place] === prints.join()) return [];
    item[place] = prints.join();
    const { kind, itemId } = item;
    return [{ kind, itemId, model: SERVER_MODEL, prints, vector: joinCodes(prints.map((print) => codes.get(print)!)) }];
  });
  let databaseWorks = true;
  const save = async () => {
    await updateCodes(uid, unsaved('device'));
    const rows = unsaved('database').filter((row) => !isShared(row));
    // Also when it was stopped halfway, but not after a no. `updateCodes` looks at that itself.
    const allowed = () => ['on', 'resting'].includes(getServerSearchState(uid));
    for (let i = 0; i < rows.length && databaseWorks && allowed(); i += SAVE_ITEMS) {
      const list = rows.slice(i, i + SAVE_ITEMS).map(({ kind, itemId, prints, vector }) =>
        [kind, itemId, prints, toBase64(new Uint8Array(vector.buffer))]);
      await askDatabase(uid, 'save', { reader: SERVER_MODEL, items: list }).catch(() => { databaseWorks = false; });
    }
  };

  const readRemaining = async () => {
    const queue = [...new Map(parts.filter(({ print }) => !codes.has(print)).map(({ print, text }) => [print, text]))];
    try {
      for (let request = 1; queue.length; request++) {
        const batch = nextBatch(queue);
        if (!batch.length) return false;
        const vectors = active() && await readOnServer(uid, batch.map(([, text]) => text), signal);
        if (!vectors) return false;
        for (const [i, [print]] of batch.entries()) {
          const vector = vectors[i];
          if (!vector) return false;
          codes.set(print, vector);
        }
        if (!signal.aborted) show();
        if (request % SAVE_EVERY === 0) await save();
      }
    } finally {
      await save();
    }
    return active();
  };

  const read = async () => {
    if (!active()) return false;
    const onDevice = await listCodes(uid);
    const gone = onDevice.filter((row) => row.model !== SERVER_MODEL || !items.has(itemKey(row)));
    for (const row of onDevice) {
      if (row.model !== SERVER_MODEL) continue;
      remember(row);
      const item = items.get(itemKey(row));
      if (item) item.device = item.database = row.prints.join();
    }
    if (gone.length) await updateCodes(uid, [], gone);
    if (!active()) return false;
    show();

    // Another device may have had the rest read already.
    const missing = [...items.values()].filter((item) => !isShared(item) && item.prints.some((print) => !codes.has(print)));
    if (missing.length) {
      const ids = (kind: string) => missing.filter((item) => item.kind === kind).map(({ itemId }) => itemId);
      const rows = await askDatabase<[ItemCodes['kind'], string, string[], string][]>(uid, 'codes', {
        reader: SERVER_MODEL, wanted: onDevice.length ? { note: ids('note'), reminder: ids('reminder') } : null
      });
      if (!active()) return false;
      for (const [kind, itemId, prints, text] of rows) {
        remember({ kind, itemId, model: SERVER_MODEL, prints, vector: new Int8Array(fromBase64(text).buffer) });
        const item = items.get(itemKey({ kind, itemId }));
        if (item) item.database = prints.join();
      }
      if (rows.length) show();
    }

    return readRemaining();
  };
  // Tabs take turns, so that two of them never have the same text read at the same time.
  return navigator.locks ? navigator.locks.request(`search-codes:${uid}`, { signal }, read) : read();
}
