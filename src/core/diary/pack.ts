import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import type { DiaryValue } from '../../domain/diary/actions';

/** One line of the diary. */
export interface DiaryEntry {
  /** The place in the visit: 1, 2, 3 and so on. The order never depends on a clock. */
  n: number;
  /** When, in milliseconds, on the clock of the device. */
  at: number;
  /** Minutes that the person's own clock was ahead of UTC. */
  zone: number;
  action: string;
  item?: string;
  details?: Record<string, DiaryValue>;
}

/** One stay in the app, in one tab, from opening it to closing it. */
export interface DiaryVisit {
  id: string;
  /** Milliseconds to add to the clock of the device to get the right time. */
  skew: number;
  touch: boolean;
  wide: boolean;
  installed: boolean;
}

export interface DiaryPart { visit: DiaryVisit; entries: DiaryEntry[] }

/*
 * A pack holds many lines in very little room: about 15 to 30 bytes for each. It is JSON, turned on its
 * side and deflated. All times stand together, then all actions, then all items. Neighbours are alike
 * that way, and that is what deflate is good at. Each pack holds its own lists of names, so it can be
 * read without this version of the app:
 *
 *   visits  [visit, number of its lines]
 *   n       steps in the order: 1 when the line follows the one before
 *   t       steps in time, in tenths of a second, starting at `start`
 *   z       [minutes ahead of UTC, number of lines], for as long as it stays the same
 *   kinds   [action, names of its details]
 *   k       for each line, which kind
 *   items   the ids, and `i`: for each line, which id, from 1. 0 for none
 *   values  for each name of a detail, its values one after the other
 *   words   for each name of a detail that is text, the texts that `values` counts from 0
 */
interface Packed {
  v: 1;
  visits: [DiaryVisit, number][];
  start: number;
  n: number[];
  t: number[];
  z: [number, number][];
  kinds: string[][];
  k: number[];
  items: string[];
  i: number[];
  values: Record<string, (number | boolean)[]>;
  words: Record<string, string[]>;
}

function indexer(list: string[]) {
  const places = new Map<string, number>();
  return (name: string) => {
    let place = places.get(name);
    if (place === undefined) {
      place = list.push(name) - 1;
      places.set(name, place);
    }
    return place;
  };
}

export function packDiary(parts: DiaryPart[]): Uint8Array {
  const kindNames: string[] = [];
  const kindOf = indexer(kindNames);
  const items: string[] = [];
  const itemOf = indexer(items);
  const wordOf: Record<string, (word: string) => number> = {};
  const start = Math.floor((parts[0]?.entries[0]?.at ?? 0) / 100);
  const out: Packed = { v: 1, visits: [], start, n: [], t: [], z: [], kinds: [], k: [], items, i: [], values: {}, words: {} };
  let time = start;
  for (const { visit, entries } of parts) {
    out.visits.push([visit, entries.length]);
    let place = 0;
    for (const entry of entries) {
      out.n.push(entry.n - place);
      place = entry.n;
      const now = Math.floor(entry.at / 100);
      out.t.push(now - time);
      time = now;
      const zone = out.z.at(-1);
      if (zone?.[0] === entry.zone) zone[1]++;
      else out.z.push([entry.zone, 1]);
      out.i.push(entry.item === undefined ? 0 : itemOf(entry.item) + 1);
      const names = Object.keys(entry.details ?? {}).sort();
      out.k.push(kindOf([entry.action, ...names].join(' ')));
      for (const name of names) {
        const value = entry.details![name];
        out.values[name] ??= [];
        if (typeof value === 'string') {
          wordOf[name] ??= indexer(out.words[name] = []);
          out.values[name].push(wordOf[name](value));
        } else {
          out.values[name].push(value);
        }
      }
    }
  }
  out.kinds = kindNames.map((kind) => kind.split(' '));
  return deflateSync(strToU8(JSON.stringify(out)), { level: 9 });
}

export function unpackDiary(bytes: Uint8Array): DiaryPart[] {
  const pack = JSON.parse(strFromU8(inflateSync(bytes))) as Packed;
  if (pack.v !== 1) throw new Error('This diary was written by a newer version of the app.');
  const used: Record<string, number> = {};
  let time = pack.start;
  let line = 0;
  let zone = 0;
  let zoneLeft = pack.z[0]?.[1] ?? 0;
  return pack.visits.map(([visit, count]) => {
    let place = 0;
    const entries = Array.from({ length: count }, () => {
      place += pack.n[line];
      time += pack.t[line];
      while (zoneLeft === 0) zoneLeft = pack.z[++zone][1];
      zoneLeft--;
      const [action, ...names] = pack.kinds[pack.k[line]];
      const entry: DiaryEntry = { n: place, at: time * 100, zone: pack.z[zone][0], action };
      if (pack.i[line]) entry.item = pack.items[pack.i[line] - 1];
      if (names.length) {
        entry.details = Object.fromEntries(names.map((name) => {
          const value = pack.values[name][used[name] = (used[name] ?? -1) + 1];
          return [name, pack.words[name] ? pack.words[name][value as number] : value];
        }));
      }
      line++;
      return entry;
    });
    return { visit, entries };
  });
}

/**
 * Puts parts from several packs together, in order. A line that is in two packs, for example because
 * an upload was repeated, is kept once.
 */
export function joinDiary(parts: DiaryPart[]): DiaryPart[] {
  const visits = new Map<string, { visit: DiaryVisit; lines: Map<number, DiaryEntry> }>();
  for (const { visit, entries } of parts) {
    if (!visits.has(visit.id)) visits.set(visit.id, { visit, lines: new Map() });
    const { lines } = visits.get(visit.id)!;
    for (const entry of entries) if (!lines.has(entry.n)) lines.set(entry.n, entry);
  }
  return [...visits.values()]
    .filter(({ lines }) => lines.size > 0)
    .map(({ visit, lines }) => ({ visit, entries: [...lines.values()].sort((a, b) => a.n - b.n) }))
    .sort((a, b) => a.entries[0].at + a.visit.skew - b.entries[0].at - b.visit.skew);
}

export const countDiary = (parts: DiaryPart[]) => parts.reduce((sum, { entries }) => sum + entries.length, 0);
