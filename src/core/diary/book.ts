import { DIARY_ACTIONS, type DiaryAction } from '../../domain/diary/actions';
import { uid as newId } from '../utils/uid';
import { countDiary, joinDiary, packDiary, unpackDiary, type DiaryPart } from './pack';
import { askDiary, needsSeal, openPack, sealPack, type PackInfo, type PackRow } from './server';

/** Reading the diary, and keeping it small. */
const READ_AT_ONCE = 40;
/** A visit can go on for long, and another device can be offline. Younger packs are left alone. */
const FINISHED_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
/** Many small packs take twice the room of one big one, but rewriting has a cost too. */
const WORTH_JOINING = 10;
const MOST_LINES = 20_000;

export const listDiary = (uid: string) => askDiary<PackInfo[]>(uid, 'list');

async function readPacks(uid: string, packs: PackInfo[]) {
  const parts: DiaryPart[] = [];
  const opened: PackInfo[] = [];
  for (let from = 0; from < packs.length; from += READ_AT_ONCE) {
    const wanted = packs.slice(from, from + READ_AT_ONCE).map(([visit, part]) => [visit, part]);
    for (const row of await askDiary<PackRow[]>(uid, 'read', { wanted })) {
      const [visit, part, first, last, events, sealed, body] = row;
      try {
        const bytes = await openPack(uid, sealed, body);
        if (!bytes) continue;
        parts.push(...unpackDiary(bytes));
        opened.push([visit, part, first, last, events, sealed]);
      } catch {
        // One pack that cannot be read must not hide the others. It stays where it is.
      }
    }
  }
  return { parts: joinDiary(parts), opened };
}

/** The whole diary in order, oldest first, and how many lines could not be opened. */
export async function readDiary(uid: string): Promise<{ parts: DiaryPart[]; closed: number }> {
  const packs = await listDiary(uid);
  const { parts, opened } = await readPacks(uid, packs);
  const lines = (list: PackInfo[]) => list.reduce((sum, [, , , , events]) => sum + events, 0);
  return { parts, closed: lines(packs) - lines(opened) };
}

/** The diary as a file that people and programs can read, with what each action means. */
export async function exportDiary(uid: string): Promise<string> {
  const { parts, closed } = await readDiary(uid);
  const used = [...new Set(parts.flatMap(({ entries }) => entries.map(({ action }) => action)))].sort();
  return JSON.stringify({
    about: 'Your action diary, oldest visit first. "seen" lines are what the app showed. All others are what you did.',
    not_opened: closed || undefined,
    actions: Object.fromEntries(used.map((action) => [action, DIARY_ACTIONS[action as DiaryAction] ?? ''])),
    visits: parts.map(({ visit, entries }) => ({
      visit: visit.id, touch: visit.touch, wide: visit.wide, installed: visit.installed,
      lines: entries.map(({ at, zone, action, item, details }) => ({
        time: localTime(at + visit.skew, zone), action, item, ...details
      }))
    }))
  }, null, 1);
}

function localTime(at: number, zone: number) {
  const size = Math.abs(zone);
  const two = (value: number) => String(value).padStart(2, '0');
  return new Date(at + zone * 60_000).toISOString().slice(0, -1)
    + (zone < 0 ? '-' : '+') + two(Math.floor(size / 60)) + ':' + two(size % 60);
}

/**
 * Joins the small packs of finished visits into one for each month, which takes a third of the room.
 * The database swaps old for new in one step, and only when no line is missing. After the vault was
 * turned on, this also encrypts what was saved before, however young it is.
 */
export async function tidyDiary(uid: string, now = Date.now()): Promise<void> {
  const seal = needsSeal(uid);
  if (seal === null) return;
  const months = new Map<string, PackInfo[]>();
  for (const pack of await listDiary(uid)) {
    if (pack[3] > now - FINISHED_AFTER_MS && (pack[5] || !seal)) continue;
    const month = new Date(pack[2]).toISOString().slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), pack]);
  }
  const thisMonth = new Date(now).toISOString().slice(0, 7);
  for (const [month, all] of months) {
    const readable = seal && all.some(([, , , , , sealed]) => !sealed);
    // A pack that is full already stays as it is.
    const packs = all.filter(([, , , , events, sealed]) => events < MOST_LINES / 2 || (seal && !sealed));
    if (!readable && packs.length < (month === thisMonth ? WORTH_JOINING : 2)) continue;
    const batch: PackInfo[] = [];
    let lines = 0;
    for (const pack of packs) {
      if (batch.length && lines + pack[4] > MOST_LINES) break;
      batch.push(pack);
      lines += pack[4];
    }
    const { parts, opened } = await readPacks(uid, batch);
    if (!opened.length || (opened.length === 1 && !readable)) continue;
    const content = sealPack(uid, packDiary(parts));
    if (!content) return;
    const joined: PackRow = [newId(), 0, Math.min(...opened.map(([, , first]) => first)),
      Math.max(...opened.map(([, , , last]) => last)), countDiary(parts), content.sealed, content.body];
    await askDiary(uid, 'tidy', { old: opened.map(([visit, part]) => [visit, part]), joined });
  }
}
