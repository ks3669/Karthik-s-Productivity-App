import { describe, expect, it } from 'vitest';
import { offerFor, type LineKind } from './lineOffer';
import examples from './lineOffer.examples.json';
import { readReminder } from './readReminder';
import { readSlips } from './slips';

/** A Wednesday, 9:00 AM. */
const NOW = new Date(2026, 11, 23, 9);
const lines = examples.lines as Array<{ words: string; kind: LineKind; label: 'offer' | 'silent' | 'either' }>;
const labelled = (label: string) => lines.filter((line) => line.label === label);
const offer = (words: string, kind: LineKind = 'plain', now = NOW) => offerFor(words, kind, now);

/** What the offer says: the title, the day, the time and the rhythm. */
const said = (words: string, kind?: LineKind) => {
  const read = offer(words, kind)?.read;
  return read ? [read.title, read.date, read.time, read.repeat].filter(Boolean).join(' | ') : null;
};
/** What has to be asked first: which part, why, and what stands there to press. */
const asked = (words: string, kind?: LineKind) => {
  const slip = offer(words, kind)?.asks?.slips[0];
  return slip ? [slip.kind, slip.why, ...slip.guesses].join(' | ') : null;
};

describe('which lines of a note are offered as a reminder', () => {
  it('is wrong on none of the made-up lines that must stay silent', () => {
    const silent = labelled('silent');
    expect(silent.length).toBe(422);
    expect(silent.filter(({ words, kind }) => offer(words, kind)).map(({ words }) => words)).toEqual([]);
  });

  it('finds at least as many of the good ones as when it was built', () => {
    const good = labelled('offer');
    expect(good.length).toBe(288);
    // It was 206 when this was built.
    expect(good.filter(({ words, kind }) => offer(words, kind)).length).toBeGreaterThanOrEqual(206);
  });

  it.each([
    ['Call the dentist tomorrow 3pm', 'plain', 'Call the dentist | 2026-12-24 | 15:00'],
    ['Dentist Friday 3pm', 'plain', 'Dentist | 2026-12-25 | 15:00'],
    ['Send Pia the draft by Friday', 'plain', 'Send Pia the draft | 2026-12-25'],
    ['Team sync every Monday 9am', 'bullet', 'Team sync | 2026-12-28 | 09:00 | weekly'],
    ['Rent due Jan 1', 'plain', 'Rent | 2027-01-01'],
    ['Buy soil Saturday', 'box', 'Buy soil | 2026-12-26'],
    ['Budget numbers by Jan 8', 'plain', 'Budget numbers | 2027-01-08'],
    ["Mom's birthday Jan 12", 'plain', "Mom's birthday | 2027-01-12"],
    ['Pick up the cake Saturday morning', 'plain', 'Pick up the cake | 2026-12-26 | 09:00'],
    ['remind me to call mom at 5pm', 'plain', 'Call mom | 2026-12-23 | 17:00']
  ] as const)('offers "%s" with one press', (words, kind, what) => {
    expect([said(words, kind), asked(words, kind)]).toEqual([what, null]);
  });

  it.each([
    ['remind me to call mom', 'plain', 'date | This line names no day | 2026-12-23 | 2026-12-24'],
    ["don't forget the passport photos", 'plain', 'date | This line names no day | 2026-12-23 | 2026-12-24'],
    ['Pay rent on the 1st', 'plain', 'date | The line says “on the 1st” | 2027-01-01'],
    ['call Sam at 5', 'plain', 'time | The line says “at 5” | 17:00 | 05:00'],
    ['Call Sam tomorrow at 5', 'plain', 'time | The line says “at 5” | 17:00 | 05:00'],
    ['renew BLS cert before Jan 31', 'box', 'date | The line says “before Jan 31” | 2027-01-30 | 2027-01-31'],
    ['Dentist Jan 38 at 3pm', 'box', 'date | January has no 38'],
    ['remind me to book the flight Feb 30', 'plain', 'date | February has no 30']
  ] as const)('asks about "%s" first', (words, kind, what) => {
    expect(asked(words, kind)).toBe(what);
  });

  it.each([
    'Had the dentist on Friday, went fine',
    'Dentist was fine yesterday',
    'The store opens at 9am',
    "Friday: Ben didn't show",
    'Meeting moved to Friday, Ana will send the invite',
    'We meet every Monday at the library',
    'Test results came back at 4:30 — all negative, thank god',
    'call time for the shoot was 6am, wrapped at 9pm, never again',
    'Bake 20 minutes at 180',
    'Is the meeting on Friday?',
    'Call the dentist',
    'Friday report was great',
    'I think we should talk to Sam on Monday. He said the numbers were off.',
    'Call mom tomorrow and',
    'sew the cape for the Halloween parade by Oct 28',
    'The French Revolution began on July 14, 1789',
    'We met on Monday and talked about the budget',
    'Today I learned about closures',
    'Friday was fun'
  ])('says nothing to "%s"', (words) => {
    expect(offer(words)).toBeNull();
  });

  it('never offers a heading, a quote or a ticked box, and no paragraph', () => {
    expect(offer('Call the dentist tomorrow 3pm', 'other')).toBeNull();
    expect(offer(`Call the dentist tomorrow 3pm ${'and more '.repeat(600)}`)).toBeNull();
  });

  it('takes the title of a note for something to do only when it says a time or tells to do it', () => {
    expect(said('Dentist Friday 3pm', 'title')).toBe('Dentist | 2026-12-25 | 15:00');
    expect(said('Pay the rent Friday', 'title')).toBe('Pay the rent | 2026-12-25');
    expect(['Lecture Monday', 'Team meeting Dec 28', 'Trip to Austin Mar 3'].map((words) => said(words, 'title'))).toEqual([null, null, null]);
    expect(said('Team meeting Dec 28')).toBe('Team meeting | 2026-12-28');
  });

  it('gives the title that the reader of Home and Reminders gives', () => {
    for (const { words, kind } of lines) {
      const found = offer(words, kind);
      if (found) expect(found.read.title).toBe(readSlips(words, NOW)?.read.title ?? readReminder(words, NOW).title);
    }
  });

  it('is over when its time is over', () => {
    expect(offer('Call the dentist today 8am')).toBeNull();
    expect(offer('Call the dentist today 8am', 'plain', new Date(2026, 11, 23, 7))?.read).toMatchObject({ date: '2026-12-23', time: '08:00' });
  });
});
