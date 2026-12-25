// @vitest-environment jsdom
import { Editor, getSchema } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import { createNoteTipTapExtensions, storedHtml } from './tiptapConfig';

const open: Editor[] = [];
const paper = () => {
  const editor = new Editor({ extensions: createNoteTipTapExtensions() });
  open.push(editor);
  return editor;
};
/** Letter by letter, the way a browser hands them over. */
function typed(words: string, editor = paper()): string {
  for (const letter of words) {
    const { from, to } = editor.state.selection;
    const plain = () => editor.state.tr.insertText(letter, from, to);
    if (!editor.view.someProp('handleTextInput', (take) => take(editor.view, from, to, letter, plain))) editor.view.dispatch(plain());
  }
  return storedHtml(editor);
}
/** The three ways in which words come into a note: typed, pasted as plain text, and pasted out of a web page. */
function everyWay(words: string) {
  const [plain, page] = [paper(), paper()];
  // The browser of these tests has no clipboard.
  const event = new Event('paste') as ClipboardEvent;
  plain.view.pasteText(words, event);
  page.view.pasteHTML(`<p>${words}</p>`, event);
  return { typed: typed(words), plain: storedHtml(plain), page: storedHtml(page) };
}
const all = (html: string) => ({ typed: `<p>${html}</p>`, plain: `<p>${html}</p>`, page: `<p>${html}</p>` });

afterEach(() => open.splice(0).forEach((editor) => editor.destroy()));

describe('the note editor', () => {
  it('makes only what is still there after the note is saved', () => {
    const { nodes, marks } = getSchema(createNoteTipTapExtensions());
    const tags = [...Object.values(nodes), ...Object.values(marks)]
      .filter((type) => type.spec.toDOM)
      // How each one is written down: the tag comes first.
      .map((type) => (type.spec.toDOM as (item: unknown) => [string])(type.create())[0]);
    expect(tags).toEqual(expect.arrayContaining(['h1', 'li', 'strong', 'u']));
    expect(tags.filter((tag) => !sanitizeRichHtml(`<${tag}>x</${tag}>`).includes(`<${tag}`))).toEqual([]);
  });
});

describe('stars and underscores', () => {
  it.each([
    '5 * 3 * 2 = 30',
    '2 ** 3 ** 4 = x',
    'Beds: 2 * 4 m and 3 * 5 m. Rent 900 * and heating * extra',
    'Delete *.txt and *.doc',
    'Anna *1990, Ben *1992',
    'Name _ Date _ Place',
    'Signed: __ Date: __ .',
    '5*3*2 and snake_case_name'
  ])('"%s" stays as it was written', (words) => {
    expect(everyWay(words)).toEqual(all(words));
  });

  it.each([
    ['*slanted*', '<em>slanted</em>'],
    ['**bold**', '<strong>bold</strong>'],
    ['_slanted_', '<em>slanted</em>'],
    ['__bold__', '<strong>bold</strong>'],
    ['*x*', '<em>x</em>'],
    ['*a few words* and **so on**', '<em>a few words</em> and <strong>so on</strong>'],
    ['3 * 4 m, *really*', '3 * 4 m, <em>really</em>'],
    ['*one* *two*', '<em>one</em> <em>two</em>']
  ])('"%s" becomes %s', (words, html) => {
    expect(everyWay(words)).toEqual(all(html));
  });

  it('start a list at the beginning of a line, and Backspace gives the signs back', () => {
    expect(typed('* milk')).toBe('<ul><li><p>milk</p></li></ul>');
    const editor = paper();
    typed('*slanted*', editor);
    editor.commands.undoInputRule();
    expect(storedHtml(editor)).toBe('<p>*slanted*</p>');
  });
});
