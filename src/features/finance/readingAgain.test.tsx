// @vitest-environment jsdom
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyGuesses, teach } from '../../domain/finance/find';
import { readBackup } from '../../domain/finance/read/backup';
import { EMPTY_FINANCE, type FinanceData, type Guess, type ImportRecord, type SaidBy, type Transaction } from '../../domain/finance/types';
import { makeGuesser, type LineToGuess } from './guess/guesser';
import { immigrationLine } from './guess/offices';
import shipped from './guess/shipped.json';
import { GUESSER_VERSION } from './guess/version';

/** What is saved on the device that is used right now. */
let device = new Map<string, unknown>();
let isFull = false;
vi.mock('../../core/storage/onlyHere', () => ({ canSaveHere: () => true, readGuestCopy: async () => undefined, takeGuestCopy: async () => {} }));
vi.mock('../../core/storage/localStore', async (original) => ({
  ...(await original<object>()),
  localStore: {
    get: async (key: string, fallback: unknown) => structuredClone(device.get(key) ?? fallback),
    set: async (key: string, value: unknown) => {
      if (isFull) throw new Error('full');
      device.set(key, structuredClone(value));
    },
    remove: async (key: string) => { device.delete(key); }
  }
}));

type Answer = (lines: readonly LineToGuess[]) => Guess[] | Promise<Guess[]>;
let guesser: { is: string; offline?: boolean } = { is: 'ready' };
let answer: Answer = (lines) => lines.map(() => ({}));
/** The words of the lines the guesser was asked about, one list for each time. */
let asked: string[][] = [];
vi.mock('./guess', () => ({
  guesserState: () => guesser,
  onGuesserState: () => () => {},
  forgetGuesser: () => {},
  guessLines: async (lines: readonly LineToGuess[]) => {
    asked.push(lines.map(({ description }) => description));
    return answer(lines);
  }
}));

type Change = (data: FinanceData) => FinanceData;
/** The app as it was loaded last. */
let app: { change: (change: Change) => Promise<boolean>; signIn: (who: string | null) => void };
const KEY = 'karthik_playground_finance_v1';

/** What the page would show about it at every moment. */
let shown: string[] = [];
let root: Root;
const settle = () => act(async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => { setTimeout(resolve); }); });
/** Loads the app anew and opens Finance, so that nothing is left in memory. */
async function open() {
  await act(async () => root.render(null));
  vi.resetModules();
  const { useReading } = await import('./reading');
  const { changeFinance, useFinance } = await import('./store');
  const { setActiveUserScopeId } = await import('../../core/storage/scope');
  app = { change: changeFinance, signIn: setActiveUserScopeId };
  function Page() {
    const { data, loaded } = useFinance();
    const { many, notRead } = useReading(data, loaded);
    shown.push(`${many} ${notRead}`);
    return null;
  }
  await act(async () => root.render(<Page />));
  await settle();
}
const change = (how: Change) => act(async () => { await app.change(how); });
const now = () => device.get(KEY) as FinanceData;
const rowNow = (id: string) => now().rows.find((one) => one.id === id)!;

const row = (id: string, more: Partial<Transaction> = {}): Transaction =>
  ({ id, accountId: 'a', importId: 'old', date: '2026-12-04', description: `SHOP ${id.toUpperCase()}`, amount: -4100, ...more });
const taken = (id: string, more: Partial<ImportRecord> = {}): ImportRecord =>
  ({ id, accountId: 'a', fileName: `${id}.csv`, at: 1, lines: 1, from: '2026-12-01', to: '2026-12-31', read: true, ...more });
const finance = (rows: Transaction[], more: Partial<FinanceData> = {}): FinanceData =>
  ({ ...EMPTY_FINANCE, accounts: [{ id: 'a', name: 'Checking', kind: 'checking' }], imports: [taken('old')], rows, ...more });
