// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { expect, it } from 'vitest';
import { placeInLines } from './noteEditor';
import { htmlFromWords, htmlToRead, plainWords } from './noteHtml';
import { createNoteTipTapExtensions, storedHtml } from './tiptapConfig';

const editorWith = (words: string) => new Editor({
  extensions: createNoteTipTapExtensions(), content: htmlFromWords(words), parseOptions: { preserveWhitespace: 'full' }
});

it.each(['', 'Tea', 'Tea ', '  two  spaces ', 'One\n\nThree', '\nTwo', 'a < b & "c" > d', 'nbsp\u00a0here', '- not a list\n# not a heading', 'かばん 🌊'])(
  'gives every letter of %j to the editor, which writes it in the same way', (words) => {
    expect(plainWords(htmlFromWords(words))).toBe(words);
    const editor = editorWith(words);
    expect(editor.getText({ blockSeparator: '\n' })).toBe(words);
    expect(storedHtml(editor)).toBe(words ? htmlFromWords(words) : '');
    editor.destroy();
  }
);

it('knows which notes have more than plain lines, so that nothing of them gets lost', () => {
  expect(plainWords('')).toBe('');
  expect(plainWords('<p>One</p>\n<p><br></p><p>Two</p>')).toBe('One\n\nTwo');
  for (const html of ['<h1>Title</h1>', '<p>a <strong>b</strong></p>', '<p>a<br>b</p>', '<ul><li><p>a</p></li></ul>', 'only words',
    '<p data-x="1">a</p>', '<p>a</p><blockquote><p>b</p></blockquote>', '<p>a\nb</p>']) expect(plainWords(html), html).toBeNull();
});

it('finds the same letters in the editor as in the simple field', () => {
  const words = 'One\n\nThree 🌊\nEnd';
  const editor = editorWith(words);
  const { doc } = editor.state;
  for (let from = 0; from <= words.length; from++) {
    for (let to = from; to <= words.length; to++) {
      const place = placeInLines(doc, from, to);
      expect(doc.textBetween(place.from, place.to, '\n'), `${from} to ${to}`).toBe(words.slice(from, to));
    }
  }
  editor.destroy();
});

it('shows a text to read with the boxes of a checklist, and nothing that could run', () => {
  const page = document.createElement('div');
  const item = (words: string, isDone: boolean) => `<li data-type="taskItem" data-checked="${isDone}"><label><input type="checkbox"><span></span></label><div><p>${words}</p><p>More</p></div></li>`;
  page.innerHTML = htmlToRead(`<p></p><ul data-type="taskList">${item('Tea', true)}${item('Milk', false)}</ul><img src=x onerror=alert(1)><p onclick="alert(1)">End<script>alert(1)</script></p>`);
  expect([...page.querySelectorAll('input')].map((box) => box.checked)).toEqual([true, false]);
  expect([...page.querySelectorAll('li > div')].map((words) => words.innerHTML)).toEqual(['<p>Tea</p><p>More</p>', '<p>Milk</p><p>More</p>']);
  expect(page.querySelector('p')?.innerHTML).toBe('<br>');
  expect(page.innerHTML).not.toMatch(/alert|onclick|<img|<script/);
  page.innerHTML = htmlToRead('<p> a\n  <em> b</em></p><ul><li><p>c</p></li></ul>');
  expect(page.innerHTML).toBe('<p>a <em> b</em></p><ul><li><p>c</p></li></ul><p><br></p>');
  // Checklists from before the editor have a shape of their own.
  page.innerHTML = htmlToRead('<div class="note-check-row"><input type="checkbox" checked><span class="note-check-text">Old</span></div>');
  expect([page.querySelector('input')?.checked, page.querySelector('li > div')?.textContent]).toEqual([true, 'Old']);
});
