import { describe, expect, it } from 'vitest';
import { percentOff, thingOf } from './bigger.mjs';
import { offersFrom } from './offers.mjs';
import { readHtml } from './html.mjs';

describe('the percentage that a sentence takes off', () => {
  it.each([
    ['Students get 50% off every plan.', 50], ['Save 15 percent with a student ID.', 15], ['We offer students a 12.5% discount.', 12.5], ['Use the 10% Bramble student discount.', 10], ['Students save 71%.', 71]
  ])('is read from: %s', (said, percent) => {
    expect(percentOff(said)).toBe(percent);
  });

  it.each([
    'Students save up to 60% on every plan.', 'Save over 60% if you are a student.', 'Students save 50-60% on plans.', 'Students save 20% or more.', 'Students get an extra 10% off.', 'Students get 20% off, teachers get 30% off.',
    'Students pay $5 a month.', 'Students get the first month free.', 'Students get half price.', 'Students are 40% of our readers.', 'Students get a plan that is 100% free.'
  ])('is not guessed from: %s', (said) => {
    expect(percentOff(said)).toBeUndefined();
  });
});

describe('what a percentage is taken off', () => {
  it.each([
    ['Students get 50% off every plan.', ''], ['Get 50% off your first year of Bramble.', ''], ['Students get a 20% discount on an annual membership with a valid ID.', ''], ['Students save 71%.', ''],
    ['Students get 50% off the Brush Pro camera.', 'brush pro camera'], ['Students get 20% off Bramble Reader.', 'reader'], ['Save 10% on lamps for seniors.', 'lamps']
  ])('is read from: %s', (said, thing) => {
    expect(thingOf(said, ['bramble'])).toBe(thing);
  });
});

describe('two pages that give one group different discounts', () => {
  const SITE = 'https://www.bramble.example';
  const offersOf = (pages, name) => offersFrom([['/', ''], ...Object.entries(pages)].map(([path, body]) => ({ url: SITE + path, asked: SITE + path, seen: readHtml(body) })), 'bramble.example', name)
    .map(({ groups, said, link }) => [groups.join(), said, link.replace(SITE, '')]);
  const student = (said) => `<title>Student Discount</title><h1>Read more</h1><p>${said}</p>`;
  const school = '<p>Welcome teachers and students! Enjoy 40% off Bramble.</p>';

  it('show the bigger percentage, and leave the smaller one to who has nothing better', () => {
    expect(offersOf({ '/a': '<p>Students get 20% off every plan.</p>', '/b': '<p>Students save 30% on a year.</p>' })).toEqual([['students', 'Students save 30% on a year.', '/b']]);
    // The bigger one may name its group only in the title of its page.
    expect(offersOf({ '/school': school, '/students': student('Get 50% off your first year of Bramble.') }))
      .toEqual([['teachers', 'Welcome teachers and students! Enjoy 40% off Bramble.', '/school'], ['students', 'Get 50% off your first year of Bramble.', '/students']]);
    expect(offersOf({ '/school': school, '/students': student('Get 30% off your first year of Bramble.') })).toEqual([['teachers,students', 'Welcome teachers and students! Enjoy 40% off Bramble.', '/school']]);
  });

  it('keep to the sentence that names the group when both stand on one page', () => {
    const both = '<title>Student Discount</title><h1>Read more</h1><p>We offer discounts to students.</p><p>Get 50% off your first year.</p>';
    expect(offersOf({ '/students': both, '/school': '<p>Students get 20% off every plan.</p>' })).toEqual([['students', 'Students get 20% off every plan.', '/school']]);
  });

  // The first sentence is the clearer one, and its number is the smaller. It stays, whichever page comes first.
  const PLAIN = 'Students get 20% off.';
  it.each([
    ['a price', 'Students pay only $3 a month for every plan that we have, instead of $5.'],
    ['something free', 'Students get the first month free on every plan that we have.'],
    ['only up to a percentage', 'Students save up to 60% on every plan that we have.'],
    ['a thing beside the plan', 'Students get 25% off select accessories.'],
    ['another thing with a name', 'Students get 50% off the Brush Pro camera.'],
    ['another kind of plan', 'Students get 50% off Radio plans.'],
    ['the first month alone', 'Students get 60% off their first month.'],
    ['a sale that ends', 'Students get 60% off every plan, today only.']
  ])('are not compared when the other names %s', (_, other) => {
    expect(offersOf({ '/a': `<p>${other}</p>` })).toHaveLength(1);
    for (const pages of [{ '/a': `<p>${PLAIN}</p>`, '/b': `<p>${other}</p>` }, { '/a': `<p>${other}</p>`, '/b': `<p>${PLAIN}</p>` }]) {
      expect(offersOf(pages).map(([, said]) => said)).toEqual([PLAIN]);
    }
  });

  it('let a bigger percentage win in the same place, so that the cases above prove something', () => {
    expect(offersOf({ '/a': `<p>${PLAIN}</p>`, '/b': '<p>Students get 60% off every plan that we have.</p>' })[0][1]).toBe('Students get 60% off every plan that we have.');
  });

  it('do not put something else before what was asked for by its name', () => {
    const pages = { '/a': '<p>Students get 20% off Bramble Reader.</p>', '/b': '<p>Students get 50% off Bramble Radio.</p>' };
    expect(offersOf(pages, 'Bramble Reader')[0][1]).toBe('Students get 20% off Bramble Reader.');
    expect(offersOf(pages, 'Bramble')[0][1]).toBe('Students get 50% off Bramble Radio.');
  });
});