const NEW: Guess = { company: 'New Name', companyBy: 'model', category: 'Government & Taxes', categoryBy: 'model' };
const allNew: Answer = (lines) => lines.map(() => NEW);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  device = new Map();
  isFull = false;
  guesser = { is: 'ready' };
  answer = allNew;
  asked = [];
  shown = [];
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('an import that an older guesser has read', () => {
  it('is read once more by itself, and the page says nothing about it', async () => {
    device.set(KEY, finance([row('x', { company: 'Old', companyBy: 'model', category: 'Health', categoryBy: 'model' }), row('empty')]));
    await open();
    expect(rowNow('x')).toEqual(row('x', NEW));
    expect(rowNow('empty')).toEqual(row('empty', NEW));
    expect(now().imports).toEqual([taken('old', { readBy: GUESSER_VERSION })]);
    expect(new Set(shown)).toEqual(new Set(['0 null']));
  });

  it('gets the right office from the guesser as people have it', async () => {
    const bytes = (path: string) => new Uint8Array(readFileSync(`public${path}`)).buffer;
    const models = makeGuesser({ reader: bytes(shipped.reader.path), names: bytes(shipped.names.path), companies: bytes(shipped.companies.path) }, shipped.bar);
    answer = (lines) => models(lines).map((guess, at) => immigrationLine(lines[at]!.description, lines[at]!.amount) ?? guess);
    const wrong = { company: 'USCIS', companyBy: 'model', category: 'Insurance', categoryBy: 'model' } as const;
    device.set(KEY, finance([row('x', { description: 'USCIS PREMIUM PROCESSING', ...wrong }), row('mine', { description: 'USCIS PREMIUM PROCESSING', ...wrong, category: 'Education', categoryBy: 'you' })]));
    await open();
    expect(rowNow('x')).toMatchObject({ company: 'USCIS', category: 'Immigration', categoryBy: 'rule' });
    expect(rowNow('mine')).toMatchObject({ company: 'USCIS', category: 'Education', categoryBy: 'you' });
  });

  it('is not read again after that, however often Finance is opened', async () => {
    device.set(KEY, finance([row('x')]));
    await open();
    await open();
    await open();
    expect(asked).toEqual([['SHOP X']]);
  });

  it('is read on each device for itself', async () => {
    const [phone, laptop] = [new Map<string, unknown>([[KEY, finance([row('x')])]]), new Map<string, unknown>([[KEY, finance([row('x')])]])];
    for (device of [phone, laptop, phone, laptop]) await open();
    expect(asked).toHaveLength(2);
    expect(phone).toEqual(laptop);
    expect((phone.get(KEY) as FinanceData).rows).toEqual([row('x', NEW)]);
  });

  it('is left alone when it was this guesser, or a newer one that another tab has', async () => {
    for (const readBy of [GUESSER_VERSION, GUESSER_VERSION + 1]) {
      const before = finance([row('x')], { imports: [taken('old', { readBy })] });
      device.set(KEY, before);
      await open();
      expect(now()).toEqual(before);
    }
    expect(asked).toEqual([]);
  });

  it('goes on with the rest when the app was closed in the middle', async () => {
    device.set(KEY, finance([row('x'), row('y', { importId: 'second' })], { imports: [taken('old'), taken('second')] }));
    answer = (lines) => (asked.length === 1 ? allNew(lines) : new Promise(() => {}));
    await open();
    expect(now().imports.map(({ readBy }) => readBy)).toEqual([GUESSER_VERSION, undefined]);
    expect(rowNow('y')).toEqual(row('y', { importId: 'second' }));
    answer = allNew;
    asked = [];
    await open();
    expect(asked).toEqual([['SHOP Y']]);
    expect(now().imports.map(({ readBy }) => readBy)).toEqual([GUESSER_VERSION, GUESSER_VERSION]);
  });
});

