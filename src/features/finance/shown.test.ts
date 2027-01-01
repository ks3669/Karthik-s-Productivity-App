import { expect, it } from 'vitest';
import { daysOf, flowOf, keyOf, partsOf, runningOf, stepsOf, stretchOf, stretchSum, thisMonth, whereItWent } from '../../domain/finance/find';
import { dice, madeUpAccount } from '../../domain/finance/find/madeUp.test.help';
import type { Period, Transaction } from '../../domain/finance/types';
import { ALL, forNewStretch, isAll, isLedFrom, linesInside, linesOfDay, linesOfEnd, linesOfPart, linesOfStep, pick, shownWords, type Only, type Shown } from './shown';

const row = (id: string, date: string, amount: number, more: Partial<Transaction> = {}): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date, description: `SHOP ${id}`, amount, ...more });
const rows = [
  row('coffee', '2026-12-01', -450, { company: 'Corner Cup', category: 'Restaurants', note: 'with Ann' }),
  row('rent', '2026-12-01', -145000, { company: 'Oakridge', category: 'Housing', accountId: 'b' }),
  row('pay', '2026-12-11', 214836, { category: 'Income' }),
  row('move', '2026-12-15', -30000, { category: 'Transfer' }),
  row('riddle', '2026-12-20', -999, { category: 'Unclear' }),
  row('blank', '2026-12-21', -120450),
  row('early', '2026-02-03', -500, { company: 'Corner Cup', category: 'Restaurants' }),
  row('old', '2025-12-01', -500, { company: 'Corner Cup', category: 'Restaurants' })
];
const december = stretchOf('2026-12', 'month');
const ids = (shown: Partial<Shown>) => pick(rows, december, { ...ALL, ...shown }).map(({ id }) => id);

it('shows the month, newest first, and lines of one day in the order of the bank', () => {
  expect(ids({})).toEqual(['blank', 'riddle', 'move', 'pay', 'coffee', 'rent']);
});

it('finds by company, bank words, note and amount', () => {
  expect(ids({ find: 'corner' })).toEqual(['coffee']);
  expect(ids({ find: 'SHOP ann' })).toEqual(['coffee']);
  expect(ids({ find: '$1,204.50' })).toEqual(['blank']);
  expect(ids({ find: 'nothing like it' })).toEqual([]);
});

it('counts a line that nobody could read as one without a category', () => {
  expect(ids({ category: 'none' })).toEqual(['blank', 'riddle']);
  expect(ids({ category: 'Housing' })).toEqual(['rent']);
  expect(ids({ category: 'Housing', account: 'a' })).toEqual([]);
});

it('leads from each chart to the lines it has counted', () => {
  expect(ids({ only: { by: 'in' } })).toEqual(['pay']);
  // Moving money between own accounts is not spending.
  expect(ids({ only: { by: 'out' } })).toEqual(['blank', 'riddle', 'coffee', 'rent']);
  expect(ids({ only: { by: 'day', day: '2026-12-01' } })).toEqual(['coffee', 'rent']);
  expect(ids({ only: { by: 'bar', name: 'No category', categories: ['Unclear'] } })).toEqual(['blank', 'riddle']);
  expect(ids({ only: { by: 'bar', name: 'Everything else', categories: ['Housing', 'Unclear'], but: true } })).toEqual(['coffee']);
  expect(ids({ only: { by: 'merchant', key: keyOf(rows[0]!), name: 'Corner Cup', year: '2026' } })).toEqual(['coffee', 'early']);
  expect(ids({ only: { by: 'rows', ids: ['old', 'pay'], name: 'x' } })).toEqual(['pay', 'old']);
});

it('says above the list what it shows', () => {
  const accounts = [{ id: 'a', name: 'Checking', kind: 'checking' as const, lastDigits: '4417' }];
  expect(shownWords(ALL, accounts)).toBe('All lines');
  expect(shownWords({ ...ALL, category: 'Pets', account: 'a', find: ' food ' }, accounts)).toBe('Pets, Bank account ··4417, “food”');
  expect(shownWords({ ...ALL, only: { by: 'merchant', key: 'N', name: 'Netflix', year: '2026' } }, accounts)).toBe('Netflix in 2026');
  expect(isAll({ ...ALL, find: '  ' })).toBe(true);
});

it('keeps a category for the next month or length of time, but not a day or a merchant', () => {
  expect(forNewStretch({ ...ALL, category: 'Pets' }).category).toBe('Pets');
  expect(forNewStretch({ ...ALL, only: { by: 'in' } }).only).toEqual({ by: 'in' });
  expect(forNewStretch({ ...ALL, only: { by: 'day', day: '2026-12-01' } }).only).toBeNull();
});

