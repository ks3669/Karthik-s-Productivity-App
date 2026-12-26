import type { Line } from './api';

export interface Change {
  start: number;
  end: number;
  insert: string[];
}

// Match unchanged paragraphs, even when Enter or Backspace shifts later lines.
// Trim both ends first so a typical single-line edit needs just a tiny table.
export function changes(base: string[], next: string[]): Change[] {
  let start = 0;
  let a = base.length;
  let b = next.length;
  while (start < a && base[start] === next[start]) start++;
  while (a > start && b > start && base[a - 1] === next[b - 1]) { a--; b--; }
  if (start === a && start === b) return [];
  // A table for more would take too long. Then everything in between is one change.
  if ((a - start) * (b - start) > 8e6) return [{ start, end: a, insert: next.slice(start, b) }];
  const lengths = Array.from({ length: a - start + 1 }, () => new Uint16Array(b - start + 1));
  for (let i = a - 1; i >= start; i--) {
    for (let j = b - 1; j >= start; j--) {
      const row = lengths[i - start];
      const below = lengths[i - start + 1];
      const k = j - start;
      row[k] = base[i] === next[j] ? 1 + below[k + 1] : Math.max(below[k], row[k + 1]);
    }
  }
  const result: Change[] = [];
  let i = start, j = start;
  while (i < a || j < b) {
    if (i < a && j < b && base[i] === next[j]) { i++; j++; continue; }
    const from = i, at = j;
    while (i < a || j < b) {
      if (i < a && j < b && base[i] === next[j]) break;
      if (j === b || (i < a && lengths[i - start + 1][j - start] >= lengths[i - start][j - start + 1])) i++;
      else j++;
    }
    result.push({ start: from, end: i, insert: next.slice(at, j) });
  }
  return result;
}

export function documentText(lines: Line[]) {
  return lines.map(line => line.body).join('\n');
}

/** What the database takes: half of an emoji that was cut in two becomes "�", and so does a zero character. */
export function wholeText(text: string) {
  return text.replace(/[\p{Cs}\0]/gu, '\ufffd');
}

export function planDocument(lines: Line[], text: string) {
  const next = text.split('\n');
  const encoder = new TextEncoder();
  if (next.length > 400 || encoder.encode(text).length - next.length + 1 > 98304)
    return { error: 'Keep the note under 96 KB and 400 lines.' };
  if (next.some(line => encoder.encode(line).length > 8192))
    return { error: 'Split long lines into paragraphs of 8 KB or less.' };
  // Integers refer to original positions. Only send new text for changed lines.
  const patch: (number | string)[] = lines.map((_, index) => index + 1);
  for (const change of changes(lines.map(line => line.body), next).reverse()) {
    patch.splice(change.start, change.end - change.start, ...change.insert);
  }
  return { patch };
}

const lengthOf = (parts: string[]) => parts.join('').length;

/** In the middle of a change: as far from its beginning or its end as before, and never inside an emoji. */
function moveInChange(before: string, after: string, at: number) {
  let start = 0, end = 0;
  while (start < at && before[start] === after[start]) start++;
  if (start === at) return at;
  const rest = Math.min(before.length, after.length) - start;
  while (end < rest && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const place = at < before.length - end ? Math.min(at, after.length - end) : at + after.length - before.length;
  return /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(after.slice(place - 1, place + 1)) ? place - 1 : place;
}

function moveInParts(before: string[], after: string[], at: number, isLine: boolean): number {
  let part = 0, offset = at;
  // Between two words it stays with the one before it, but after a line break it belongs to the new line.
  while (part < before.length - 1 && (isLine ? offset >= before[part].length : offset > before[part].length)) {
    offset -= before[part++].length;
  }
  let shift = 0;
  for (const { start, end, insert } of changes(before, after)) {
    if (start > part) break;
    if (end <= part) {
      shift += insert.length - (end - start);
      continue;
    }
    const [old, next] = [before.slice(start, end).join(''), insert.join('')];
    const inside = lengthOf(before.slice(start, part)) + offset;
    return lengthOf(after.slice(0, start + shift)) + (isLine ? moveInWords : moveInChange)(old, next, inside);
  }
  return lengthOf(after.slice(0, part + shift)) + offset;
}

function moveInWords(before: string, after: string, at: number) {
  const [old, next] = [before, after].map((text) => text.match(/\s+|\S+/g) ?? []);
  // Enough for the longest line there can be. A table for much more would take too long.
  return at && old.length * next.length < 8e6 ? moveInParts(old, next, at, false) : moveInChange(before, after, at);
}

/** Where a cursor from `before` belongs in `after`: beside the same words, no matter how many places changed. */
export function moveCursor(before: string, after: string, at: number): number {
  // Every line has a line break behind it, so the last one stays the same when another one follows.
  const [old, next] = [before, after].map((text) => (text + '\n').match(/[^\n]*\n/g)!);
  return Math.min(moveInParts(old, next, at, true), after.length);
}

// Inside a paragraph, only combine clearly separated changes. Use Unicode
// code points so the shared prefix cannot end in the middle of an emoji.
function mergeLine(base: string, left: string, right: string) {
  const original = Array.from(base);
  function span(text: string): Change {
    const next = Array.from(text);
    let start = 0, end = original.length, tail = next.length;
    while (start < end && original[start] === next[start]) start++;
    while (end > start && tail > start && original[end - 1] === next[tail - 1]) {
      end--;
      tail--;
    }
    return { start, end, insert: next.slice(start, tail) };
  }
  const [first, last] = [span(left), span(right)].sort((a, b) => a.start - b.start);
  if (first.end >= last.start) return null;
  original.splice(last.start, last.end - last.start, ...last.insert);
  original.splice(first.start, first.end - first.start, ...first.insert);
  return original.join('');
}

/** Whether everything that `mine` changed in `before` is still in `later`, no matter what else came to it. */
export function hasChanges(before: string, mine: string, later: string): boolean {
  const lines = mine.split('\n');
  const others = changes(lines, later.split('\n'));
  let shift = 0;
  return changes(before.split('\n'), lines).every(({ start, end, insert }) => {
    const from = start + shift, to = from + insert.length;
    shift += to - from - (end - start);
    return !others.some((other) => insert.length
      ? other.start < other.end && other.start < to && from < other.end
      // I only deleted here. Something in this place can be what I deleted.
      : other.start <= to && from <= other.end);
  });
}

// Three-way merge. Never choose a winner for overlapping edits.
export function mergeDraft(base: string, local: string, remote: string): string | null {
  if (local === remote || base === local) return remote;
  if (base === remote) return local;
  const original = base.split('\n');
  const mine = local.split('\n');
  const theirs = remote.split('\n');
  if (Math.max(original.length, mine.length, theirs.length) > 400) return null;
  const edits = changes(original, mine);
  for (const change of changes(original, theirs)) {
    const overlap = edits.find(edit =>
      edit.start === change.start || (edit.start < change.end && change.start < edit.end));
    if (!overlap) {
      edits.push(change);
      continue;
    }
    if (overlap.start !== change.start || overlap.end !== change.end) return null;
    if (JSON.stringify(overlap.insert) === JSON.stringify(change.insert)) continue;
    if (change.end !== change.start + 1 || overlap.insert.length !== 1 ||
        change.insert.length !== 1) return null;
    const merged = mergeLine(original[change.start], overlap.insert[0], change.insert[0]);
    if (merged === null) return null;
    overlap.insert = [merged];
  }
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    original.splice(edit.start, edit.end - edit.start, ...edit.insert);
  }
  return original.join('\n');
}
