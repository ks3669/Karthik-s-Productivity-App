import type { Line } from './api';

interface Change {
  start: number;
  end: number;
  insert: string[];
}

// Match unchanged paragraphs, even when Enter or Backspace shifts later lines.
// Trim both ends first so a typical single-line edit needs just a tiny table.
function changes(base: string[], next: string[]): Change[] {
  let start = 0;
  let a = base.length;
  let b = next.length;
  while (start < a && base[start] === next[start]) start++;
  while (a > start && b > start && base[a - 1] === next[b - 1]) { a--; b--; }
  if (start === a && start === b) return [];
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
