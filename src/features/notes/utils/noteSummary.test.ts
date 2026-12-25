// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changedLabel,
  createdLabel,
  formatNoteUpdatedLabel,
  getNoteWordCount,
  isNoteEffectivelyEmpty,
  noteExcerpt,
  noteName,
  wordsLabel
} from './noteSummary';

afterEach(() => vi.useRealTimers());

describe('noteSummary utilities', () => {
  it('detects completely empty or whitespace-only notes accurately', () => {
    expect(isNoteEffectivelyEmpty('', '')).toBe(true);
    expect(isNoteEffectivelyEmpty('   \t\n ', '')).toBe(true);
    expect(isNoteEffectivelyEmpty(' ', '<p>   </p><p>&nbsp;</p>')).toBe(true);
    expect(isNoteEffectivelyEmpty(' ', '<ol><li><p>  </p></li></ol>')).toBe(true);

    expect(isNoteEffectivelyEmpty('a', '')).toBe(false);
    expect(isNoteEffectivelyEmpty('', '<p>hi</p>')).toBe(false);
    expect(isNoteEffectivelyEmpty('', '<p> 1 </p>')).toBe(false);
  });

  it('shows the first words of a note as they were written', () => {
    expect(noteExcerpt('<h1>Health</h1><p>Drink water regularly.</p><p>Track morning steps</p><p>Sleep</p>')).toBe(
      'Drink water regularly. Track morning steps · Sleep'
    );
    expect(noteExcerpt('<ol><li><p>Core storage</p><ul><li><p>Keys</p></li></ul></li><li><p>Pages</p></li></ol>')).toBe(
      'Core storage · Keys · Pages'
    );
  });

  it('shows what is still open in a checklist, in the new and in the old form', () => {
    const task = (done: boolean, text: string) =>
      `<li data-type="taskItem" data-checked="${done}"><p>${text}</p></li>`;
    expect(noteExcerpt(`<ul data-type="taskList">${task(true, 'Fix padding')}${task(false, 'Check dark mode')}</ul>`)).toBe(
      'Check dark mode'
    );
    expect(noteExcerpt(`<ul data-type="taskList">${task(true, 'Fix padding')}</ul>`)).toBe('All done');
    const row = (done: string, text: string) =>
      `<div class="note-check-row"><input type="checkbox"${done}><span class="note-check-text">${text}</span></div>`;
    expect(noteExcerpt(row(' checked', 'Old and done') + row('', 'Old and open'))).toBe('Old and open');
  });

  it('says so when there is nothing to show, and never grows without end', () => {
    expect(noteExcerpt('')).toBe('No text yet');
    expect(noteExcerpt('<p> </p>')).toBe('No text yet');
    expect(noteExcerpt('<h1>Only</h1><h2>two headings</h2>')).toBe('Only two headings');
    expect(noteExcerpt('<div>Very old</div><div>note</div>')).toBe('Very old note');
    expect(noteExcerpt(`<h1>${'word '.repeat(5000)}</h1>`).length).toBeLessThanOrEqual(320);
    expect(noteExcerpt(`<p>${'word '.repeat(5000)}</p>`).length).toBeLessThanOrEqual(320);
  });

  it('counts words', () => {
    expect(getNoteWordCount('<p>Remember to drink water regularly. Track morning steps.</p>')).toBe(8);
    expect(getNoteWordCount('<h1>One</h1><p>two</p>')).toBe(2);
    expect(getNoteWordCount('')).toBe(0);
    expect([0, 1, 2].map(wordsLabel)).toEqual(['0\u00a0words', '1\u00a0word', '2\u00a0words']);
  });

  it('says when a note was changed and made, with the year only when it is another one', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12, 0) });
    const ago = (minutes: number) => Date.now() - minutes * 60_000;
    expect([0, 5, 60, 26 * 60, 6 * 24 * 60, 7 * 24 * 60].map((minutes) => formatNoteUpdatedLabel(ago(minutes)))).toEqual([
      'Just now', '5m ago', '1h ago', '1d ago', '6d ago', 'Dec 17'
    ]);
    expect(changedLabel(ago(0))).toBe('Changed just now');
    expect(createdLabel(new Date(2026, 0, 2).getTime())).toBe('Created Jan 2');
    expect(createdLabel(new Date(2025, 11, 31).getTime())).toBe('Created Dec 31, 2025');
    expect(formatNoteUpdatedLabel(new Date(2025, 11, 31).getTime())).toBe('Dec 31, 2025');
  });

  it('has a name for a note without a title', () => {
    expect(noteName({ title: ' Trip ' })).toBe('Trip');
    expect(noteName({ title: '  ' })).toBe('Untitled Note');
  });
});
