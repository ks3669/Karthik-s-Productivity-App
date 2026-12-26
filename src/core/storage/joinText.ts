import { each } from '../utils/each';
import { changes, type Change } from '../contributions/document';
import { sameJson } from './syncMerge';

/**
 * Joins two versions of one text that were written at the same time, on two devices or in two tabs.
 * `base` is what both were made from. It goes row by row. A row is a paragraph, a heading or one
 * line of a list.
 *
 * - Only one of them changed a row, added it or took it out: that counts.
 * - One took a row out, and the other one wrote in it: the row stays.
 * - Both changed a row at different places: it has both changes. What both added at the very same
 *   place stands one behind the other.
 * - Both rewrote the same words: both rows stay, one below the other.
 * - A tick is not part of the words. It never brings a row back, and never keeps a row twice.
 *
 * Nothing that somebody wrote gets lost. Where both have something, that of `first` comes first. Null
 * when the two do not fit together, for example when one took a list away and the other one added to it.
 *
 * A change can arrive twice, for example from another tab, and then it counts once. With `isSure`,
 * `base` is surely what both were made from. Then every new word counts, also a short one like "the"
 * that the other one has written too.
 */
export function joinText(base: string, first: string, second: string, isSure = false): string | null {
  if (first === second || second === base) return first;
  if (first === base) return second;
  return joinRows(base, first, second, isSure, true) ?? joinRows(base, first, second, isSure, false);
}

/**
 * For two versions of which nobody knows for sure what they were made from. It has all of both, and
 * what they share only once. `guess` helps when both still have all words of it, and share no more.
 */
export function joinUnknown(first: string, second: string, guess = ''): string | null {
  const [rows, others] = each([first, second], rowsOf);
  if (!rows || !others) return null;
  const { rows: found } = compare(rows, others, true);
  const shared = rows.map((row, i) => (found[i] === undefined ? '' : inBoth(row, found[i]))).join('');
  const [words, more, guessed] = each([first, second, guess], (text) => text.replace(TAGS, ' ').match(PIECES) ?? []);
  const isBetter = wordsOf(guess).length > wordsOf(shared).length && [words, more].every((pieces) => hasPieces(pieces, guessed));
  return joinText(isBetter ? guess : shared, first, second, true);
}

/** What two versions of one row have in common. */
function inBoth(row: string, other: string): string {
  const isTicked = [row, other].every((one) => /data-checked="true"/.test(one));
  const [one, two] = each([row, other], (text) => tick(text, isTicked));
  // Somebody went on writing in one of them.
  if (hasAllOf(two, one)) return one;
  if (hasAllOf(one, two)) return two;
  const pieces = one.match(PIECES) ?? [];
  for (const { start, end } of changes(pieces, two.match(PIECES) ?? []).reverse()) pieces.splice(start, end - start);
  return pieces.join('');
}

/** With `findsRewritten`, a row that became another one is still the same row. Now and then the two only fit together without that. */
function joinRows(base: string, first: string, second: string, isSure: boolean, findsRewritten: boolean): string | null {
  const [old, rows, others] = each([base, first, second], rowsOf);
  if (!old || !rows || !others) return null;
  const [one, two] = each([rows, others], (next) => compare(old, next, findsRewritten));
  // A change can arrive twice, for example from another tab. What is in the first text already is not added again.
  const before = new Set(old);
  const known = new Set(rows.filter((row) => !before.has(row) && wordsOf(row)).map(nameOfRow));
  const joined: string[] = [];
  let open: string[] | null = [];
  /** Where both added something, the first one's comes first. But one can have made a list there, and then only the other order can fit. */
  const add = (more: string[] = [], others: string[] = []) => {
    if (more.length || others.length) put(joinAdded(more, others, known), joinAdded(more, others, known, true));
  };
  const put = (way: string[], other = way) => {
    const rows = !openAfter(open, way.join('')) && openAfter(open, other.join('')) ? other : way;
    open = openAfter(open, rows.join(''));
    joined.push(...rows);
  };
  for (const [i, row] of old.entries()) {
    if (!open) break;
    add(one.added[i], two.added[i]);
    put(joinRow(row, one.rows[i], two.rows[i], known, isSure));
    add(one.instead[i], two.instead[i]);
  }
  add(one.added[old.length], two.added[old.length]);
  return open?.length === 0 ? fitLines(joined.join('').replace(EMPTY_LISTS, '')) : null;
}

