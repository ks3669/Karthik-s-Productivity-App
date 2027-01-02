import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyGuesses, findDoubles, findFees, findHigh, findNewCharges, findPrices, findSeries } from '../../domain/finance/find';
import { addStatement, readStatement } from '../../domain/finance/read';
import { EMPTY_FINANCE, type Guess } from '../../domain/finance/types';
import { bankLine } from './guess/bankLines';
import { makeGuesser } from './guess/guesser';
import shipped from './guess/shipped.json';
import { itemsOf } from './lookItems';

/** From the file of a bank to what the page shows, with the real models. Each part is tested alone in its own folder. */
const bytes = (path: string) => new Uint8Array(readFileSync(`public${path}`)).buffer;
const guess = makeGuesser(
  { reader: bytes(shipped.reader.path), names: bytes(shipped.names.path), companies: bytes(shipped.companies.path) }, shipped.bar
);

function takenIn(name: string) {
  const file = readStatement(readFileSync(`src/domain/finance/read/samples/${name}`, 'utf8'), name);
  if ('problem' in file) throw new Error(file.problem);
  const { data } = addStatement(EMPTY_FINANCE, file, 'checking', name, 1);
  const guesses = new Map<string, Guess>(data.rows.map((row) => [row.id, bankLine(row.description, row.amount) ?? guess([row])[0] ?? {}]));
  return applyGuesses(data, guesses).rows;
}

it('finds all that is hidden in the statement of three months, and nothing else', () => {
  const rows = takenIn('checking-three-months.csv');
  const lineOf = (id: string) => {
    const row = rows.find((one) => one.id === id);
    return `${row?.date} ${row?.amount}`;
  };
  // Nobody knows what the models call a company, so only the rhythm and the money count here.
  expect(findSeries(rows, '2026-12-31').map(({ rhythm, amount, varies, sure }) => [rhythm, amount, varies, sure])).toEqual([
    ['monthly', -145000, false, true],
    ['monthly', -3499, false, true],
    ['every two weeks', 214836, false, true],
    ['monthly', -1549, false, true],
    // the power bill, which the reader calls Home
    ['monthly', -9745, true, true],
    ['monthly', -6500, false, true],
    ['monthly', -1200, false, false]
  ]);
  expect(findDoubles(rows).map(({ rowIds }) => rowIds.map(lineOf))).toEqual([['2026-11-13 -4875', '2026-11-13 -4875']]);
  expect(findHigh(rows).map(({ rowId }) => lineOf(rowId))).toEqual(['2026-12-09 -18640']);
});

it('names each new price, new charge and fee in the words of the page, and nothing else', () => {
  const words = (name: string, today: string) => {
    const rows = takenIn(name);
    const series = findSeries(rows, today);
    return itemsOf({ doubles: [], highs: [], prices: findPrices(rows, series, today), charges: findNewCharges(rows, series, today), fees: findFees(rows) }, rows, today)
      .map(({ title, why }) => `${title}: ${why}`);
  };
  const fees = 'Bank fees, $36.00 in three months: A monthly service fee of $12.00, three times';
  expect(words('checking-new-flags.csv', '2027-01-02')).toEqual([
    'Netflix, now $17.99: It was $15.49 until November. That is $30.00 more a year',
    expect.stringMatching(/^Cloud Nine Storage, now \$9\.99: It began at \$0\.99 on Nov 14\. The full price came on Dec 14$/),
    expect.stringMatching(/^Ironwood Fitness.*, new: \$34\.99 every month since Nov 5\. It has come twice so far$/),
    fees
  ]);
  // The same charges in the other statement are as old as it is, and cost the same all the time.
  expect(words('checking-three-months.csv', '2027-01-02')).toEqual([fees]);
});
