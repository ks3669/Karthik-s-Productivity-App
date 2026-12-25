import { expect, it } from 'vitest';
import { missingInPdf, notInPdf, wordsIn } from './pdfLetters';
import type { ExportBundle } from './types';

it.each([
  ['வணக்கம் தோட்டம்', ['வ', 'ண']],
  ['दूध और रोटी', ['दू', 'ध']],
  ['Milk 🥛 ₹200 → Łódź', ['🥛', '₹']],
  ['Łódź', ['Ł', 'ź']],
  // The PDF has no euro sign either, so "10 €" would be "10" in it.
  ['Milk for 10 €', ['€']],
  ['Wait… and see', ['…']],
  // One picture made of several, and a letter with its mark as a sign of its own.
  ['Ask the 👩‍🍳 at 1️⃣', ['👩‍🍳', '1️⃣']],
  ['Cafe\u0301', ['e\u0301']]
])('names the first signs of "%s" that a PDF leaves out', (words, missing) => {
  expect(missingInPdf([words])).toEqual(missing);
});

it.each([
  'Crème brûlée für Müller, Straße 5, señor, 3 £, ½ °',
  // Written with what comes closest.
  '“So” or ‘so’ – or — so • a · b',
  // Nobody misses a space, whatever kind it is.
  '3:00\u202FPM\twith a tab, no\u200Bspace and a last line\n',
  ''
])('says nothing about "%s", because all of it is in the PDF', (words) => {
  expect(missingInPdf([words])).toEqual([]);
});

it('looks at everything that people wrote, and names each sign once', () => {
  const bundle: ExportBundle = {
    documentTitle: 'All',
    exportedAtIso: '',
    // Made by the browser in its own language. No work is lost with it.
    exportedAtLabel: '24 दिस॰ 2026',
    scope: 'all',
    reminders: [{ title: 'a', tag: 'General', completed: false, scheduleSummary: '', subReminders: [{ title: 'b', completed: false }] }],
    notes: [{ id: 'n', title: 'c', updatedAt: 1, lines: [{ kind: 'p', indent: 0, prefix: '', text: 'd' }] }]
  };
  expect([...wordsIn(bundle)]).toEqual(['a', 'b', 'c', 'd']);
  expect([...wordsIn({ ...bundle, reminders: undefined, notes: undefined })]).toEqual([]);
  expect(missingInPdf(['one €', 'two €', 'three ₹', 'four →'])).toEqual(['€', '₹']);
  expect(notInPdf(['€'])).toBe('Downloaded, but a PDF has no signs like “€”. Word and Markdown have it all.');
  expect(notInPdf(['த', '🥛'])).toBe('Downloaded, but a PDF has no signs like “த” or “🥛”. Word and Markdown have it all.');
});
