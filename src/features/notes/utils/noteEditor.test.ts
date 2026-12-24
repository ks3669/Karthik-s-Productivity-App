// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { endOfWords, moveInList, selectedWordsOrLine, showText } from './noteEditor';
import { createNoteTipTapExtensions, storedHtml } from './tiptapConfig';

const open: Editor[] = [];
/** An editor with this text, that has taken its own first step already. */
function write(content: string, onUpdate = vi.fn()) {
  const editor = new Editor({ content, extensions: createNoteTipTapExtensions(), onUpdate });
  editor.view.dispatch(editor.state.tr);
  onUpdate.mockClear();
  open.push(editor);
  return editor;
}
/** Puts the cursor behind these words, or marks everything from the first to the last of them. */
function putCursor(editor: Editor, from: string, to = from) {
  const place = (words: string) => {
    let at = -1;
    editor.state.doc.descendants((part, pos) => {
      if (part.isText && part.text!.includes(words)) at = pos + part.text!.indexOf(words);
    });
    return at;
  };
  const start = from === to ? place(from) + from.length : place(from);
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start, place(to) + to.length)));
}
const beforeCursor = ({ state: { selection } }: Editor) =>
  selection.$from.parent.textBetween(0, selection.$from.parentOffset, undefined, '|');

afterEach(() => open.splice(0).forEach((editor) => editor.destroy()));

describe('a text that was changed somewhere else', () => {
  const TEXTS = [
    '',
    '<p>One</p>',
    '<p>One</p><p>Two</p>',
    '<p>One one one</p><p>Two</p>',
    '<h1>One</h1><p><strong>Two</strong> and three</p>',
    '<ul><li><p>One</p></li><li><p>Two</p><ul><li><p>Three</p></li></ul></li></ul>',
    '<ol><li><p>One</p></li></ol><p>Two</p>',
    '<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><p>One</p></li><li data-checked="false" data-type="taskItem"><p>Two</p></li></ul>',
    '<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><p>One</p></li></ul>',
    '<p>One</p><pre><code>two</code></pre><blockquote><p>Three</p></blockquote>'
  ];

  it('is shown exactly as it is, whatever stood there before', () => {
    const plain = TEXTS.map((text) => storedHtml(write(text)));
    for (const before of TEXTS) {
      TEXTS.forEach((after, at) => {
        const editor = write(before);
        showText(editor, after);
        expect(storedHtml(editor), `${before} -> ${after}`).toBe(plain[at]);
      });
    }
  });

  it('leaves the cursor at its words, and the empty line somebody is about to write in', () => {
    const editor = write('<p>First</p><p>A break<br>and more words</p><p>Last</p>');
    putCursor(editor, 'and more');
    showText(editor, '<p>New</p><p>First, longer</p><p>A break<br>and more words, too</p><p>The last</p>');
    expect(beforeCursor(editor)).toBe('A break|and more');
    // The same words stand in two lines now. It is the one that did not change.
    showText(editor, '<p>A break<br>and more</p><p>First</p><p>A break<br>and more words, too</p><p>Last</p>');
    expect(editor.state.selection.$from.index(0)).toBe(2);
    // The line itself is gone.
    showText(editor, '<p>Something else</p>');
    expect(storedHtml(editor)).toBe('<p>Something else</p>');

    showText(editor, '<p>New</p><p>First</p><p>Second line</p>');
    editor.commands.focus('end');
    editor.commands.enter();
    expect(editor.state.doc.childCount).toBe(4);
    showText(editor, '<p>New</p><p>First</p><p>Second line, too</p>');
    expect(editor.state.doc.childCount).toBe(4);
    expect(editor.state.selection.$from.index(0)).toBe(3);
  });

  it('is no change of this note, and Undo takes back only what was written here', () => {
    const onUpdate = vi.fn();
    const editor = write('<p>First</p><p>Second</p>', onUpdate);
    putCursor(editor, 'Second');
    editor.commands.insertContent('!');
    onUpdate.mockClear();
    showText(editor, '<p>First, longer</p><p>Second!</p>');
    expect(onUpdate).not.toHaveBeenCalled();
    editor.commands.undo();
    expect(storedHtml(editor)).toBe('<p>First, longer</p><p>Second</p>');
  });
});

describe('writing', () => {
  it('starts behind the last word, not in the empty lines after it', () => {
    const editor = write('<p>First</p><ul><li><p>Last</p></li></ul><p></p><p></p>');
    editor.view.dispatch(editor.state.tr.setSelection(endOfWords(editor.state.doc)));
    expect(beforeCursor(editor)).toBe('Last');
    expect(endOfWords(write('').state.doc).head).toBe(1);
  });

  it('takes the marked words for a reminder, also over several lines, and else the line', () => {
    const editor = write('<p>Call the  bank on Monday</p><ul><li><p>Buy soil</p></li><li><p>Water it</p></li></ul>');
    putCursor(editor, 'Call the');
    expect(selectedWordsOrLine(editor)).toBe('Call the bank on Monday');
    putCursor(editor, 'the ', 'bank');
    expect(selectedWordsOrLine(editor)).toBe('the bank');
    putCursor(editor, 'soil');
    expect(selectedWordsOrLine(editor)).toBe('Buy soil');
    putCursor(editor, 'soil', 'Water');
    expect(selectedWordsOrLine(editor)).toBe('soil Water');
  });

  it('moves a line of a list in and out, and leaves Tab alone elsewhere', () => {
    const editor = write('<p>Words</p><ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    putCursor(editor, 'Two');
    expect(moveInList(editor, true)).toBe(true);
    expect(storedHtml(editor)).toBe('<p>Words</p><ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul>');
    expect(moveInList(editor, false)).toBe(true);
    expect(storedHtml(editor)).toBe('<p>Words</p><ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    putCursor(editor, 'Words');
    expect(moveInList(editor, true)).toBe(false);
  });
});
