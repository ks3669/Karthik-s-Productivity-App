import { each } from '../../../core/utils/each';
import { createDocument, type Editor } from '@tiptap/core';
import type { Node, ResolvedPos } from '@tiptap/pm/model';
import { Selection, TextSelection } from '@tiptap/pm/state';

export type Format = 'h1' | 'h2' | 'bold' | 'italic' | 'underline' | 'ul' | 'ol' | 'checklist';

/** Which tools are on where the cursor stands. */
export function readFormats(editor: Editor): Record<Format, boolean> {
  return {
    h1: editor.isActive('heading', { level: 1 }),
    h2: editor.isActive('heading', { level: 2 }),
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    ul: editor.isActive('bulletList'),
    ol: editor.isActive('orderedList'),
    checklist: editor.isActive('taskList')
  };
}

export function toggleFormat(editor: Editor, format: Format) {
  const chain = editor.chain().focus();
  const toggle = {
    h1: () => chain.toggleHeading({ level: 1 }),
    h2: () => chain.toggleHeading({ level: 2 }),
    bold: () => chain.toggleBold(),
    italic: () => chain.toggleItalic(),
    underline: () => chain.toggleUnderline(),
    ul: () => chain.toggleBulletList(),
    ol: () => chain.toggleOrderedList(),
    checklist: () => chain.toggleTaskList()
  };
  toggle[format]().run();
}

/** One step deeper into the list, or back out. False when the cursor is not in a list. */
export function moveInList(editor: Editor, deeper: boolean): boolean {
  const item = ['taskItem', 'listItem'].find((name) => editor.isActive(name));
  if (!item) return false;
  const chain = editor.chain().focus();
  (deeper ? chain.sinkListItem(item) : chain.liftListItem(item)).run();
  return true;
}

/** What a reminder is made of: the marked words, or else the line with the cursor. */
export function selectedWordsOrLine(editor: Editor): string {
  const { from, to, empty, $from } = editor.state.selection;
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  return (!empty && tidy(editor.state.doc.textBetween(from, to, ' '))) || tidy($from.parent.textContent);
}

/** Behind the last word. The empty lines after it do not count. */
export function endOfWords(text: Node): Selection {
  let end = text.content.size;
  text.descendants((line, at) => {
    if (line.isTextblock && line.textContent.trim()) end = at + 1 + line.content.size;
  });
  return Selection.near(text.resolve(end), -1);
}

/**
 * The same letters, marked in a text of plain lines, as in a simple field that counts them from its beginning. There
 * the end of a line is one letter, and here it takes two steps to the next one.
 */
export function placeInLines(text: Node, from: number, to: number): Selection {
  const place = (letters: number) => {
    let left = letters;
    let at = 1;
    text.forEach((line, start) => {
      if (left < 0) return;
      at = start + 1 + Math.min(left, line.content.size);
      left -= line.content.size + 1;
    });
    return at;
  };
  return TextSelection.create(text, place(from), place(to));
}

/**
 * Puts the cursor into the text: where somebody pressed or wrote last, and else behind the last word.
 * When that place is out of sight it starts in the first line in sight, so the page never jumps.
 */
export function startWriting({ view, state }: Editor) {
  const page = view.dom.closest('.ws-stage-body')?.getBoundingClientRect();
  if (page) {
    const cursor = view.coordsAtPos(state.selection.head);
    const text = view.dom.getBoundingClientRect();
    if (cursor.top < page.top || cursor.bottom > page.bottom) {
      const first = view.posAtCoords({ left: text.left + 1, top: Math.max(page.top + 40, text.top + 4) });
      if (first) view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(first.pos))));
    }
  }
  view.focus();
}

/** The empty lines at the end of a text. They are never saved, but somebody may be about to write there. */
function emptyLinesAtEnd(text: Node): number {
  let count = 0;
  while (count < text.childCount) {
    const line = text.child(text.childCount - 1 - count);
    if (line.type.name !== 'paragraph' || line.childCount) break;
    count++;
  }
  return count;
}

const read = (line: Node) => line.textBetween(0, line.content.size, undefined, '\n');

const isLetter = (letter = '') => /[\p{L}\p{N}]/u.test(letter);