it('shows behind In, Out and each bar exactly the lines that add up to it, also when more came back than was spent', () => {
  // The example of the review: $20 was spent on shopping and $100 came back, so $80 came in and nothing went out.
  const shop = { company: 'Harbor Outfitters', category: 'Shopping' as const };
  const month = [row('bought', '2026-12-02', -2000, shop), row('back', '2026-12-09', 10000, { ...shop, description: 'HARBOR OUTFITTERS REFUND' })];
  const lines = (all: Transaction[], shown: Partial<Shown>) => pick(all, december, { ...ALL, ...shown });
  const sum = (all: Transaction[], shown: Partial<Shown>) => lines(all, shown).reduce((cents, { amount }) => cents + amount, 0);
  expect(thisMonth(month, '2026-12')).toMatchObject({ in: 8000, out: 0 });
  expect(lines(month, { only: { by: 'in' } }).map(({ id }) => id)).toEqual(['back', 'bought']);
  expect(lines(month, { only: { by: 'out' } })).toEqual([]);
  // The day still shows what was bought on it.
  expect(lines(month, { only: { by: 'day', day: '2026-12-02' } }).map(({ id }) => id)).toEqual(['bought']);

  // And together with all the other lines of the month.
  const all = [...rows, ...month];
  const { in: came, out } = thisMonth(all, '2026-12');
  expect(sum(all, { only: { by: 'in' } })).toBe(came);
  expect(-sum(all, { only: { by: 'out' } })).toBe(out);
  for (const { category, amount } of whereItWent(all, '2026-12')) {
    expect(-sum(all, { only: { by: 'bar', name: 'x', categories: [category ?? 'Unclear'] } })).toBe(amount);
  }
});

/** A year and a half in which so much of the money goes the other way, so that whole categories turn into money in. */
function madeUp(seed: number, turned: number): Transaction[] {
  const roll = dice(seed);
  return madeUpAccount(seed, '2025-07-01', '2026-12-31', { known: 0.8 }).rows.map((one) => (roll.chance(turned) ? { ...one, amount: -one.amount } : one));
}

it('leads from every part of the five charts to lines that add up to it, in every stretch', () => {
  const today = '2027-01-01';
  let compared = 0;
  for (const all of [madeUp(1, 0), madeUp(2, 0.1), madeUp(3, 0.5)]) {
    for (const period of ['month', '3m', '6m', 'year'] as Period[]) {
      const stretch = stretchOf('2026-12', period);
      const check = (only: Only, cents: number) => {
        expect({ only, cents: pick(all, stretch, { ...ALL, only }).reduce((sum, { amount }) => sum + amount, 0) }).toEqual({ only, cents });
        compared++;
      };
      const top = stretchSum(all, stretch);
      check({ by: 'in' }, top.in);
      check({ by: 'out' }, 0 - top.out);
      const parts = partsOf(all, stretch);
      for (const part of parts) {
        check(linesOfPart(part, parts), -part.amount);
        for (const inside of part.inside) check(linesInside(inside, part, parts), -inside.amount);
      }
      const flow = flowOf(all, stretch);
      for (const end of [...flow.sources, ...flow.uses]) {
        const only = linesOfEnd(end, flow);
        if (only) check(only, end.kind === 'use' ? -end.amount : end.amount);
        else expect(['left', 'from before']).toContain(end.kind);
      }
      for (const step of stepsOf(all, stretch)) {
        check(linesOfStep(step), step.left);
        check(linesOfStep(step, 'in'), step.in);
        check(linesOfStep(step, 'out'), 0 - step.out);
      }
      if (period === 'year') continue;
      for (const follow of ['out', 'in', 'left'] as const) {
        for (const day of runningOf(all, stretch, follow, today)) check(linesOfDay(day, follow), follow === 'out' ? 0 - day.added : day.added);
      }
      for (const day of daysOf(all, stretch, today)) check(linesOfDay(day), 0 - day.out);
    }
  }
  expect(compared).toBeGreaterThan(3000);
});

/** A few lines with small round amounts, so that a company or a whole category often adds up to nothing, or below it. */
function fewLines(seed: number): Transaction[] {
  const roll = dice(seed);
  return Array.from({ length: roll.whole(3, 14) }, (_, index) => {
    const category = roll.pick(['Groceries', 'Health', 'Shopping', 'Income', undefined] as const);
    const day = String(roll.whole(1, 31)).padStart(2, '0');
    return row(`few${index}`, `2026-12-${day}`, roll.whole(1, 5) * (roll.chance(0.65) ? -1000 : 1000), {
      description: `${category ?? 'OTHER'} SHOP`, company: `${category ?? 'Other'} ${roll.pick(['Oak', 'Elm', 'Birch'])}`, ...(category ? { category } : {})
    });
  });
}

