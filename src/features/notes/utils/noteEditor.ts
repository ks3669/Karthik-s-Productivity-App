import { createDocument, type Editor } from '@tiptap/core';
import type { Node, ResolvedPos } from '@tiptap/pm/model';
import { Selection } from '@tiptap/pm/state';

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

/** Where the cursor belongs in the new text: in the same line, or else in one that begins the same. */
function behindSameWords(text: Node, cursor: ResolvedPos): number | undefined {
  const read = (line: Node) => line.textBetween(0, line.content.size, undefined, '\n');
  const words = read(cursor.parent);
  const before = words.slice(0, cursor.parentOffset);
  let best: { place: number; far: number } | undefined;
  text.descendants((line, at) => {
    if (!line.isTextblock || !read(line).startsWith(before)) return;
    const place = at + 1 + cursor.parentOffset;
    const far = Math.abs(place - cursor.pos) + (read(line) === words ? 0 : text.content.size);
    if (!best || far < best.far) best = { place, far };
  });
  return best?.place;
}

/**
 * Shows a text that was changed somewhere else, in another tab or on another device. Only what differs
 * is replaced: the cursor stays at its words, the page where it is, and Undo takes back only what was
 * written here.
 */
export function showText(editor: Editor, html: string) {
  const { doc, schema, selection, tr } = editor.state;
  let next = createDocument(html, schema);
  for (let lines = emptyLinesAtEnd(next); lines < emptyLinesAtEnd(doc); lines++) {
    next = next.copy(next.content.addToEnd(schema.nodes.paragraph.create()));
  }
  const from = doc.content.findDiffStart(next.content);
  const to = doc.content.findDiffEnd(next.content);
  if (from === null || !to) return;
  // Letters that are the same on both sides of the change were counted twice.
  const twice = Math.max(0, from - Math.min(to.a, to.b));
  let change = tr.replace(from, to.a + twice, next.slice(from, to.b + twice));
  if (!change.doc.eq(next)) change = editor.state.tr.replaceWith(0, doc.content.size, next.content);
  // In the middle of what is replaced the cursor would lose its place. And it would jump behind words that
  // are added right where it stands, away from the word somebody is writing.
  const { deleted, pos } = change.mapping.mapResult(selection.head);
  const jumps = selection.empty && selection.$head.parentOffset > 0 && pos !== change.mapping.map(selection.head, -1);
  if (deleted || jumps) {
    const place = behindSameWords(change.doc, selection.$head) ?? Math.min(selection.head, change.doc.content.size);
    change.setSelection(Selection.near(change.doc.resolve(place)));
  }
  editor.view.dispatch(change.setMeta('preventUpdate', true).setMeta('addToHistory', false));
}