describe('what the person chose', () => {
  const WHO: Array<SaidBy | undefined> = ['you', 'rule', 'model', 'list', undefined];
  const mixed = WHO.flatMap((companyBy) => WHO.map((categoryBy) => row(`${companyBy}-${categoryBy}`, {
    ...(companyBy && { company: 'Before', companyBy }), ...(categoryBy && { category: 'Pets' as const, categoryBy })
  })));

  it('stays, and so does what a rule says: only a guess gives way to another one', async () => {
    device.set(KEY, finance(mixed));
    await open();
    for (const before of mixed) {
      const after = rowNow(before.id);
      const isKept = (by: SaidBy | undefined) => by === 'you' || by === 'rule';
      expect([after.company, after.companyBy], before.id).toEqual(isKept(before.companyBy) ? ['Before', before.companyBy] : [NEW.company, 'model']);
      expect([after.category, after.categoryBy], before.id).toEqual(isKept(before.categoryBy) ? ['Pets', before.categoryBy] : [NEW.category, 'model']);
    }
  });

  it('stays when they said that it is none of the companies, and a note and what is fine stay as well', async () => {
    const mine = row('x', { companyBy: 'you', note: 'for the flat', noteId: 'n', fine: ['duplicate'] });
    device.set(KEY, finance([mine]));
    await open();
    expect(rowNow('x')).toEqual({ ...mine, category: NEW.category, categoryBy: 'model' });
  });

  it('stays when they taught it, for the line and for all others of that merchant', async () => {
    const before = applyGuesses(finance(['1', '2', '3'].map((id) => row(id, { description: 'STARLITE LANES AUSTIN TX' }))), new Map([['1', NEW], ['2', NEW], ['3', NEW]]));
    const taught = teach(before, '1', { category: 'Entertainment', company: 'Bowling' }, 1);
    device.set(KEY, taught);
    answer = (lines) => lines.map(() => ({ ...NEW, company: 'Another' }));
    await open();
    expect(now()).toEqual({ ...taught, imports: [taken('old', { readBy: GUESSER_VERSION })] });
    expect(now().rows.map(({ categoryBy }) => categoryBy)).toEqual(['you', 'rule', 'rule']);
  });

  it('stays when its rule is no longer found, because a new version writes the key in another way', async () => {
    const before = row('x', { company: 'Bowling', companyBy: 'rule', category: 'Entertainment', categoryBy: 'rule' });
    device.set(KEY, finance([before], { rules: [{ key: 'A KEY FROM BEFORE', company: 'Bowling', category: 'Entertainment', at: 1 }] }));
    await open();
    expect(rowNow('x')).toEqual(before);
  });

  it('stays when they choose it while the line is being read', async () => {
    let finish = () => {};
    answer = (lines) => new Promise((resolve) => { finish = () => resolve(lines.map(() => NEW)); });
    device.set(KEY, finance([row('x', { category: 'Health', categoryBy: 'model' }), row('y')]));
    await open();
    await change((data) => teach(data, 'x', { category: 'Pets' }, 1));
    await act(async () => finish());
    await settle();
    expect(rowNow('x')).toMatchObject({ category: 'Pets', categoryBy: 'you', company: NEW.company });
    expect(rowNow('y')).toEqual(row('y', NEW));
    expect(now().imports[0]!.readBy).toBe(GUESSER_VERSION);
  });

  it('about a charge that comes back moves along when its company gets another name', async () => {
    const old = { company: 'Old Gym', companyBy: 'model', category: 'Health', categoryBy: 'model' } as const;
    device.set(KEY, finance([row('x', old)], { series: [{ key: 'OLDGYM', quiet: true }] }));
    await open();
    expect(now().series).toEqual([{ key: 'NEWNAME', quiet: true }]);
  });

  it('is never lost with an answer: where the new guesser says nothing, the old guess stays', async () => {
    const before = row('x', { company: 'Old', companyBy: 'model', category: 'Health', categoryBy: 'model' });
    answer = (lines) => lines.map(() => ({}));
    device.set(KEY, finance([before]));
    await open();
    expect(rowNow('x')).toEqual(before);
    expect(now().imports[0]!.readBy).toBe(GUESSER_VERSION);
  });
});

