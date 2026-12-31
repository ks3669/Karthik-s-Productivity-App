import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { companyFinder } from './companies';
import { makeGuesser, type GuesserFiles } from './guesser';
import examples from './guess.examples.json';
import shipped from './shipped.json';
import { readWeights } from './weights';

const reads = vi.hoisted(() => ({ count: 0 }));
vi.mock('./network', async (load) => {
  const real = await load<typeof import('./network')>();
  return {
    ...real,
    makeReader: (...weights: Parameters<typeof real.makeReader>) => {
      const start = real.makeReader(...weights);
      return () => {
        const read = start();
        return (letters: Uint8Array) => { reads.count += 1; return read(letters); };
      };
    }
  };
});

const bytes = (path: string) => new Uint8Array(readFileSync(`public${path}`)).buffer;
const files: GuesserFiles = {
  reader: bytes(shipped.reader.path), names: bytes(shipped.names.path), companies: bytes(shipped.companies.path)
};
const guess = makeGuesser(files, shipped.bar, 0.6);
const one = (description: string, amount = -900) => guess([{ description, amount }])[0]!;

describe('one line', () => {
  it('gets the company as people write it, and what kind of spending it is', () => {
    expect(one('NETFLIX LOS GATOS CA', -1599)).toEqual({
      company: 'Netflix', companyBy: 'model', category: 'Subscriptions', categoryBy: 'model'
    });
  });

  it('says that a model chose the company, also where only one name stands', () => {
    // The chooser could have refused it.
    expect(one('STARBUCKS STORE 01234')).toMatchObject({ company: 'Starbucks', companyBy: 'model' });
    expect(one('APPLE CASH STARBUCKS STORE 01234 SEATTLE WA')).toMatchObject({ companyBy: 'model' });
  });

  it('stays without a company when none of the list stands there', () => {
    expect(one('SQ *QQXZ VVKJ 0001')).not.toHaveProperty('company');
  });

  it('never says Unclear: it leaves the place empty', () => {
    const answers = guess(['SQ *SAM SAMPLE', 'POS PURCHASE 000123', 'XK HOLDINGS LLC', ''].map((description) => ({ description, amount: -900 })));
    for (const answer of answers) expect(Object.values(answer)).not.toContain('Unclear');
  });

  it('leaves the category empty below the bar', () => {
    const strict = makeGuesser(files, 1.01, 0);
    expect(strict([{ description: 'NETFLIX LOS GATOS CA', amount: -1599 }])[0]).toEqual({ company: 'Netflix', companyBy: 'model' });
  });
});

describe('a company with its own category', () => {
  const line = (description: string) => ({ description, amount: -900 });
  const always = makeGuesser(files, shipped.bar, 1.01);

  it('says it only where the reader is not sure enough', () => {
    // The reader is sure of both, so the list is not asked, although it takes DELTA for something else.
    expect(guess([line('NETFLIX LOS GATOS CA')])[0]).toMatchObject({ category: 'Subscriptions', categoryBy: 'model' });
    expect(guess([line('DELTA FAMILY DENTISTRY')])[0]).toMatchObject({ category: 'Health', categoryBy: 'model' });
    expect(always([line('DELTA FAMILY DENTISTRY')])[0]).toMatchObject({ company: 'Delta', category: 'Transport' });
  });

  it('carries the stars, because a model chose the company', () => {
    const [guessed] = always([line('APPLE CASH STARBUCKS STORE 01234 SEATTLE WA')]);
    expect(guessed).toMatchObject({ companyBy: 'model', categoryBy: 'model' });
  });

  it('can be switched off with one number', () => {
    // Only the lines where it matters. `sameAsLab.test.ts` reads all of them in both settings.
    const rows = examples.rows.filter(({ reader, withList }) => reader !== withList);
    const lines = rows.map(({ line: description, in: came }) => ({ description, amount: came ? 5 : -5 }));
    expect(lines.length).toBeGreaterThan(10);
    const off = makeGuesser(files, shipped.bar, 0);
    expect(off(lines).map(({ category = '' }) => category)).toEqual(rows.map(({ reader }) => reader));
    expect(guess(lines).map(({ category = '' }) => category)).toEqual(rows.map(({ withList }) => withList));
  });
});

describe('a dot between two words', () => {
  it.each([['NETFLIX.COM', 'Netflix'], ['APPLE.COM/BILL 866-712-7753 CA', 'Apple'], ['HELP.UBER.COM', 'Uber']])('finds the company in %s', (line, company) => {
    expect(one(line)).toMatchObject({ company });
  });
});

describe('a lost apostrophe', () => {
  it.each([['TRADER JOE S #547 PASADENA CA', "Trader Joe's"], ["TRADER JOE'S #547 PASADENA CA", "Trader Joe's"], ['H-E-B #614', 'H-E-B']])('finds the company in %s', (line, company) => {
    expect(one(line)).toMatchObject({ company });
  });

  it('is looked for only behind a word, and the line is still read as it stands', () => {
    const { standing } = companyFinder("-Joe's\n-Joe\n-S Mart\n-H-E-B\n");
    const names = (line: string) => standing(line).map(({ name }) => name).sort();
    expect(names('JOE S 12')).toEqual(['Joe', "Joe's"]);
    expect(names('JOE SMART')).toEqual(['Joe']);
    expect(names('J S MART')).toEqual(['S Mart']);
    expect(names('JOE S MART')).toEqual(['Joe', "Joe's", 'S Mart']);
    expect(names('H-E-B S 4')).toEqual(['H-E-B']);
  });
});

describe('a prepared line without an end', () => {
  it('is read only as far as a real line can go', () => {
    const start = 'STARBUCKS STORE 01234 '.padEnd(300, 'QX ');
    const names = readFileSync(`public${shipped.companies.path}`, 'utf8').replace(/\n./g, ' ').slice(0, 200_000);
    expect(one(start + names)).toEqual(one(start));
    expect(one(start)).toMatchObject({ company: 'Starbucks' });
    expect(one(`${start}NETFLIX`)).toEqual(one(start));
  });
});

describe('many lines', () => {
  it('keeps their order and tells after each how far it is', () => {
    const lines = ['NETFLIX', 'STARBUCKS STORE 01234', 'NETFLIX'].map((description) => ({ description, amount: -900 }));
    const told: number[] = [];
    const guesses = guess(lines, (done) => told.push(done));
    expect(guesses.map(({ company }) => company)).toEqual(['Netflix', 'Starbucks', 'Netflix']);
    expect(told).toEqual([1, 2, 3]);
  });

  it('gives the same answer alone and among others', () => {
    const lines = ['WHOLE FOODS MARKET 0123 OAKLAND CA', 'SHELL OIL 5544', 'ZELLE PAYMENT TO SAM SAMPLE'];
    expect(guess(lines.map((description) => ({ description, amount: -900 })))).toEqual(lines.map((line) => one(line)));
  });

  it('reads 5,000 lines of the same shop only once', () => {
    const lines = Array.from({ length: 5000 }, (_, i) => ({ description: `STARBUCKS STORE ${10000 + i} SEATTLE WA`, amount: -900 }));
    reads.count = 0;
    expect(new Set(guess(lines).map(({ company }) => company))).toEqual(new Set(['Starbucks']));
    expect(reads.count).toBe(1);
  });
});

describe('a file that is no model', () => {
  it('is refused', () => {
    expect(() => readWeights(new TextEncoder().encode('<!doctype html><title>Not here</title>').buffer)).toThrow('no file of a model');
    expect(() => readWeights(files.reader.slice(0, 100_000))).toThrow('too short');
  });
});
