import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES } from '../../../domain/finance/types';
import { companyFinder, readCompany } from './companies';
import examples from './guess.examples.json';
import { LIST_CATEGORY_BELOW, makeGuesser, type Guesser } from './guesser';
import { CHOOSER_LINE, CHOOSER_NAME, LINE_PLACES, closeness, makeChooser, makeReader } from './network';
import shipped from './shipped.json';
import { key, letterNumbers, lineText, modelText } from './text';
import { readWeights } from './weights';

/** The files as people get them. The answers to compare with are Python's own, written by the lab (`app_fixtures.py`). */
const file = (path: string) => readFileSync(`public${path}`);
const bytes = (path: string) => new Uint8Array(file(path)).buffer;
const rows = examples.rows as Array<Omit<(typeof examples.rows)[number], 'names'> & { names: Array<[string, number]> }>;

/** The long comparisons go in parts, so that none comes near the time limit on a slow machine. Together they are all lines. */
const PARTS = [0, 1, 2, 3];
const partOf = (all: typeof rows, part: number) => all.filter((_, i) => i % PARTS.length === part);

/** Made with the first test that needs it, and then used by all. */
function once<T>(make: () => T): () => T {
  let made: { it: T } | undefined;
  return () => (made ??= { it: make() }).it;
}
const finder = once(() => companyFinder(file(shipped.companies.path).toString('utf8')));
const startReading = once(() => makeReader(readWeights(bytes(shipped.reader.path))));
const choose = once(() => makeChooser(readWeights(bytes(shipped.names.path))));
const guesserWith = (below: number) => makeGuesser({
  reader: bytes(shipped.reader.path), names: bytes(shipped.names.path), companies: bytes(shipped.companies.path)
}, shipped.bar, below);
const withList = once(() => guesserWith(examples.listBelow));
const onlyReader = once(() => guesserWith(0));

describe('the guesser says the same as the lab', () => {
  it('has the files that belong to these answers', () => {
    expect(shipped.from).toBe(examples.reader);
    for (const { path, bytes: size, sha256 } of [shipped.reader, shipped.names, shipped.companies]) {
      expect(file(path).length).toBe(size);
      expect(createHash('sha256').update(file(path)).digest('hex')).toBe(sha256);
    }
    expect(rows.length).toBeGreaterThan(400);
  });

  it('has the 24 categories of the reader in its order, and behind them only Immigration, which it never says', () => {
    expect(examples.categories.length).toBe(24);
    expect([...CATEGORIES]).toEqual([...examples.categories, 'Immigration']);
  });

  it('spells every line and every company the same way', () => {
    for (const row of rows) {
      expect(modelText(row.line, row.in ? 5 : -5)).toBe(row.text);
      expect(key(row.line)).toBe(row.key);
    }
    const companies = file(shipped.companies.path).toString('utf8').trimEnd().split('\n').map(readCompany);
    expect(companies.length).toBe(examples.companies);
    const all = companies.map(({ key: name, category }) => `${name}|${category ?? ''}`).join('\n');
    expect(createHash('sha256').update(all).digest('hex')).toBe(examples.keysSha256);
  });

  it.each(PARTS)('reads the same category from every line, as sure as Python is, part %i', (part) => {
    const read = startReading()();
    let furthest = 0;
    for (const row of partOf(rows, part)) {
      const sure = [...read(letterNumbers(row.text, LINE_PLACES))];
      expect(sure.indexOf(Math.max(...sure)), row.line).toBe(row.probs.indexOf(Math.max(...row.probs)));
      sure.forEach((value, i) => { furthest = Math.max(furthest, Math.abs(value - row.probs[i]! / 1e4)); });
    }
    expect(furthest).toBeLessThan(0.001);
  });

  it('gives a line the same answer whatever it read before', () => {
    const start = startReading();
    const read = start();
    // Short lines first, then ones that end at the last place, where nothing stands beside them.
    const texts = [40, 145, 146, 147, 148, 149, 150].flatMap((length) => [...' SAE0*#.'].map((last) => `- ${last.repeat(length - 2)}`));
    for (const text of [...texts, ...rows.slice(0, 40).map((row) => row.text)]) {
      const letters = letterNumbers(text, LINE_PLACES);
      expect([...read(letters)], text).toEqual([...start()(letters)]);
    }
  });

  it.each(PARTS)('finds the same companies in every line and chooses the same one, part %i', (part) => {
    let furthest = 0;
    for (const row of partOf(rows, part)) {
      const names = finder().standing(row.line).map(({ key: name }) => name).sort();
      expect(names, row.line).toEqual(row.names.map(([name]) => name));
      if (!names.length) {
        expect(row.company).toBe('');
        continue;
      }
      const line = choose()(letterNumbers(lineText(row.text), CHOOSER_LINE), CHOOSER_LINE);
      const close = row.names.map(([name]) => closeness(line, choose()(letterNumbers(name, CHOOSER_NAME), CHOOSER_NAME)));
      close.forEach((value, i) => { furthest = Math.max(furthest, Math.abs(value - row.names[i]![1] / 1e4)); });
      const most = Math.max(...close);
      expect(most >= 0 ? row.names[close.indexOf(most)]![0] : '', row.line).toBe(row.company);
    }
    expect(furthest).toBeLessThan(0.001);
  });

  const listHelps = rows.filter((row) => row.reader !== row.withList);

  function compare(guess: Guesser, some: typeof rows, answer: 'reader' | 'withList') {
    const guesses = guess(some.map(({ line, in: came }) => ({ description: line, amount: came ? 5 : -5 })));
    some.forEach((row, i) => {
      const { company, companyBy, category, categoryBy } = guesses[i]!;
      expect([key(company ?? ''), category ?? ''], row.line).toEqual([row.company, row[answer]]);
      // A model decides each of them, so each carries the stars.
      expect([companyBy, categoryBy], row.line).toEqual([company && 'model', category && 'model']);
    });
  }

  it.each(PARTS)('shows the same company and category as the lab where the list may help, part %i', (part) => {
    compare(withList(), partOf(rows, part), 'withList');
  });

  it('shows the same as the lab when only the reader counts', () => {
    // Everywhere else both settings have the same answer, and the parts above have compared it.
    expect(listHelps.length).toBeGreaterThan(10);
    compare(onlyReader(), [...listHelps, ...rows.filter((_, i) => i % 10 === 0)], 'reader');
  });

  it('lets the list say a category exactly where the lab does, or not at all', () => {
    expect([0, examples.listBelow]).toContain(LIST_CATEGORY_BELOW);
  });
});