/** Up to the end of a paragraph, a heading or a line of a list. The tags around a list are rows of their own. */
const ROWS = /[^]*?(?:<\/(?:p|h[1-6]|pre|div|li|ul|ol|blockquote)>(?:<\/(?:div|li)>)*|<(?:ul|ol|blockquote)\b[^>]*>)/g;
const TAGS = /<[^>]*>/g;
const EMPTY_LISTS = /<(ul|ol|blockquote)\b[^>]*><\/\1>/g;
const LINE_TAGS = /<\/?(?:[uo]l|li|label|span|div)\b[^>]*>/g;
const BOLD_TAGS = /<\/?(?:strong|em|u|code)>/g;
/** Words, spaces, signs and tags. */
const PIECES = /<[^>]*>|&#?\w+;|[\p{L}\p{M}\p{N}]+|\s|[^\p{L}\p{M}\p{N}\s<&]+|[<&]/gu;

/** Null for very old notes that are only words without any tags. */
function rowsOf(html: string): string[] | null {
  const rows = html.match(ROWS) ?? [];
  return rows.join('').length === html.length ? rows : null;
}
const wordsOf = (html: string) => html.replace(TAGS, '');
/** The same for a row that is ticked, or that has a space at its end. */
const nameOfRow = (row: string) => tick(row, false).replace(/\s+(?=<)/g, '');
const isWord = (piece: string) => /^[\p{L}\p{M}\p{N}]/u.test(piece);

/**
 * What a version made of every old row, and the new rows: those in place of one that is gone, and all
 * others, which stand in front of an old row or at the end.
 */
interface Version { rows: (string | undefined)[]; instead: string[][]; added: string[][] }

function compare(old: string[], next: string[], findsRewritten: boolean): Version {
  const [instead, added] = each([0, 1], (more) => Array.from({ length: old.length + more }, (): string[] => []));
  const version: Version = { rows: [], instead, added };
  let at = 0;
  const keep = (until: number) => { while (version.rows.length < until) version.rows.push(next[at++]); };
  const [names, nextNames] = each([old, next], namesOf);
  for (const { start, end, insert } of changes(names, nextNames)) {
    keep(start);
    const [fresh, words] = each([next, nextNames], (rows) => rows.slice(at, at + insert.length));
    const became = findsRewritten ? findRewritten(names.slice(start, end), words) : names.slice(start, end).map(() => undefined);
    const add = (i: number, some: string[]) => (i > 0 && became[i - 1] === undefined ? instead[start + i - 1] : added[start + i])!.push(...some);
    let used = 0;
    became.forEach((to, i) => {
      if (to === undefined) return void version.rows.push(undefined);
      // Enter in the middle of a row makes two of it. They stay together.
      const isTwo = (above: number) => above >= used && !became.includes(above + 1, i + 1) && isCut(names[start + i]!, words[above]!, words[above + 1]);
      const first = isTwo(to - 1) ? to - 1 : to;
      const last = first === to && isTwo(to) ? to + 1 : to;
      add(i, fresh.slice(used, first));
      version.rows.push(fresh.slice(first, last + 1).join(''));
      used = last + 1;
    });
    add(became.length, fresh.slice(used));
    at += insert.length;
  }
  keep(old.length);
  return version;
}

/**
 * Rows with the same words belong together, also when one is ticked or in another shape now. The tags
 * around a list all look the same, so they are known by the first or the last row of their list too.
 */
function namesOf(rows: string[]): string[] {
  const words = rows.map(wordsOf);
  return rows.map((row, i) => words[i] || `${row}\n${(row.startsWith('</') ? words[i - 1] : words[i + 1]) ?? ''}`);
}