it('leads from every part to its own lines and payments, also when a category adds up to nothing', () => {
  let nothing = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const all = fewLines(seed);
    const behind = (only: Only) => {
      const lines = pick(all, december, { ...ALL, only });
      return { amount: lines.reduce((sum, { amount }) => sum - amount, 0), count: lines.filter(({ amount }) => amount < 0).length };
    };
    for (const [most, companies] of [[7, 7], [2, 7], [2, 1], [1, 2]] as const) {
      const parts = partsOf(all, december, most, companies);
      for (const part of parts) {
        expect({ seed, part: part.label, ...behind(linesOfPart(part, parts)) }).toEqual({ seed, part: part.label, amount: part.amount, count: part.count });
        expect({ seed, part: part.label, amount: part.inside.reduce((sum, { amount }) => sum + amount, 0) }).toEqual({ seed, part: part.label, amount: part.amount });
        for (const one of part.inside) {
          expect({ seed, one: one.label, ...behind(linesInside(one, part, parts)) }).toEqual({ seed, one: one.label, amount: one.amount, count: one.count });
        }
      }
    }
    const sums = new Map<string, number>();
    for (const { category = 'none', amount } of all) sums.set(category, (sums.get(category) ?? 0) + amount);
    if ([...sums.values()].includes(0)) nothing++;
  }
  expect(nothing).toBeGreaterThan(50);
});

it('says above the list which part of a chart it shows', () => {
  const words = (only: Only | null) => shownWords({ ...ALL, only }, []);
  const week = { from: '2026-12-07', to: '2026-12-13', isMonth: false, in: 1, out: 1, left: 0 };
  expect(words(linesOfStep(week))).toBe('Week of Dec 7');
  // a week that the stretch has cut says its days
  expect(words(linesOfStep({ ...week, from: '2026-10-01', to: '2026-10-04' }))).toBe('Oct 1 to 4');
  expect(words(linesOfStep({ ...week, from: '2026-03-01', to: '2026-03-01' }))).toBe('Mar 1');
  expect(words(linesOfStep({ ...week, from: '2026-12-01', to: '2026-12-31', isMonth: true }, 'in'))).toBe('December 2026, money in');
  expect(words(linesOfDay({ day: '2026-12-09' }))).toBe('Spent on Dec 9');
  expect(words(linesOfDay({ day: '2026-12-09' }, 'in'))).toBe('Came in on Dec 9');
  const end = { label: 'Brightwater', amount: 1, kind: 'source' as const, key: 'BRIGHTWATER' };
  expect(words(linesOfEnd(end, { sources: [end], uses: [] }))).toBe('From Brightwater');
  const inside = { label: 'Target', key: 'TARGET', amount: 1, share: 1, count: 1 };
  const part = { label: 'Shopping', category: 'Shopping' as const, amount: 1, share: 1, count: 1, inside: [inside] };
  expect(words(linesInside(inside, part, [part]))).toBe('Target, Shopping');
  // one part belongs to the time that was open
  expect(forNewStretch({ ...ALL, only: linesOfPart(part, [part]) }).only).toBeNull();
});

it('shows all lines of a stretch and no other', () => {
  const all = pick(rows, stretchOf('2026-12', 'year'), ALL).map(({ id }) => id);
  expect(all).toEqual(['blank', 'riddle', 'move', 'pay', 'coffee', 'rent', 'early']);
});

it('leads from a whole category on the left of the flow to all its lines', () => {
  const all = [
    row('pay', '2026-12-11', 214836, { description: 'BRIGHTWATER LOGISTICS PAYROLL', category: 'Bills & Utilities' }),
    row('power', '2026-12-15', -9745, { description: 'CEDAR VALLEY ELECTRIC', category: 'Bills & Utilities' }),
    row('bonus', '2026-12-16', 5000, { description: 'BRIGHTWATER LOGISTICS PAYROLL', category: 'Income' })
  ];
  const stretch = stretchOf('2026-12', 'month');
  const flow = flowOf(all, stretch);
  const lists = flow.sources.map((end) => [end.label, pick(all, stretch, { ...ALL, only: linesOfEnd(end, flow) }).map(({ id }) => id)]);
  expect(lists).toEqual([['Bills & Utilities', ['power', 'pay']], ['Brightwater Logistics', ['bonus']]]);
});

it('knows whether the lines that are shown belong to a part', () => {
  const all = madeUp(2, 0);
  const stretch = stretchOf('2026-12', '3m');
  const parts = partsOf(all, stretch);
  const places = parts.flatMap((part) => [linesOfPart(part, parts), ...part.inside.map((inside) => linesInside(inside, part, parts))]);
  places.forEach((one, index) => places.forEach((other, at) => expect(isLedFrom(one, other)).toBe(index === at)));
  // a category that was put right changes what 'Everything else' leaves out, and it still is the same place
  const rest = parts.at(-1)!;
  expect(rest.label).toBe('Everything else');
  expect(isLedFrom(linesOfPart(rest, parts), linesOfPart(rest, [...parts.slice(1)]))).toBe(true);
  expect(isLedFrom(linesOfDay({ day: '2026-12-09' }), { by: 'day', day: '2026-12-09' })).toBe(true);
  expect(isLedFrom(null, null)).toBe(false);
  expect(isLedFrom({ by: 'in' }, null)).toBe(false);
});