describe('a second reading that fails', () => {
  const before = finance(
    [row('x', { company: 'Old', companyBy: 'model', category: 'Health', categoryBy: 'model' }), row('y', { importId: 'second' })],
    { imports: [taken('old'), taken('second')] }
  );

  it.each([
    ['without internet for the models', () => { guesser = { is: 'failed', offline: true }; }],
    ['when something breaks', () => { answer = () => { throw new Error('broken'); }; }],
    ['when the device is full', () => { isFull = true; }]
  ])('changes and says nothing %s, and is tried again the next time', async (_, breaks) => {
    breaks();
    device.set(KEY, before);
    await open();
    expect(now()).toEqual(before);
    expect(new Set(shown)).toEqual(new Set(['0 null']));
    // The second import would fail for the same reason, so it is not even tried.
    expect(asked).toEqual([['SHOP X']]);

    guesser = { is: 'ready' };
    answer = allNew;
    isFull = false;
    await open();
    expect(now().rows.map(({ category }) => category)).toEqual([NEW.category, NEW.category]);
    expect(now().imports.map(({ readBy }) => readBy)).toEqual([GUESSER_VERSION, GUESSER_VERSION]);
  });

  it('gives nothing to somebody else who signed in meanwhile', async () => {
    let finish = () => {};
    answer = (lines) => new Promise((resolve) => { finish = () => resolve(lines.map(() => NEW)); });
    device.set(KEY, before);
    await open();
    // Somebody else, whose own lines have the same names here.
    await act(async () => app.signIn('sam'));
    answer = () => new Promise(() => {});
    await act(async () => finish());
    await settle();
    expect(now()).toEqual(before);
  });
});

describe('a new import', () => {
  it('gets the number at once, so it is read only once', async () => {
    device.set(KEY, finance([row('x')], { imports: [taken('old', { read: undefined })] }));
    await open();
    await open();
    expect(asked).toHaveLength(1);
    expect(now().imports).toEqual([taken('old', { readBy: GUESSER_VERSION })]);
  });

  it('gets no number when the models did not come', async () => {
    guesser = { is: 'failed', offline: true };
    device.set(KEY, finance([row('x')], { imports: [taken('old', { read: undefined })] }));
    await open();
    expect(now().imports).toEqual([taken('old', { read: false })]);
    expect(shown.at(-1)).toBe('0 offline');
  });

  it('comes before the old ones, and is announced while it waits for one', async () => {
    const ends: Array<() => void> = [];
    answer = (lines) => new Promise((resolve) => { ends.push(() => resolve(lines.map(() => NEW))); });
    device.set(KEY, finance([row('x'), row('y', { importId: 'second' })], { imports: [taken('old'), taken('second')] }));
    await open();
    await change((data) => ({ ...data, imports: [...data.imports, taken('new', { read: undefined })], rows: [...data.rows, row('z', { importId: 'new' })] }));
    expect(shown.at(-1)).toBe('1 null');
    for (const at of [0, 1, 2]) {
      await act(async () => ends[at]!());
      await settle();
    }
    expect(asked).toEqual([['SHOP X'], ['SHOP Z'], ['SHOP Y']]);
    expect(shown.at(-1)).toBe('0 null');
  });
});

describe('a backup', () => {
  it('loads with the number and without it, and its imports are read once more', async () => {
    for (const imports of [[taken('old')], [taken('old', { readBy: GUESSER_VERSION })]]) {
      const back = readBackup(JSON.stringify(finance([row('x')], { imports })));
      expect(back).toEqual(finance([row('x')]));
      device.set(KEY, back);
      await open();
      expect(rowNow('x')).toEqual(row('x', NEW));
    }
    expect(asked).toHaveLength(2);
  });
});