/** For every old row the new one that it became, if there is one. Both stay in their order. */
function findRewritten(old: string[], fresh: string[]): (number | undefined)[] {
  // Too many to compare. Then the old ones are gone, and the others are new. One row can be as long as it wants.
  const [letters, freshLetters] = each([old, fresh], (rows) => rows.join('').length);
  const pairs = old.length * fresh.length;
  if (pairs > 10_000 || (pairs > 4 && letters * freshLetters > 1e8)) return old.map(() => undefined);
  const alike = old.map((row) => fresh.map((one) => likeness(row, one)));
  const best = Array.from({ length: old.length + 1 }, () => new Array<number>(fresh.length + 1).fill(0));
  const likeAt = (i: number, j: number) => alike[i]?.[j] ?? 0;
  const bestAt = (i: number, j: number) => best[i]?.[j] ?? 0;
  const withPair = (i: number, j: number) => likeAt(i, j) && likeAt(i, j) + bestAt(i + 1, j + 1);
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = fresh.length - 1; j >= 0; j -= 1) {
      best[i]![j] = Math.max(bestAt(i + 1, j), bestAt(i, j + 1), withPair(i, j));
    }
  }
  let from = 0;
  return old.map((_, i) => {
    const to = fresh.findIndex((_row, j) => j >= from && likeAt(i, j) && bestAt(i, from) === withPair(i, j));
    if (to < 0) return undefined;
    from = to + 1;
    return to;
  });
}

function sameStart(a: string, b: string): number {
  let count = 0;
  while (count < a.length && a[count] === b[count]) count += 1;
  return count;
}

function sameEnd(a: string, b: string): number {
  let count = 0;
  while (count < a.length && a.at(-1 - count) === b.at(-1 - count)) count += 1;
  return count;
}

/** How many letters of two rows are the same. Zero when that is less than half of the shorter one. */
function likeness(a: string, b: string): number {
  if (a.startsWith('<') || b.startsWith('<')) {
    const [[tag = '', beside = ''], [other = '', otherBeside = '']] = each([a, b], (name) => name.split('\n'));
    return kindOf(tag) === kindOf(other) ? 1 + likeness(beside, otherBeside) : 0;
  }
  const shorter = Math.min(a.length, b.length);
  const start = sameStart(a, b);
  const same = Math.max(start + Math.min(sameEnd(a, b), shorter - start), sameWords(a, b));
  return 2 * same >= shorter ? same : 0;
}

/** How many letters the words of `a` have that are in `b` too. A word that somebody went on writing counts as far as it was there. */
function sameWords(a: string, b: string): number {
  const words = a.split(' ');
  for (const { start, end, insert } of changes(words, b.split(' ')).reverse()) {
    const [old, next] = each([words.slice(start, end), insert], (some) => some.join(' '));
    const begun = old.slice(0, sameStart(old, next));
    words.splice(start, end - start, ...(begun ? [begun] : []));
  }
  return words.join(' ').length;
}

/** Every kind of list is the same here, because somebody can turn one into another. */
const kindOf = (tag: string) => (/^<\/?[uo]l/.test(tag) ? tag[1] === '/' : tag.slice(0, 3));

/** Whether `above` and `below` are the two halves of a row. Then both together have at least half of what one alone does not have. */
function isCut(row: string, above: string, below = ''): boolean {
  const one = Math.max(likeness(row, above), likeness(row, below));
  const more = likeness(row, `${above} ${below}`) - one;
  // One letter is only the space between them.
  return ![row, above, below].some((name) => name.startsWith('<')) && more > 1 && 2 * more >= row.length - one;
}

/** Rows that both added at one place. */
function joinAdded(first: string[], second: string[], known: Set<string>, isSecondInFront = false): string[] {
  const rows = [...first];
  for (const { start, end, insert } of changes(first, second).reverse()) {
    rows.splice(isSecondInFront ? start : end, 0, ...insert.filter((row) => !known.has(nameOfRow(row))));
  }
  return rows;
}

/** One row with what both did, or both rows if that does not work. `undefined` means that one took it out. */
function joinRow(
  base: string, first: string | undefined, second: string | undefined, known: Set<string>, isSure: boolean
): string[] {
  if (first === undefined || second === undefined) {
    const left = first ?? second;
    return left === undefined || wordsOf(left) === wordsOf(base) ? [] : [left];
  }
  const [was, isTicked, isOtherTicked] = each([base, first, second], (row) => /data-checked="(\w+)"/.exec(row)?.[1] === 'true');
  const [old, one, two] = each([base, first, second], (row) => tick(row, false));
  const joined = one === two || two === old || (!isSure && hasChange(old, one, two)) ? one : one === old ? two
    : joinWords(old, one, two, isSure, true) ?? joinWords(old, one, two, isSure, false) ?? (hasAllOf(one, two) ? one : hasAllOf(two, one) ? two : null);
  if (joined === null) return [first, ...(rowsOf(second) ?? []).filter((row) => !known.has(nameOfRow(row)))];
  return [tick(joined, isTicked === was ? isOtherTicked : isTicked)];
}

