// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { markWords } from './liveMatchExtension';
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

describe('the marks for words of a related note', () => {
  const marked = (editor: Editor) =>
    [...editor.view.dom.querySelectorAll('.note-live-match-word')].map((word) => word.textContent);

  it('leave the cursor where somebody has just put it', () => {
    const editor = write('<p>Buy apples</p><p>The boat needs paint</p>');
    document.body.append(editor.view.dom);
    putCursor(editor, 'paint');
    editor.view.focus();
    // The browser has moved the cursor already, and the editor has not heard of it yet.
    const line = editor.view.dom.querySelector('p')!;
    document.getSelection()!.collapse(line.firstChild, 3);
    markWords(editor, ['boat']);
    expect(beforeCursor(editor)).toBe('Buy');
    expect(line.contains(document.getSelection()!.anchorNode)).toBe(true);
    expect(marked(editor)).toEqual(['boat']);
  });

  it('change nothing for a cursor that stays, not even bold for the next letters', () => {
    const editor = write('<p>Buy apples</p>');
    document.body.append(editor.view.dom);
    putCursor(editor, 'Buy');
    editor.view.focus();
    editor.commands.toggleBold();
    markWords(editor, ['apples']);
    expect(beforeCursor(editor)).toBe('Buy');
    expect(editor.isActive('bold')).toBe(true);
    expect(marked(editor)).toEqual(['apples']);
  });
});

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

  it.each(TEXTS)('"%s" is shown exactly as it is, whatever stood there before', (after) => {
    const plain = storedHtml(write(after));
    for (const before of TEXTS) {
      const editor = write(before);
      showText(editor, after);
      expect(storedHtml(editor), `${before} -> ${after}`).toBe(plain);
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

  it.each([
    ['behind them', '<p>Tent. Mats</p><p>End</p>', '<p>Tent. Mats and a lamp</p><p>End</p>', '<p>Tent. Matsx and a lamp</p><p>End</p>'],
    ['in the next line', '<p>Mats</p>', '<p>Mats</p><p>Lamp</p>', '<p>Matsx</p><p>Lamp</p>'],
    ['in the next line of a list', '<ul><li><p>Mats</p></li></ul>', '<ul><li><p>Mats</p></li><li><p>Mats two</p></li></ul>',
      '<ul><li><p>Matsx</p></li><li><p>Mats two</p></li></ul>'],
    ['before them', '<p>Tent. Mats</p>', '<p>Tent. A lamp. Mats</p>', '<p>Tent. A lamp. Matsx</p>'],
    ['before them and behind them', '<p>Tent. Mats</p>', '<p>A lamp, tent. Mats two</p>', '<p>A lamp, tent. Matsx two</p>'],
    ['before them and in the next line', '<p>Tent Mats</p><p>End</p>', '<p>Lamp Tent Mats</p><p>End today</p>', '<p>Lamp Tent Matsx</p><p>End today</p>'],
    ['on both sides of them in front of a word', '<p>MatsMilk</p>', '<p>Ask Tom, Mats forMilk</p>', '<p>Ask Tom, Matsx forMilk</p>']
  ])('leaves the cursor at the word somebody is writing when something is added right %s', (_where, before, after, written) => {
    const editor = write(before);
    putCursor(editor, 'Mats');
    showText(editor, after);
    editor.commands.insertContent('x');
    expect(storedHtml(editor)).toBe(written);
  });

  it.each([
    ['in the next line', '<p>Tent </p><p>End</p>', '<p>Tent </p><p>End today</p>', '<p>Tent x</p><p>End today</p>'],
    ['in the line before', '<p>Start</p><p>Tent </p>', '<p>Start today</p><p>Tent </p>', '<p>Start today</p><p>Tent x</p>'],
    ['in both, and the space is gone there', '<p>Start</p><p>Tent </p><p>End</p>', '<p>Start today</p><p>Tent</p><p>End today</p>',
      '<p>Start today</p><p>Tent x</p><p>End today</p>'],
    ['right behind the word, and the space is gone there', '<p>Tent </p>', '<p>Tent, please</p>', '<p>Tent x, please</p>']
  ])('keeps the space for the next word when something is added %s', (_where, before, after, written) => {
    const editor = write(before.replace(' <', '<'));
    putCursor(editor, 'Tent');
    editor.view.dispatch(editor.state.tr.insertText(' '));
    showText(editor, after);
    editor.view.dispatch(editor.state.tr.insertText('x'));
    expect(storedHtml(editor)).toBe(written);
  });

  it.each([
    ['another word that begins the same', 'Nine Th', 'Nine The bread. Th', 'Nine The bread. Thx'],
    ['another word that ends the same, in front of the same word', 'Two a|Milk', 'Two a We meet at the staMilk', 'Two ax We meet at the staMilk'],
    ['the same word in another sentence', 'Take|Milk', 'Take a photo. TakeMilk', 'Take a photo. TakexMilk'],
    ['words that end in front of the same word', 'Take |Milk', 'Take  We meet Milk', 'Take x We meet Milk'],
    ['new words in front of the first one of the row', '|Milk', 'Tea, Milk', 'Tea, xMilk']
  ])('does not take %s for the place where somebody is writing', (_name, before, after, written) => {
    const [words, rest = ''] = before.split('|');
    const editor = write(`<p>${words}${rest}</p>`);
    editor.commands.setTextSelection(1 + words.length);
    showText(editor, `<p>${after}</p>`);
    editor.view.dispatch(editor.state.tr.insertText('x'));
    expect(storedHtml(editor)).toBe(`<p>${written}</p>`);
  });

  it('leaves the cursor in its new line when somebody else adds one there too', () => {
    const editor = write('<ul><li><p>Tent</p></li></ul>');
    putCursor(editor, 'Tent');
    editor.commands.splitListItem('listItem');
    showText(editor, '<ul><li><p>Tent</p></li><li><p>Lamp</p></li><li><p></p></li></ul>');
    editor.commands.insertContent('Mats');
    expect(storedHtml(editor)).toBe('<ul><li><p>Tent</p></li><li><p>Lamp</p></li><li><p>Mats</p></li></ul>');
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
