import { describe, expect, it } from 'vitest';
import { shownOn } from './madeUp/html.mjs';
import { offersOf, page, saidOn, shows } from './madeUp/lumora.mjs';

/** Lumora's page also names Rivalo, which is another made-up company. What Rivalo gives is no offer of Lumora. */
describe('a sentence that names another company', () => {
  it.each([
    ['Students get 50% off at our sister store, Rivalo.', 'Students get 50% off at our second store, Lumora Outlet.'],
    ['Students get 50% off when they subscribe to Rivalo Music.', 'Students get 50% off when they subscribe to Lumora Music.'],
    ['Students get 50% off when they sign up with Rivalo.', 'Students get 50% off when they sign up with Lumora.'],
    ['Thanks to Rivalo, students get 50% off.', 'Thanks to Lumora, students get 50% off.'],
    ['Through Rivalo, students get 50% off.', 'Through Lumora, students get 50% off.'],
    ['Students get 50% off through Rivalo.', 'Students get 50% off through Lumora.'],
    ['Students get 50% off Rivalo Premium with Lumora.', 'Students get 50% off Lumora Premium with Skyport.'],
    ['Students get 50% off Rivalo+ from Lumora.', 'Students get 50% off Lumora+ from today.'],
    ['Ridge University students get 50% off.', 'All university students get 50% off.']
  ])('is not shown: %s, but its twin is: %s', async (sentence, twin) => {
    expect(await shows(sentence)).toBe(false);
    expect(await shows(twin)).toBe(true);
  });

  // Who checks the ID gives nothing, and what a company makes has a name as well.
  it.each([
    'Students get 50% off after they verify with SheerID.', 'Verify through SheerID: students get 50% off.', 'Students get 50% off Skyport Studio.', 'Students get 50% off every plan, from Basic to Premium.'
  ])('is still shown when the name is no giver: %s', async (sentence) => {
    expect(await shows(sentence)).toBe(true);
  });
});

describe('the nearest heading above an offer', () => {
  const OFFER = 'Students get 50% off every plan.';
  const under = (heading, more = '') => saidOn(`<p>Words about this.</p>${heading}<p>${OFFER}</p>${more}`);

  it.each([
    ['<h2>Rivalo Music</h2>', '<h2>Lumora Music</h2>'],
    ['<h3>Burger Barn</h3>', '<h3>Burger Menu</h3>'],
    ['<h2>How we stack up</h2><h3>Rivalo</h3>', '<h2>How we stack up</h2><h3>Lumora</h3>'],
    ['<h3>Rivalo & Co.</h3>', '<h3>Plans & Prices</h3>'],
    ['<h2>Student offers at Rivalo</h2>', '<h2>Student offers at Lumora</h2>']
  ])('with the name of somebody else means that it is theirs: %s, but not: %s', async (theirs, ours) => {
    expect(await under(theirs)).toEqual([]);
    expect(await under(ours)).toEqual([OFFER]);
  });

  it('may hold a word that this page also uses as a usual one', async () => {
    expect(await under('<h3>Snorkel Trips</h3>')).toEqual([]);
    expect(await under('<h3>Snorkel Trips</h3>', '<p>Bring your own snorkel, or rent one here.</p>')).toEqual([OFFER]);
  });

  it('may hold the name of something that this company makes, when the title of the page says it too', async () => {
    const body = `<h1>For you</h1><h2>Skyport</h2><p>${OFFER}</p>`;
    expect(await offersOf({ '/student': page('Offers | Lumora', body) })).toEqual([]);
    expect(await offersOf({ '/student': page('Skyport for students | Lumora', body) })).toHaveLength(1);
  });

  it('may be a whole sentence, in which the first word has its capital letter for no other reason', async () => {
    expect(await under('<h2>Snorkeling is for everybody</h2>')).toEqual([OFFER]);
    expect(await under('<h2>Scholars save more</h2>')).toEqual([OFFER]);
  });

  it('counts for a sentence that names this company itself', async () => {
    expect(await saidOn('<h2>Rivalo Music</h2><p>At Lumora, students get 50% off every plan.</p>')).toEqual(['At Lumora, students get 50% off every plan.']);
  });
});

describe('who gives, when the sentence begins with another word', () => {
  it.each([
    ['It takes $9.25 a month off the cost of internet for people who get Medicaid.', 'Rivalo takes $9.25 a month off the cost of internet for people who get Medicaid.'],
    ['Lifeline lowers the monthly bill by $9.25 for people on SNAP.', 'Rivalo lowers the monthly bill by $9.25 for people on SNAP.'],
    ['This gives seniors 10% off.', 'Rivalo gives seniors 10% off.'],
    ['We knock 10% off for students under 26.', 'Rivalo Airways knocks 10% off for students under 26.'],
    ['Firefighters in Ashgrove County have half of their dues waived.', 'Rivalo has half of the dues waived for firefighters.']
  ])('is this company: %s, and another one: %s', async (ours, theirs) => {
    expect(await saidOn(`<p>${ours}</p>`)).toEqual([ours]);
    expect(await saidOn(`<p>${theirs}</p>`)).toEqual([]);
  });
});

describe('a company with the name of a newspaper', () => {
  const SAID = 'Students get 10% off every frame.';
  const post = (...words) => shownOn(`<h1>Offers</h1><p>${SAID}</p>`, { front: 'Fernwood Post', host: 'fernwoodpost.example', home: `<h1>Fernwood Post</h1>${words.map((one, at) => `<a href="/p/${at}">${one}</a>`).join('')}` });
  it('is a shop when its many links name no news', async () => {
    expect(await post('Frames', 'Lamps', 'Chairs', 'Tables', 'Rugs', 'Mirrors', 'Visit')).toEqual([`students: ${SAID}`]);
  });
  it('is a newspaper when they do, or when there are too few to tell', async () => {
    expect(await post('Frames', 'Lamps', 'Chairs', 'Tables', 'Rugs', 'Politics', 'Opinion')).toEqual([]);
    expect(await post('Frames')).toEqual([]);
  });
});

it('a program of our own gives what we give, and that of another company does not', async () => {
  expect(await shows('Through our Lumora Bridge program, SNAP members pay half price.')).toBe(true);
  expect(await shows('Through the Rivalo Bridge program, SNAP members pay half price.')).toBe(false);
});