/** Whether every word that `second` took out of a row or added to it is already gone or there in `first`. */
function hasChange(base: string, first: string, second: string): boolean {
  const [old, one, two] = each([base, first, second], (row) => {
    const counts = new Map<string, number>();
    for (const word of (row.match(PIECES) ?? []).filter(isWord)) counts.set(word, (counts.get(word) ?? 0) + 1);
    return (word: string) => counts.get(word) ?? 0;
  });
  const changed = [...new Set(`${base}${second}`.match(PIECES))].filter((word) => two(word) !== old(word));
  return changed.length > 0 && changed.every((word) => (two(word) > old(word) ? one(word) >= two(word) : one(word) <= two(word)));
}

/** For comparing texts. A tick can always be put together with what somebody else writes. */
export const withoutTicks = (html: string) => html.replace(/(data-checked=")\w+/g, '$1').replace(/(<input type="checkbox")[^>]*/g, '$1');

/** The way the editor writes it. */
function tick(row: string, checked: boolean): string {
  return row.replace(/(data-checked=")\w+/, `$1${checked}`)
    .replace(/(<input type="checkbox")[^>]*/, checked ? '$1 checked="checked"' : '$1');
}

/**
 * Null when both changed the same words, or one replaced a word right where the other one went on.
 * With `isWide`, new words close together are one change. That is better for whole sentences, but
 * two people who write in one short row can be too close for it.
 */
function joinWords(base: string, first: string, second: string, isSure: boolean, isWide: boolean): string | null {
  const [old, one, two] = each([base, first, second], (row) => row.match(PIECES) ?? []);
  // What both did is done. But when both wrote the same new word, it is there twice. And a space more does
  // no harm, but without it the next letter would stick to another word.
  const both = changes(old, two).filter(({ start, end, insert }) => start < end || (!isSure && insert.some(isWord))).map(nameOfChange);
  for (const change of changes(old, one).reverse()) {
    if (both.includes(nameOfChange(change))) old.splice(change.start, change.end - change.start, ...change.insert);
  }
  // "Bread" for "Milk" is another word, and "2 l" behind it was not written for that. But somebody who
  // is just typing takes out letter by letter, and what the other one wrote beside it stays there.
  const replaces = ({ start, end, insert }: Change) => {
    const [before, after] = each([old.slice(start, end), insert], (pieces) => wordsOf(pieces.join('')).trim());
    return before.length > 1 && !hasAllOf(after, before) && !likeness(before, after);
  };
  const cutsSpace = ({ start, end, insert }: Change) => !insert.length && !old.slice(start, end).join('').trim();
  const [all, others] = each([one, two], (row) => (isWide ? changesIn(old, row) : changes(old, row)));
  if (!isWide && [...all, ...others].some(replaces)) return null;
  for (const [i, given] of others.entries()) {
    // Both are at one place if they can be. Then their order does not depend on which space is the new one.
    const change = all.reduce((moved, { start }) => (moved === given ? moveTo(old, others, i, start) : moved), given);
    all.forEach((_, j) => { all[j] = moveTo(old, all, j, change.start); });
    const near = all.filter(({ start, end }) => start <= change.end && change.start <= end);
    // Without this space, the new word of the other one would stick to the next word.
    if (near.some(({ insert }) => insert.some(isWord)) && cutsSpace(change)) continue;
    const space = change.insert.some(isWord) ? near.find(cutsSpace) : undefined;
    if (space) [near, all].forEach((list) => list.splice(list.indexOf(space), 1));
    /** What both have in the pieces that one of them touches. */
    const together = (one: Change) => {
      const [start, end] = [Math.min(one.start, change.start), Math.max(one.end, change.end)];
      const [left, right] = each([one, change], (some) => [...old.slice(start, some.start), ...some.insert, ...old.slice(some.end, end)]);
      return { start, end, insert: joinPieces(left, right, old.slice(start, end), isSure) };
    };
    // Letters that somebody just wrote in front of a word still stick to it. They are at the same place as
    // the words that the other one wrote in front of that word.
    const [rival, ...more] = near.filter((one) => (one.start < change.end && change.start < one.end) ||
      (one.start === change.start && (one.end === change.end || (one.insert.length && change.insert.length && together(one).insert))));
    const isBeside = (word: Change, other: Change) => replaces(word) && other.insert.some(isWord);
    if (more.length || (!rival && near.some((other) => isBeside(other, change) || isBeside(change, other)))) return null;
    if (!rival) {
      all.push(change);
      continue;
    }
    const { start, end, insert } = together(rival);
    if (!insert) return null;
    Object.assign(rival, { start, end, insert });
  }
  for (const { start, end, insert } of all.sort((a, b) => b.start - a.start || b.end - a.end)) {
    old.splice(start, end - start, ...insert);
  }
  // Bold words that would begin in one row and end in the next one become plain words.
  const joined = old.join('');
  return openAfter([], joined.replace(LINE_TAGS, ''))?.length === 0 ? joined : joined.replace(BOLD_TAGS, '');
}

/**
 * New words between two spaces: it looks the same whether they are in front of the space that was there,
 * or behind it. This gives the change at `place` if it looks the same there, else as it is.
 */
function moveTo(old: string[], all: Change[], i: number, place: number): Change {
  const change = all[i]!;
  const { start, end, insert } = change;
  const [first, last] = [Math.min(start, place), Math.max(start, place)];
  const isInWay = (other: Change, j: number) => j !== i && other.start <= last && other.end >= first;
  if (start !== end || start === place || insert.some((piece) => piece.startsWith('<')) || all.some(isInWay)) return change;
  const between = old.slice(first, last);
  const pieces = place > start ? [...insert, ...between] : [...between, ...insert];
  const kept = place > start ? pieces.splice(0, between.length) : pieces.splice(insert.length);
  return sameJson(kept, between) ? { start: place, end: place, insert: pieces } : change;
}

const nameOfChange = ({ start, end, insert }: Change) => [start, end, ...insert].join('\n');

/** What both have at one place. Null when both replaced the same words, each in another way. */
function joinPieces(first: string[], second: string[], old: string[], isSure: boolean): string[] | null {
  if (!isSure && hasPieces(first, second)) return first;
  if (!isSure && hasPieces(second, first)) return second;
  if (old.length) {
    return joinAround(old.join(''), first.join(''), second.join(''))?.match(PIECES) ?? null;
  }
  const [words, next] = each([first, second], (pieces) => wordsOf(pieces.join('')));
  // Whoever has only written a space goes on right behind it. So it stays at its word.
  if (!next.trim()) return [...second, ...first];
  return [...first, ...(/\S$/.test(words) && isWord(next) ? [' '] : []), ...second];
}

/**
 * Both only added one piece to `was`, and at least one of them did not take a space for it. So its letters
 * stick to a word that was there, like those of somebody who is writing in front of it. Null when one of
 * them took something out, or when both went on with the same word.
 */
function joinAround(was: string, first: string, second: string): string | null {
  const goesOn = ({ at, piece }: { at: number; piece: string }) => isLetter(was[at - 1]) && isLetter(piece[0]);
  const [ways, others] = each([first, second], (text) => {
    const from = was.length - sameEnd(was, text);
    // Whether "Mi" was written in front of "Milk" or behind its first two letters looks the same.
    const all = Array.from({ length: Math.max(0, sameStart(was, text) - from + 1) }, (_, i) => ({
      at: from + i, piece: text.slice(from + i, from + i + text.length - was.length)
    })).filter(({ piece }) => piece);
    const whole = all.filter((way) => !goesOn(way) && !(isLetter(way.piece.at(-1)) && isLetter(was[way.at])));
    return whole.length ? whole : all;
  });
  if (!ways.length || !others.length) return null;
  const shared = ways.find(({ at }) => others.some((other) => other.at === at))?.at;
  const isSamePlace = shared !== undefined;
  const [one, two] = each([ways, others], (some) => some.find(({ at }) => at === shared) ?? some.at(-1)!);
  if (isSamePlace && goesOn(one) && goesOn(two)) return null;
  const [left, right] = (isSamePlace ? goesOn(two) : two.at < one.at) ? [two, one] : [one, two];
  const space = isSamePlace && isLetter(left.piece.at(-1)) && isLetter(right.piece[0]) ? ' ' : '';
  return was.slice(0, left.at) + left.piece + space + was.slice(left.at, right.at) + right.piece + was.slice(right.at);
}

/** Whether `long` has all words of `short` in the same order. */
function hasPieces(long: string[], short: string[]): boolean {
  if (!short.some(isWord)) return short.every((piece, i) => piece === long[i]);
  const wanted = short.filter((piece) => piece.trim());
  let found = 0;
  for (const piece of long) if (piece === wanted[found]) found += 1;
  return found === wanted.length;
}

/** The changes in one row. New words close together are one change, so that two new sentences never get mixed. */
function changesIn(old: string[], next: string[]): Change[] {
  const result: Change[] = [];
  for (const change of changes(old, next)) {
    const last = result.at(-1);
    const between = last ? old.slice(last.end, change.start) : [];
    if (last?.insert.some(isWord) && change.insert.some(isWord) && between.filter(isWord).length < 3) {
      last.end = change.end;
      last.insert.push(...between, ...change.insert);
    } else result.push(change);
  }
  return result;
}

const BOX = '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div>';
/** Gives every line the shape of its list, because one can make a checklist of a list while the other one adds to it. */
function fitLines(html: string): string {
  const [lists, ends]: [boolean[], string[]] = [[], []];
  return html.replace(/<\/?[uo]l\b[^>]*>|<li\b[^>]*>(?:<label>.*?<\/label><div>)?|(?:<\/div>)?<\/li>/g, (tag) => {
    if (tag.endsWith('</li>')) return ends.pop() ?? tag;
    if (tag.startsWith('<li')) {
      const hasBoxes = lists.at(-1) ?? false;
      const line = tag.includes('taskItem') === hasBoxes ? tag : hasBoxes ? BOX : '<li>';
      ends.push(line.endsWith('<div>') ? '</div></li>' : '</li>');
      return line;
    }
    if (tag.startsWith('</')) lists.pop(); else lists.push(tag.includes('taskList'));
    return tag;
  });
}

/** The tags that are still open behind this. Null when one is closed in the wrong order, or a line of a list is not in one. */
function openAfter(open: string[] | null, html: string): string[] | null {
  if (!open) return null;
  const tags = [...open];
  for (const [, isEnd, name = ''] of html.matchAll(/<(\/?)(\w+)[^>]*>/g)) {
    if (name === 'br' || name === 'input') continue;
    if (isEnd) {
      if (tags.pop() !== name) return null;
      continue;
    }
    if (/^[uo]l$/.test(tags.at(-1) ?? '') !== (name === 'li')) return null;
    tags.push(name);
  }
  return tags;
}

/**
 * True when `long` has all words of `text`. It is the same text with one piece more, because that is
 * what writing on does. "Buy 15" is not "Buy 5" with one piece more: the word "5" is gone there. And
 * "Tom" is not in "Tim from", although a piece in the middle of the word is all they differ in.
 */
export function hasAllOf(long: string | undefined, text: string): boolean {
  if (long === undefined || long.length < text.length) return false;
  // The piece can be at any of these places: what is before it and what is behind it are the same.
  for (let at = sameStart(text, long); at >= text.length - sameEnd(text, long); at -= 1) {
    const piece = long.slice(at, at + long.length - text.length);
    const inWord = isLetter(text[at - 1]) && isLetter(text[at]);
    const beforeWord = !inWord && isLetter(text[at]);
    if (inWord ? !/[^\p{L}\p{N}]/u.test(piece) : !(beforeWord && isLetter(piece.at(-1)))) return true;
  }
  return false;
}

/** The same with more than one piece more: every word of `text` is in `long`, in the same order. A tick does not matter. */
export function hasWordsOf(long: string, text: string): boolean {
  if (hasAllOf(long, text)) return true;
  const [pieces, wanted] = each([long, text], (html) => (html.replace(TAGS, ' ').match(PIECES) ?? []).filter((piece) => piece.trim()));
  return hasPieces(pieces, wanted);
}

const isLetter = (letter = '') => /[\p{L}\p{N}]/u.test(letter);
