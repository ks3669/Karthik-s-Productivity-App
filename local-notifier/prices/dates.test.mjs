import { describe, expect, it } from 'vitest';
import { timeOf } from './dates.mjs';
import { saidOn, shows } from './madeUp/lumora.mjs';

/**
 * Whether an offer runs on the first of January 2027. Where a day, a month, a season or a holiday stands in it or beside
 * it, and nobody can tell from it that the offer runs today, nothing is shown.
 */
const OFFER = 'Students get 50% off every plan.';
const on = (body, more) => saidOn(body, more);

describe('a date in the sentence of an offer', () => {
  it.each([
    // In most countries the day stands before the month. Where the first number can be no month, it is the day.
    ['Students get 50% off until 31/12/2026.', 'Students get 50% off until 31/01/2027.'],
    ['Students get 50% off until 31.12.2026.', 'Students get 50% off until 31.01.2027.'],
    ['Students get 50% off until 31-12-2026.', 'Students get 50% off until 31-01-2027.'],
    ['Students get 50% off until 31/12/26.', 'Students get 50% off until 31/01/27.'],
    ['Students get 50% off until 31/12.', 'Students get 50% off until 31/1.'],
    ['Students get 50% off this November.', 'Students get 50% off this January.'],
    ['Students get 50% off all December long.', 'Students get 50% off all January long.'],
    ['Students get 50% off in the month of November.', 'Students get 50% off in the month of January.'],
    ['Students get 50% off every December.', 'Students get 50% off every day.'],
    ['Students get 50% off from 2/1/2027.', 'Students get 50% off starting 12/1/2026.'],
    ['Students get 50% off in Q4 2026.', 'Students get 50% off in Q1 2027.'],
    ['Students get 50% off for the first two weeks of December.', 'Students get 50% off for the first two weeks of January.'],
    // Nobody can tell which Christmas, which summer or which week it was when the page was written.
    ['Students get 50% off this Christmas.', 'Students get 50% off this and every plan.'],
    ['Students get 50% off this summer.', 'Students get 50% off this summer pass.'],
    ['Students get 50% off this fall.', 'Students get 50% off this plan.'],
    ['Students get 50% off for the summer.', 'Students get 50% off for the summer pass.'],
    ['Students get 50% off this week.', 'Students get 50% off every week.'],
    ['Students get 50% off this semester.', 'Students get 50% off every semester.'],
    ['Students get 50% off until Labor Day.', 'Students get 50% off until they graduate.'],
    ['Students get 50% off on Veterans Day.', 'Students get 50% off on Tuesdays.'],
    ['Students save 50% this back-to-school season.', 'Students save 50% on everything for school.'],
    ['Teachers get 20% off during Teacher Appreciation Week.', 'Teachers get 20% off during the week.'],
    ['Nurses save 20% on National Nurses Day.', 'Nurses save 20% on any day.'],
    ['Student discount Fall \'26: 50% off.', 'Student discount at Lumora: 50% off.'],
    ['Class of \'26: students get 50% off.', 'Any class: students get 50% off.'],
    ['Class of 2026 students get 50% off.', 'Students of any class get 50% off.'],
    ['Holiday special: students get 50% off.', 'Everyday special: students get 50% off.'],
    ['Students have enjoyed 50% off until 2019.', 'Students have enjoyed 50% off since 2019.'],
    ['Students get 50% off until notice in May 2026.', 'Students get 50% off until further notice.']
  ])('is not shown: %s, but its twin is: %s', async (sentence, twin) => {
    expect(await shows(sentence)).toBe(false);
    expect(await shows(twin)).toBe(true);
  });

  it.each(['Students get 50% off until 31/01/2027.', 'Students get 50% off this January.', 'Students get 50% off all January long.', 'Students get 50% off this Christmas.', 'Students get 50% off until 31.01.2027.'])('is never believed without the day of the look: %s', async (sentence) => {
    expect(await shows(sentence, { today: null })).toBe(false);
  });

  it('is not seen in other words and numbers', () => {
    for (const words of ['Save on 24/7 support.', 'Students may march in.', 'Save on winter jackets.', 'Save at our fall festival shop.', 'Save on 10.15.2 and up.', 'Spring water for $2.', 'A plan for the 2026-27 school year.']) expect(timeOf(words, '2027-01-01')).toBe('now');
  });
});

