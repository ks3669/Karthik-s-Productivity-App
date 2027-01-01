import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { keyOf, merchantKey } from '../../../domain/finance/find';
import { bankLine } from './bankLines';
import { companyFinder, readCompany } from './companies';
import { makeGuesser, type GuesserFiles } from './guesser';
import examples from './guess.examples.json';
import { immigrationLine } from './offices';
import shipped from './shipped.json';
import { GUESSER_VERSION } from './version';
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

  it('never says one as shipped', () => {
    // As the worker starts it: without a third number, so this is the one that people get.
    const rows = examples.rows.filter(({ reader, withList }) => reader !== withList);
    const asShipped = makeGuesser(files, shipped.bar)(rows.map(({ line: description, in: came }) => ({ description, amount: came ? 5 : -5 })));
    expect(rows.length).toBeGreaterThan(10);
    expect(asShipped.map(({ category = '' }) => category)).toEqual(rows.map(({ reader }) => reader));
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

// Lines of USCIS have words of their own by now (`offices.ts`) and do not come here. They still show best what this rule does.
describe('an office of the state', () => {
  // As people get it: without a third number.
  const asShipped = makeGuesser(files, shipped.bar);
  const says = (description: string, amount = -8500) => asShipped([{ description, amount }])[0]!;
  const office = { category: 'Government & Taxes', categoryBy: 'model', companyBy: 'model' };

  it.each([
    // The reader alone said nothing here, or Transport, Insurance, Travel and Fees & Interest.
    'USCIS', 'USCIS ELIS 8003755283 DC', 'DHS*USCIS', 'PAY.GOV USCIS', 'POS DEBIT USCIS ELIS 800-375-5283 DC', 'USCIS LOCKBOX PHOENIX AZ',
    'USCIS TEXAS SERVICE CTR', 'USCIS PREMIUM PROCESSING', 'USCIS I-90 RENEWAL', 'USCIS I-765 FEE', 'USCIS N-400 FILING FEE'
  ])('is Government & Taxes in %s', (description) => {
    expect(says(description)).toEqual({ company: 'USCIS', ...office });
  });

  it('counts for the other offices of the list too', () => {
    expect(says('PACER 800-676-6856 TX')).toEqual({ company: 'PACER', ...office });
  });

  it.each([
    ['LOS ANGELES SUPERIOR COURT DIRECT DEP', 'Los Angeles Superior Court'], ['NYC PARKING TICKETS PAYROLL', 'NYC Parking Tickets'],
    ['GEORGIA DDS TAX REF', 'Georgia DDS']
  ])('leaves money that comes in to the reader: %s', (description, company) => {
    // The reader is not sure of them, so without the look at the sign they would change.
    expect(says(description, 185_000)).toMatchObject({ company, category: 'Income' });
    expect(says(description)).toMatchObject({ company, category: 'Government & Taxes' });
  });

  it.each([
    ['CITY OF AUSTIN ELECTRIC BILL', 'Bills & Utilities'], ['ACH DEBIT CITY OF CHICAGO SEWER PMT', 'Bills & Utilities'],
    ['CITY OF SEATTLE PARKING', 'Transport'], ['CITY OF CHICAGO ZOO 888-149-1142 MA', 'Entertainment']
  ])('is no city: %s', (description, category) => {
    expect(says(description)).toMatchObject({ category });
  });

  it('does not overrule a reader that is sure', () => {
    const rent = 'ORIG CO NAME:RIVER RIDGE ESTA ORIG ID:8461689411 DESC DATE:260802 CO ENTRY DESCR:RESIDENT SEC:PPD';
    expect(says(rent, -127_500)).toMatchObject({ company: 'ESTA', category: 'Housing' });
  });
});

describe('a dot between two words', () => {
  it.each([['NETFLIX.COM', 'Netflix'], ['APPLE.COM/BILL 866-712-7753 CA', 'Apple'], ['HELP.UBER.COM', 'Uber']])('finds the company in %s', (line, company) => {
    expect(one(line)).toMatchObject({ company });
  });
});

describe('a lost apostrophe', () => {
  it.each([['TRADER JOE S #547 PASADENA CA', "Trader Joe's"], ["TRADER JOE'S #547 PASADENA CA", "Trader Joe's"], ['LOWE S #01234 AUSTIN TX', "Lowe's"], ['H-E-B #614', 'H-E-B']])('finds the company in %s', (line, company) => {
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

describe('money to a person with the initial S', () => {
  it.each([
    ['ZELLE TO WENDY S', 'PERSON S WENDY'], ['ZELLE PAYMENT TO WENDY S JPM99ABC1234', 'PERSON S WENDY'],
    ['ZELLE TO MICHAEL S ON 12/14 REF #RP0ABC123', 'PERSON MICHAEL S'], ['VENMO *WENDY S', 'PERSON S WENDY'], ['VENMO *MICHAEL S', 'PERSON MICHAEL S'],
    ['CASH APP*WENDY S', 'PERSON S WENDY'], ['CASH APP*MICHAEL S', 'PERSON MICHAEL S'], ['ONLINE TRANSFER TO WENDY S', 'PERSON S WENDY']
  ])('is no shop in %s', (description, person) => {
    const { company } = one(description);
    // At most the name of the service that sent it, never a shop. And it is not counted with visits to one.
    expect([undefined, 'Zelle', 'Venmo', 'Cash App']).toContain(company);
    expect(merchantKey(description)).toBe(person);
    expect(['WENDYS', 'MICHAELS']).not.toContain(keyOf({ description, company }));
  });

  it('keeps the key of the person where no company is found', () => {
    const description = 'ZELLE TO MICHAEL S ON 12/14 REF #RP0ABC123';
    expect(keyOf({ description, ...one(description) })).toBe('PERSON MICHAEL S');
  });

  it('proposes none of all the companies whose name would come out of it', () => {
    const list = new TextDecoder().decode(files.companies);
    const { standing } = companyFinder(list);
    const proposes = (line: string, name: string) => standing(line).some(({ key }) => key === name);
    const lost = list.trimEnd().split('\n').map((row) => readCompany(row).key).filter((name) => /^[A-Z]{2,}S$/.test(name));
    expect(lost.length).toBeGreaterThan(500);
    for (const name of lost) {
      const person = `${name.slice(0, -1)} S`;
      for (const line of [`ZELLE TO ${person}`, `VENMO *${person}`, `CASH APP*${person}`]) if (proposes(line, name)) throw new Error(`${line} is ${name}`);
      // A shop still has it.
      if (!proposes(`POS DEBIT ${person} 1234`, name)) throw new Error(`${person} is not ${name}`);
    }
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

describe('the version', () => {
  it('goes up when any answer is another one, or people keep the old answers', () => {
    const more = ['USCIS I-765 FEE', 'U.S. DEPT OF HOMELAND SECURITY', 'SEVIS I901 FEE', 'CBP ESTA', 'UKVI LONDON GB', 'VFS GLOBAL', 'PACER 800-676-6856 TX', 'CITY OF AUSTIN ELECTRIC BILL', 'LATE FEE', 'PAYMENT THANK YOU'];
    const lines = [...examples.rows.map(({ line: description, in: came }) => ({ description, amount: came ? 5 : -5 })), ...more.map((description) => ({ description, amount: -5 }))];
    const model = makeGuesser(files, shipped.bar)(lines);
    const answers = lines.map(({ description, amount }, at) => bankLine(description, amount) ?? immigrationLine(description, amount) ?? model[at]!)
      .map(({ company = '', category = '' }) => `${company}|${category}`).join('\n');
    // Other answers? Raise `GUESSER_VERSION`, and then write both here.
    expect([GUESSER_VERSION, createHash('sha256').update(answers).digest('hex').slice(0, 16)]).toEqual([1, '342b02afad7807a0']);
  });
});
