// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { extractUncheckedChecklistTasks } from '../../../core/bridge/playgroundBridge';
import { normalizeLegacyNoteHtml } from './noteHtml';
import { noteLines } from './noteLines';

const box = (words: string, isDone = false, below = '') =>
  `<li data-checked="${isDone}" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>${words}</p>${below}</div></li>`;
const list = (...lines: string[]) => `<ul data-type="taskList">${lines.join('')}</ul>`;
const seen = (html: string) => noteLines(html).map(({ words, kind }) => `${kind}: ${words}`);

describe('the lines of a note', () => {
  it('says for each line where it stands', () => {
    expect(seen('<h2>Week</h2><p>Call <strong>the</strong> bank</p><ul><li><p>Bread</p><ul><li><p>With seeds</p></li></ul></li></ul><ol><li><p>Pack</p></li></ol>'
      + '<blockquote><p>Said Ana</p></blockquote><pre><code>at 5</code></pre><table><tbody><tr><td><p>Monday</p></td></tr></tbody></table>')).toEqual([
      'other: Week', 'plain: Call the bank', 'bullet: Bread', 'bullet: With seeds', 'number: Pack', 'other: Said Ana', 'other: at 5', 'other: Monday'
    ]);
  });

  it('keeps the lines of one paragraph apart, and leaves out empty ones', () => {
    expect(seen('<p>Call mom<br>Buy   milk</p><p></p><p><br></p>')).toEqual(['plain: Call mom', 'plain: Buy milk']);
  });

  it('reads an open box in the same words as the bell behind it', () => {
    const html = list(box('Buy soil'), box('Food', false, list(box('Bread'))), box('Warm jackets', true));
    expect(seen(html)).toEqual(['box: Buy soil', 'box: Food', 'box: Bread', 'other: Warm jackets']);
    expect(noteLines(html).filter(({ kind }) => kind === 'box').map(({ words }) => words)).toEqual(extractUncheckedChecklistTasks(html));
  });

  it('reads lists without paragraphs, and the checklists of old notes', () => {
    expect(seen('<ul><li>Tea<ul><li>Green</li></ul></li></ul>')).toEqual(['bullet: Tea', 'bullet: Green']);
    const old = '<div class="note-check-row"><input type="checkbox"><span class="note-check-text">Buy soil</span></div>'
      + '<div class="note-check-row"><input type="checkbox" checked><span class="note-check-text">Done</span></div>';
    expect(seen(normalizeLegacyNoteHtml(old))).toEqual(['box: Buy soil', 'other: Done']);
  });
});