describe('a line right beside an offer that says when', () => {
  const LINES = [
    ['Redeem by 11/30/2026.', 'Redeem by 11/30/2027.'],
    ['Must sign up by November 30, 2026.', 'Must sign up by November 30, 2027.'],
    ['November 1 - November 30, 2026.', 'November 1, 2026 - November 30, 2027.'],
    ['(11/1/26-11/30/26)', '(11/1/26-11/30/27)'],
    ['Promotion period: Nov 1-30, 2026.', 'Promotion period: Nov 1, 2026 - Nov 30, 2027.'],
    ['Ends 11/30/2026', 'Ends 11/30/2027'],
    ['Ends 30/11/2026.', 'Ends 30/11/2027.'],
    ['Starts 2/1/2027.', 'Starts 12/1/2026.'],
    ['Program begins in March.', 'Program begins in December.'],
    ['Hurry, only till Sunday, November 29, 2026!', 'Hurry, only till Sunday, November 28, 2027!'],
    ['Last day to claim: November 30, 2026.', 'Last day to claim: November 30, 2027.'],
    ['Holiday 2026 only.', 'Online only.'],
    ['This Christmas only.', 'This plan only.'],
    ['Good thru 11/30/2026.', 'Good thru 11/30/2027.']
  ];
  it.each(LINES)('takes it back: %s, but not: %s', async (over, twin) => {
    for (const [line, count] of [[over, 0], [twin, 1]]) {
      expect(await on(`<p>${OFFER} ${line}</p>`)).toHaveLength(count);
      expect(await on(`<p>${OFFER}</p><p>${line}</p>`)).toHaveLength(count);
      expect(await on(`<ul><li>${OFFER}</li><li>${line}</li></ul>`)).toHaveLength(count);
      expect(await on(`<p>${line}</p><p>${OFFER}</p>`)).toHaveLength(count);
    }
  });

  it('also stands under a small heading for the terms', async () => {
    const page = (words, heading = 'Terms') => `<h2>${OFFER}</h2><p>Get it now</p><h4>${heading}</h4><p>${words}</p>`;
    expect(await on(page('Offer expired June 30, 2026.'))).toEqual([]);
    expect(await on(page('Offer expires June 30, 2027.'))).toEqual([OFFER]);
    expect(await on(page('Offer expired June 30, 2026.', 'Winter sale'))).toEqual([OFFER]);
  });

  it.each([
    'Our new store opens on March 3, 2027.', 'Founded in 1998 in Ohio.', 'Our spring concert ended May 3, 2026.', 'Copyright 2024 Lumora.', '© 2026 Lumora. All rights reserved.', 'Last updated: March 3, 2025.',
    'Terms effective January 1, 2020.', 'See you this summer!', 'Open on Christmas.'
  ])('does not speak of the offer when it tells something else: %s', async (words) => {
    expect(await on(`<p>${OFFER} ${words}</p>`)).toEqual([OFFER]);
    expect(await on(`<p>${OFFER}</p><p>${words}</p>`)).toEqual([OFFER]);
  });
});

describe('a time that is no end', () => {
  it.each([
    // A day of the week comes back, and a dated one does not.
    ['Students get 50% off every Tuesday.', 'Students get 50% off this Tuesday.'],
    ['Students get 50% off Monday through Thursday.', 'Students get 50% off next Friday.'],
    ['Students get 50% off on weekdays before 5 p.m.', 'Students get 50% off on Tuesday, March 2.'],
    ['Students get 50% off every Thursday this season.', 'Students get 50% off this season.'],
    // What is sold can have a season in its name.
    ['Teachers save 10% on summer and spring break sailings.', 'Teachers save 10% on spring break.'],
    ['Teachers save 10% on summer camps.', 'Teachers save 10% this summer.'],
    ['We take part in a program that gives military families free admission.', 'We take part in a summer program that gives military families free admission.']
  ])('is known: %s, and not: %s', async (now, unsure) => {
    expect(await on(`<p>${now}</p>`)).toEqual([now]);
    expect(await on(`<p>${unsure}</p>`)).toEqual([]);
  });
  it('is the year for which somebody shows what they earned', () => {
    expect(timeOf('Get 20% off if your household made $40,000 or less in 2026.', '2027-01-01')).toBe('now');
    expect(timeOf('Get 20% off in 2026.', '2027-01-01')).toBe('over');
  });
  it('is missing where the next one begins later', async () => {
    expect(await on('<p>Students get 50% off. The next one starts May 18.</p>')).toEqual([]);
    expect(await on('<p>Students get 50% off. Our next show starts May 18.</p>')).toEqual(['Students get 50% off.']);
  });
});
