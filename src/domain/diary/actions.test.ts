import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  cleanDiaryDetails, cleanDiaryId, DIARY_ACTIONS, DIARY_DATES, DIARY_FLAGS, DIARY_IDS, DIARY_NUMBERS, DIARY_WORDS,
  type DiaryDetails
} from './actions';

const clean = (details: object) => cleanDiaryDetails(details as DiaryDetails);

it('keeps words of a person out, whatever the code around it does', () => {
  // The wrong name, the wrong kind of value, or a text where a listed word belongs.
  expect(clean({
    title: 'Call the bank about the loan', query: 'loan', html: '<p>Loan</p>', category: 'Loan', due: 'when the loan is due',
    note: 'the loan', step: 'loan', words: 'loan', done: 'loan', from: 7, open: true, constructor: 'loan', toString: 'home'
  })).toEqual({});
  expect(clean({ words: Number.NaN, late: Number.POSITIVE_INFINITY, due: '2027-1-5', due_was: '2027-01-05 09:30' })).toEqual({});
  expect(clean({ category: null, due: undefined })).toEqual({});
  expect(cleanDiaryDetails()).toEqual({});
});

it('keeps listed words, whole numbers, flags, dates and ids', () => {
  const details: DiaryDetails = {
    category: 'health', from: 'late_bar', change: 'later', due: '2027-01-05', due_was: '2027-01-04T09:30', words: 4, late: -12,
    moves: 3, done: false, note: 'n_1a2b3c', step: '3f1c2a10-0000-4000-8000-000000000001'
  };
  expect(cleanDiaryDetails(details)).toEqual(details);
  expect(clean({ seconds: 12.6, late: -0.4 })).toEqual({ seconds: 13, late: -0 });
});

it('takes ids that the app makes, and nothing that reads like a word', () => {
  for (const id of ['3f1c2a10-0000-4000-8000-000000000001', 'm1abc-2de', 'seed_note_3', '1735000000000-x1']) {
    expect(cleanDiaryId(id)).toBe(id);
  }
  for (const id of ['', 'dentist', 'two words 2', 'ann@example.com1', 'x'.repeat(80) + '1', 7, null, undefined]) {
    expect(cleanDiaryId(id)).toBeUndefined();
  }
});

it('has one meaning for each name', () => {
  const names = [...Object.keys(DIARY_WORDS), ...DIARY_DATES, ...DIARY_IDS, ...DIARY_NUMBERS, ...DIARY_FLAGS];
  expect(new Set(names).size).toBe(names.length);
  // The pack splits names at spaces.
  for (const name of [...names, ...Object.keys(DIARY_ACTIONS)]) expect(name).toMatch(/^[a-z_]+(\.[a-z_]+)?$/);
  for (const text of Object.values(DIARY_ACTIONS)) expect(text).toMatch(/^[A-Z].*\.$/);
});

it('lists nothing that is never written', () => {
  const source = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file) && file !== join('domain', 'diary', 'actions.ts'))
    .map((file) => readFileSync(join('src', file), 'utf8')).join('\n');
  const words = [...Object.keys(DIARY_ACTIONS), ...new Set(Object.values(DIARY_WORDS).flat())];
  expect(words.filter((word) => !source.includes(`'${word}'`))).toEqual([]);
  const names = [...Object.keys(DIARY_WORDS), ...DIARY_DATES, ...DIARY_IDS, ...DIARY_NUMBERS, ...DIARY_FLAGS];
  expect(names.filter((name) => !new RegExp(`[{,(\\s]${name}(:| }|,|\\))`).test(source))).toEqual([]);
});
