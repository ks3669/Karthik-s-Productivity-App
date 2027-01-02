import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MOST_EXAMINED, lookFor } from './look.mjs';

// What is counted here is what the rules for sentences are given, and no time: a clock tells about the computer as well.
const given = vi.hoisted(() => ({ pages: [] }));
vi.mock('./offers.mjs', async (real) => {
  const all = await real();
  return { ...all, offersFrom: (pages, ...more) => { given.pages = pages; return all.offersFrom(pages, ...more); } };
});

/** A site whose front page leads to ten pages about prices. `bodyOf` makes the words of each page. */
async function look(bodyOf) {
  const asked = [];
  const links = Array.from({ length: 10 }, (_, at) => `<a href="/student-discount-${at}">Student discount ${at}</a>`).join('');
  const get = async (url) => {
    asked.push(url);
    if (url.endsWith('robots.txt')) return { status: 200, url, type: 'text/plain', text: '' };
    const at = url.includes('student-discount-') ? Number(url.split('-').at(-1)) + 1 : 0;
    return { status: 200, url, type: 'text/html', text: `<title>Lumora ${at}</title>${at ? '' : links}${bodyOf(at)}` };
  };
  const looked = await lookFor({ site: 'lumora.example' }, { get, today: '2027-01-01' });
  const blocks = given.pages.flatMap(({ seen }) => seen.blocks);
  return { looked, pages: given.pages.length, pieces: blocks.length, letters: blocks.reduce((sum, text) => sum + text.length, 0), asked: asked.filter((url) => !url.endsWith('robots.txt')).length };
}
const paragraphs = (count, words) => Array.from({ length: count }, (_, at) => `<p>${at} ${words}</p>`).join('');
const WORDS = 'Lumora makes maps and routes for people who walk, and you can join us for $5 a month.';

describe('how much text one look examines', () => {
  beforeEach(() => { given.pages = []; });

  it('ends at a fixed number of letters, however long the pages are', async () => {
    const { letters, pages, asked } = await look(() => paragraphs(12_000, WORDS));
    expect(letters).toBeGreaterThan(MOST_EXAMINED.text * 0.9);
    // Only the last piece can go over the end, and no piece here has 120 letters.
    expect(letters).toBeLessThan(MOST_EXAMINED.text + 120);
    expect(pages).toBe(2);
    // The front page and the four that were asked for together. Nothing is asked for after the end.
    expect(asked).toBe(5);
  });

  it('ends at a fixed number of pieces, however short they are', async () => {
    const { letters, pieces } = await look((at) => `<p>${WORDS}</p>${paragraphs(12_000, at)}`);
    expect(pieces).toBeGreaterThan(MOST_EXAMINED.blocks * 0.9);
    expect(pieces).toBeLessThanOrEqual(MOST_EXAMINED.blocks);
    expect(letters).toBeLessThan(MOST_EXAMINED.text);
  });

  it('is never reached by eight pages as full as those of the fullest real site', async () => {
    const { letters, pages } = await look((at) => `${paragraphs(200, WORDS)}<p>The end of page ${at}.</p>`);
    expect(pages).toBe(8);
    expect(letters).toBeGreaterThan(130_000);
    for (const [, { seen }] of given.pages.entries()) expect(seen.blocks.at(-1)).toMatch(/^The end of page \d+\.$/);
  });

  it('finds what stands before the end, and shows nothing of a sentence that the end cuts', async () => {
    const offer = '<p>Students get 20% off every plan.</p>';
    expect((await look((at) => `${at ? offer : ''}${paragraphs(12_000, WORDS)}`)).looked.offers).toMatchObject([{ groups: ['students'] }]);
    expect((await look((at) => `${paragraphs(12_000, WORDS)}${at ? offer : ''}`)).looked.state).toBe('nothing');
  });
});