/**
 * Where the cursor belongs in the new text: behind the words that were in front of it in its line. The
 * more of them are the same, the better, and best is a line that begins with all of them. But first of
 * all it stays in its word: "Th" is not the place in "The" where somebody else began in the same way.
 * `less` letters right before the cursor do not count. The place is between `from` and `to`.
 */
function findPlace(text: Node, cursor: ResolvedPos, less = 0, from = 0, to = text.content.size) {
  const words = read(cursor.parent);
  const before = words.slice(0, cursor.parentOffset - less);
  let [begun, rest] = [0, 0];
  while (isLetter(before.at(-1 - begun))) begun++;
  while (isLetter(words[cursor.parentOffset + rest])) rest++;
  const behind = words.slice(cursor.parentOffset, cursor.parentOffset + rest);
  let best = { place: Math.max(from, Math.min(cursor.pos, to)), same: 0, isWord: false, far: Infinity };
  text.nodesBetween(from, to, (line, at) => {
    if (!line.isTextblock) return;
    const now = read(line);
    const other = now === words ? 0 : text.content.size;
    for (let end = Math.max(0, from - at - 1); end <= Math.min(now.length, to - at - 1); end++) {
      let same = 0;
      while (same < Math.min(end, before.length) && now[end - 1 - same] === before.at(-1 - same)) same++;
      if (end === before.length && same === end) same++;
      const place = at + 1 + end;
      const far = Math.abs(place - cursor.pos) + other;
      const isWord = begun > 0 && same >= begun && !isLetter(now[end - begun - 1]) && now.startsWith(behind, end) && !isLetter(now[end + rest]);
      const better = Number(isWord) - Number(best.isWord) || same - best.same || best.far - far;
      if (better > 0) best = { place, same, isWord, far };
    }
  });
  return best;
}

/**
 * A space at the end of the line somebody writes in stays, because the next word is coming. Another
 * device can have lost it, just by opening the note.
 */
function keepSpace(text: Node, cursor: ResolvedPos): Node {
  const { parent, parentOffset } = cursor;
  const words = read(parent);
  const space = words.length - words.trimEnd().length;
  if (!space || parentOffset < words.length) return text;
  const [there, without] = each([0, space], (less) => findPlace(text, cursor, less));
  return there.same >= without.same ? text : text.replace(without.place, without.place, parent.slice(parentOffset - space));
}

/**
 * Shows a text that was changed somewhere else, in another tab or on another device. Only what differs
 * is replaced: the cursor stays at its words, the page where it is, and Undo takes back only what was
 * written here.
 */
export function showText(editor: Editor, html: string) {
  const { doc, schema, selection, tr } = editor.state;
  // Without this, every line would lose the space at its end.
  let next = createDocument(html, schema, { preserveWhitespace: true });
  for (let lines = emptyLinesAtEnd(next); lines < emptyLinesAtEnd(doc); lines++) {
    next = next.copy(next.content.addToEnd(schema.node('paragraph')));
  }
  next = keepSpace(next, selection.$head);
  const from = doc.content.findDiffStart(next.content);
  const to = doc.content.findDiffEnd(next.content);
  if (from === null || !to) return;
  // Letters that are the same on both sides of the change were counted twice.
  const twice = Math.max(0, from - Math.min(to.a, to.b));
  const [end, newEnd] = [to.a + twice, to.b + twice];
  let change = tr.replace(from, end, next.slice(from, newEnd));
  if (!change.doc.eq(next)) change = editor.state.tr.replaceWith(0, doc.content.size, next.content);
  // In what is replaced the cursor would lose its place. And beside it, it would jump behind the words of
  // somebody else, away from the word that is being written here.
  const { $head, head, empty } = selection;
  const isTouched = empty && $head.parentOffset > 0 && head >= from && head <= end;
  if (isTouched || change.mapping.mapResult(head).deleted) {
    const place = head < from ? head : head > end ? head + newEnd - end : findPlace(next, $head, 0, from, newEnd).place;
    change.setSelection(Selection.near(change.doc.resolve(place)));
  }
  editor.view.dispatch(change.setMeta('preventUpdate', true).setMeta('addToHistory', false));
}
