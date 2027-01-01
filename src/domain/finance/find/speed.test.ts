import { expect, it } from 'vitest';
import { whatComesBack } from './charts';
import { findDoubles } from './doubles';
import { findHigh } from './high';
import { line, madeUpAccount } from './madeUp.test.help';
import { merchantKey, plainName } from './merchant';
import { daysOf, flowOf, partsOf, runningOf, stepsOf, stretchOf, stretchSum } from './period';
import { findSeries } from './series';
import { nameToShare } from './share';
import { applyGuesses } from './teach';
import { EMPTY_FINANCE } from '../types';

/** The work of the processor so far, in milliseconds. The clock on the wall would fail this test on a busy machine. */
const work = (): number => {
  const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number; system: number } } };
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

it('counts 10,000 lines well under a second', () => {
  const rows = [1, 2, 3, 4, 5].flatMap(seed => madeUpAccount(seed, '2024-01-01', '2026-12-31', { visits: 3 }).rows.map(row => ({ ...row, id: `${seed}-${row.id}`, accountId: String(seed) }))).slice(0, 10000);
  expect(rows).toHaveLength(10000);
  const before = work();
  const today = '2026-12-31';
  const series = findSeries(rows, today);
  findDoubles(rows);
  findHigh(rows);
  whatComesBack(series, rows, '2026-12');
  partsOf(rows, stretchOf('2026-12', 'month'));
  stepsOf(rows, stretchOf('2026-12', 'year'));
  runningOf(rows, stretchOf('2026-12', 'month'), 'out', today);
  applyGuesses({ ...EMPTY_FINANCE, rows }, new Map());
  const took = Math.round(work() - before);
  console.info(`10,000 lines: ${took} ms of work, ${series.length} series`);
  expect(took).toBeLessThan(1000);
});

it('is not slowed down by a text that was written to do so', () => {
  const long = (piece: string, end = '') => piece.repeat(Math.ceil(20000 / piece.length)) + end;
  const texts = {
    'DES and ID again and again': long(' DES: ID:'), 'the same with an end that nearly fits': long('A DES: ID:', 'XINDN:'),
    'dots with a letter behind them': long('.', 'A'), 'one long word': long('A'),
    'marks that go one by one': `ACME ${long('# ')}`, 'spaces with a letter behind them': long(' ', 'A'), 'stars': long('*A ')
  };
  for (const [name, text] of Object.entries(texts)) {
    const rows = Array.from({ length: 1000 }, (_, at) => line(`2026-12-${String(1 + (at % 28)).padStart(2, '0')}`, text, -2000 - (at % 3), at % 2 ? 'Shopping' : undefined, { memo: text }));
    const before = work();
    expect(merchantKey(text).length, name).toBeLessThan(250);
    plainName(text);
    nameToShare({ description: text });
    findSeries(rows, '2026-12-31');
    findDoubles(rows);
    findHigh(rows);
    partsOf(rows, stretchOf('2026-12', 'month'));
    flowOf(rows, stretchOf('2026-12', 'month'));
    runningOf(rows, stretchOf('2026-12', 'month'), 'out', '2026-12-31');
    // about 150 when this was written, and minutes for one single line before the text was cut
    expect(work() - before, name).toBeLessThan(1500);
  }
});

it('counts 50,000 lines of one single day', () => {
  const rows = Array.from({ length: 50000 }, (_, at) => line('2026-12-12', `SHOP ${at % 50} AUSTIN TX`, -100 - (at % 900), 'Shopping'));
  const before = work();
  runningOf(rows, stretchOf('2026-12', 'month'), 'out', '2026-12-31');
  expect(work() - before).toBeLessThan(1000);
});

it('counts all five charts of a year for 5,000 lines before anybody sees a wait', () => {
  const rows = [1, 2].flatMap(seed => madeUpAccount(seed, '2024-01-01', '2026-12-31', { visits: 4 }).rows).slice(0, 5000);
  expect(rows).toHaveLength(5000);
  const before = work();
  const stretch = stretchOf('2026-12', 'year');
  stretchSum(rows, stretch);
  partsOf(rows, stretch);
  stepsOf(rows, stretch);
  runningOf(rows, stretch, 'left', '2026-12-31');
  flowOf(rows, stretch);
  daysOf(rows, stretch, '2026-12-31');
  const took = Math.round(work() - before);
  console.info(`5,000 lines, a year: ${took} ms of work`);
  // about 20 when this was written
  expect(took).toBeLessThan(300);
});
