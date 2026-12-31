import { describe, expect, it } from 'vitest';
import { readDay, readStamp, writesDayFirst } from './day';
import { readMoney } from './money';
import { splitRows } from './rows';

describe('amounts', () => {
  it.each([
    ['1,234.5', 123450], ['-0.07', -7], ['0.07', 7], ['.5', 50], ['5.', 500], ['$1,234.56', 123456], ['-$12.34', -1234], ['$-12.34', -1234],
    ['- $12.34', -1234], ['+ $1,200.00', 120000], ['(45.10)', -4510], ['($1,045.10)', -104510], ['$(45.10)', -4510], ['12.00-', -1200],
    ['−12.00', -1200], ['–12.00', -1200], ['45.10 CR', 4510], ['45.10DR', -4510], ['-45.10 DR', -4510], ['1.234,56', 123456], ['12,34', 1234], ['1,234', 123400],
    ['12,345,678.90', 1234567890], ['-84.1200', -8412], ['0.0000', 0], ['-0.00', 0], ['USD 12.30', 1230], ['007.10', 710],
    // decimals would make 1.005 * 100 = 100.49999999999999 and 4.35 * 100 = 434.99999999999994
    ['4.35', 435], ['1.10', 110], ['8.20', 820], ['999999999999.99', 99999999999999],
    // no amounts
    ['', undefined], ['-', undefined], ['--5', undefined], ['-5-', undefined], ['1,23,456', undefined], ['1.2.3', undefined], ['12.345', undefined],
    ['1.5E+3', undefined], ['12 apples', undefined], ['NaN', undefined], ['Infinity', undefined], ['0x10', undefined], ['9999999999999.00', undefined], ['1'.repeat(60), undefined]
  ])('reads %s', (text, cents) => {
    const money = readMoney(text);
    expect(money?.cents).toBe(cents);
    expect(Object.is(money?.cents, -0)).toBe(false);
  });

  it('agrees with whole numbers for every cent up to a hundred dollars, in both ways', () => {
    const all = Array.from({ length: 10_001 }, (_, cents) => ({ cents, text: `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}` }));
    expect(all.filter(({ cents, text }) => readMoney(text)?.cents !== cents)).toEqual([]);
    expect(all.filter(({ cents, text }) => cents && readMoney(`(${text})`)?.cents !== -cents)).toEqual([]);
  });
});

describe('days', () => {
  it.each([
    ['12/31/2026', '2026-12-31'], ['1/2/26', '2026-01-02'], ['2026-12-31', '2026-12-31'], ['2026/1/2', '2026-01-02'], ['12-31-2026', '2026-12-31'],
    ['31-DEC-2026', '2026-12-31'], ['1-Jan-26', '2026-01-01'], ['31 December 2026', '2026-12-31'], ['Dec 31, 2026', '2026-12-31'], ['20261231', '2026-12-31'],
    ['12/31/2026 14:05', '2026-12-31'], ['2026-12-31T23:59:59Z', '2026-12-31'], ['12/31/2026, 2:05 PM', '2026-12-31'], ['12/18/2026 as of 12/17/2026', '2026-12-18'],
    ['02/29/2028', '2028-02-29'], ['02/29/2000', '2000-02-29']
  ])('reads %s', (text, day) => expect(readDay(text)).toEqual({ day }));

  it.each(['02/30/2026', '02/29/2026', '02/29/2100', '04/31/2026', '13/01/2026', '00/10/2026', '10/00/2026', '2026-13-01', '31-Foo-2026', '12/31/0026'])(
    'never makes another day out of %s', (text) => expect(readDay(text)).toEqual({ why: `The day "${text}" does not exist.` }));

  it.each(['pending', '12/31', '12/31/20261', '12.31', '1,234.50', '5550100', '12/31/2026x'])('takes %s for no date', (text) =>
    expect(readDay(text)).toEqual({ why: `"${text}" is not a date.` }));

  it('takes the day in front of the time of a QFX file', () => {
    expect(readStamp('20261231235959.000[-5:EST]')).toEqual({ day: '2026-12-31' });
    expect(readStamp('20260230')).toEqual({ why: 'The day "20260230" does not exist.' });
    expect(readStamp('')).toEqual({ why: 'This row has no date.' });
  });

  it('only takes the day first when the file proves it', () => {
    expect(writesDayFirst(['05/12/2026', '31/12/2026'])).toBe(true);
    expect(writesDayFirst(['05/12/2026', '06/12/2026'])).toBe(false);
    expect(writesDayFirst(['31/12/2026', '12/31/2026'])).toBe(false);
    expect(writesDayFirst(['02/30/2026'])).toBe(false);
  });
});

describe('rows', () => {
  const cells = (text: string, separator = ',') => splitRows(text, separator, 1_000).map((row) => row.cells);

  it('keeps commas, line breaks and marks inside of quotation marks', () => {
    expect(cells('a,"b, c","d ""e"" f"\r\n"two\nlines",x')).toEqual([['a', 'b, c', 'd "e" f'], ['two\nlines', 'x']]);
  });

  it('reads a mark in the middle of the words as a word', () => {
    expect(cells('5" PIPE,1.00\n"BOB "THE MAN" SHOP",2.00')).toEqual([['5" PIPE', '1.00'], ['BOB "THE MAN" SHOP', '2.00']]);
  });

  it('does not lose the rest of the file behind a mark that is never closed', () => {
    expect(cells('"open,1.00\nnext,2.00')).toEqual([['"open', '1.00'], ['next', '2.00']]);
  });

  it('counts rows like a spreadsheet, and leaves the empty ones out', () => {
    expect(splitRows('a,b\n\n,,\r\nc,d', ',', 9)).toEqual([{ row: 1, cells: ['a', 'b'] }, { row: 4, cells: ['c', 'd'] }]);
    expect(splitRows('a\rb\rc', ',', 9).map(({ row }) => row)).toEqual([1, 2, 3]);
  });

  it('stops when there are enough', () => expect(splitRows('a\n'.repeat(50), ',', 7)).toHaveLength(7));
});
