import { describe, expect, it } from 'vitest';
import { EMPTY_FINANCE } from '../types';
import type { FinanceData, Guess, Transaction } from '../types';
import { line } from './madeUp.test.help';
import { keyOf, merchantKey } from './merchant';
import { findSeries } from './series';
import { applyGuesses, markFine, markSeries, teach } from './teach';

/** Any change inside of what went in would throw. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(frozen);
  return value;
}
/** `teach` at any time, where the time does not matter. */
const say = (data: FinanceData, id: string, patch: Parameters<typeof teach>[2]) => teach(data, id, patch, 1);
const saved = (rows: Transaction[], more: Partial<FinanceData> = {}): FinanceData => frozen({ ...EMPTY_FINANCE, rows, ...more });
const lanes = () => [line('2026-10-03', 'SQ *STARLITE LANES 0423 AUSTIN TX', -2400), line('2026-11-03', 'STARLITE LANES AUSTIN TX 9981', -2600), line('2026-11-05', 'H-E-B #123 AUSTIN TX', -9100)];

describe('teach', () => {
  it('gives the line what the person says, and the other lines of the merchant as well', () => {
    const data = saved(lanes());
    const next = teach(data, data.rows[0]!.id, { company: ' Starlite Lanes ', category: 'Entertainment' }, 77);
    expect(next.rows[0]).toMatchObject({ company: 'Starlite Lanes', companyBy: 'you', category: 'Entertainment', categoryBy: 'you' });
    expect(next.rows[1]).toMatchObject({ company: 'Starlite Lanes', companyBy: 'rule', category: 'Entertainment', categoryBy: 'rule' });
    expect(next.rows[2]).toBe(data.rows[2]);
    expect(next.rules).toEqual([{ key: 'STARLITELANES', company: 'Starlite Lanes', category: 'Entertainment', at: 77 }]);
    expect(data.rules).toEqual([]);
  });
  it('never changes another line that the person set, but changes its mind for the rest', () => {
    const data = saved(lanes().slice(0, 2).concat(line('2026-12-03', 'STARLITE LANES', -100)));
    const first = say(data, data.rows[0]!.id, { category: 'Entertainment' });
    const second = say(frozen(first), data.rows[1]!.id, { category: 'Charity & Gifts' });
    expect(second.rows.map(row => row.category)).toEqual(['Entertainment', 'Charity & Gifts', 'Charity & Gifts']);
    expect(second.rules).toHaveLength(1);
    // a category does not wipe out the company that was taught before
    const both = say(frozen(say(data, data.rows[0]!.id, { company: 'Starlite' })), data.rows[0]!.id, { category: 'Entertainment' });
    expect(both.rules[0]).toMatchObject({ company: 'Starlite', category: 'Entertainment' });
  });
  it('spreads nothing from a line that names nobody', () => {
    const data = saved([line('2026-10-03', 'MOBILE DEPOSIT', 2400), line('2026-11-03', 'MOBILE DEPOSIT', 2600)]);
    const next = say(data, data.rows[0]!.id, { category: 'Income' });
    expect(next.rows.map(row => row.category)).toEqual(['Income', undefined]);
    expect(next.rules).toEqual([]);
  });
  it('can take a company away, for this line only', () => {
    const data = saved(lanes().map(row => ({ ...row, company: 'Starlight Travel', companyBy: 'model' as const })));
    const next = say(data, data.rows[0]!.id, { company: '' });
    expect(next.rows[0]).not.toHaveProperty('company');
    expect(next.rows[0]!.companyBy).toBe('you');
    expect(next.rows[1]!.company).toBe('Starlight Travel');
    expect(applyGuesses(frozen(next), new Map([[data.rows[0]!.id, { company: 'Starlight Travel', companyBy: 'model' }]])).rows[0]).not.toHaveProperty('company');
  });
  it('does nothing for a line that is gone, or when nothing is said', () => {
    const data = saved(lanes());
    expect(say(data, 'gone', { category: 'Pets' })).toBe(data);
    expect(say(data, data.rows[0]!.id, {})).toBe(data);
  });
});

describe('applyGuesses', () => {
  it('fills in guesses, but nothing over the person, and the rules of the person on top', () => {
    const [own, other, heb] = lanes();
    const data = saved([{ ...own!, category: 'Pets', categoryBy: 'you' }, other!, heb!], { rules: [{ key: merchantKey(own!.description), category: 'Entertainment', at: 1 }] });
    const guess: Guess = { company: 'Starlite', companyBy: 'model', category: 'Shopping', categoryBy: 'model' };
    const guesses = new Map<string, Guess>([[own!.id, guess], [other!.id, guess], [heb!.id, { category: 'Groceries', categoryBy: 'list' }]]);
    const next = applyGuesses(data, guesses);
    expect(next.rows.map(row => [row.company, row.category, row.categoryBy])).toEqual([['Starlite', 'Pets', 'you'], ['Starlite', 'Entertainment', 'rule'], [undefined, 'Groceries', 'list']]);
  });
  it('uses the rules also without any guess, and keeps what an earlier guess said', () => {
    const [first, second] = lanes();
    const data = saved([{ ...first!, company: 'Starlite', companyBy: 'list' }, second!], { rules: [{ key: 'STARLITELANES', category: 'Entertainment', at: 1 }] });
    expect(applyGuesses(data, new Map()).rows).toMatchObject([{ company: 'Starlite', companyBy: 'list', category: 'Entertainment' }, { category: 'Entertainment' }]);
    expect(applyGuesses(data, new Map()).rows[1]).not.toHaveProperty('company');
  });
});

describe('marks', () => {
  it('says once that a line is fine', () => {
    const data = saved(lanes());
    const id = data.rows[0]!.id;
    const next = markFine(frozen(markFine(data, [id], 'duplicate')), [id, 'gone'], 'duplicate');
    expect(next.rows[0]!.fine).toEqual(['duplicate']);
    expect(markFine(next, [id], 'unusual').rows[0]!.fine).toEqual(['duplicate', 'unusual']);
    expect(next.rows[1]).toBe(data.rows[1]);
  });
  it('keeps the reminder of a series, and adds to it', () => {
    const next = markSeries(frozen(markSeries(saved([]), 'NETFLIX', { reminderId: 'm1' })), 'NETFLIX', { quiet: true });
    expect(next.series).toEqual([{ key: 'NETFLIX', reminderId: 'm1', quiet: true }]);
  });
  it('moves the mark along when the series gets another name, so no reminder is offered twice', () => {
    const rows = ['2026-09-14', '2026-10-14', '2026-11-14', '2026-12-14'].map(date => line(date, 'NFLX DIGITAL 1234', -1549, 'Subscriptions'));
    const [before] = findSeries(rows, '2026-12-20');
    const data = frozen(markSeries(saved(rows), before!.key, { reminderId: 'm1' }));
    const next = say(data, rows[0]!.id, { company: 'Netflix' });
    const [after] = findSeries(next.rows, '2026-12-20');
    expect(after!.key).not.toBe(before!.key);
    expect(next.series).toEqual([{ key: after!.key, reminderId: 'm1' }]);
    expect(keyOf(next.rows[0]!)).toBe(after!.key);
  });
});
