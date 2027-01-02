import { describe, expect, it } from 'vitest';
import { h, list, p, shownOn } from './madeUp/html.mjs';

/**
 * A heading ends what belongs together. What stands under another heading says nothing about an offer, and the words of
 * that heading do not either. But what stands beside the offer in its own part of the page does.
 */
describe('an offer', () => {
  const VETERANS = 'Veterans get 10% off any ticket.';
  const STUDENTS = 'Students get 20% off every plan.';
  const NURSES = 'Nurses save 15% in store when they show a badge.';

  it.each([
    ['another one ended under the next heading', h(1, 'Discounts') + h(2, 'Military') + p(VETERANS) + h(2, 'Students') + p('Our student discount ended on December 31, 2026.'), 'military'],
    ['the next heading is an old one', h(1, 'Offers') + h(2, 'Now') + p(NURSES) + h(2, 'Expired offers') + p('Everyone saved 20% in June 2026.'), 'medical'],
    ['the next heading speaks of last week', h(1, 'Offers') + h(2, 'Every day') + p(NURSES) + h(2, 'Last week') + p('Buy 2 tops, get 1 free for all shoppers.'), 'medical'],
    ['a sale for everybody beside it has ended', h(1, 'Offers') + p(STUDENTS, 'Our holiday sale for everyone ended December 31, 2026.'), 'students'],
    ['the offer of another group beside it has ended', h(1, 'Offers') + p(STUDENTS, 'Our senior discount ended December 31, 2026.'), 'students'],
    ['it is a heading itself, and the part above it is old', h(1, 'Offers') + h(2, 'Summer') + p('This sale ended August 31, 2026.') + h(2, 'Veterans save 10% on every order') + p('Show your ID.'), 'military'],
    ['parking is free for everybody', h(1, 'Visit') + p('Parking is free for everyone.') + h(2, 'Teachers') + p('Teachers get in free with a school ID.'), 'teachers']
  ])('stays when %s', async (_, body, group) => {
    expect((await shownOn(body)).map((one) => one.split(':')[0])).toEqual([group]);
  });

  it.each([
    ['the sentence beside it says that it ended', h(1, 'Discounts') + h(2, 'Military') + p(VETERANS, 'This offer ended on December 31, 2026.')],
    ['the sentence beside it says so to everybody', h(1, 'Discounts') + p(VETERANS, 'This offer has ended for everyone.')],
    ['its own heading is an old one', h(1, 'Offers') + h(2, 'Expired offers') + p(NURSES)],
    ['the larger heading above is an old one', h(1, 'Offers') + h(2, 'Expired offers') + h(3, 'Nurses') + p(NURSES)],
    ['the small print has a heading of its own', h(1, 'Offers') + p(STUDENTS) + h(4, 'Terms') + p('Offer ended December 31, 2026.')],
    ['coming in is free for everybody', h(1, 'Visit') + p('Admission is free for everyone.') + h(2, 'Teachers') + p('Teachers get in free with a school ID.')]
  ])('is not shown when %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
});

/** Like is compared with like. A fee that is paid once is no price for a month, and a Tuesday is not every day. */
describe('the price of a group', () => {
  const MONTH = 'Students pay $19.99 a month with valid ID.';
  it.each([
    ['a fee that everybody pays once', h(1, 'Offers') + p(MONTH, 'Everyone pays $0 enrollment this month.')],
    ['such a fee under another heading', h(1, 'Offers') + h(2, 'New year') + p('Everyone pays $0 enrollment this month.') + h(2, 'Students') + p(MONTH)],
    ['a cheaper thing under another heading', h(1, 'Offers') + h(2, 'Tuesdays') + p('Everyone pays $15 a month for Tuesdays.') + h(2, 'Students') + p(MONTH)]
  ])('is not beaten by %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([`students: ${MONTH}`]);
  });
  it.each([
    ['everybody pays the same under another heading', h(1, 'Admission') + h(2, 'General admission') + p('General admission: $12') + h(2, 'Students') + p('Students pay $12 with student ID.')],
    ['each price has a heading of its own, and they are the same', h(1, 'Prices') + h(3, 'Adults') + p('$12') + h(3, 'Students') + p('$12')],
    ['everybody pays the same fee', h(1, 'Offers') + p('Students pay a $5 enrollment fee with ID.', 'Everyone pays a $5 enrollment fee.')],
    ['only a fee is smaller than what others pay for a month', h(1, 'Join') + p('Students pay a $5 enrollment fee.', 'Adults pay $50 a month.')]
  ])('is none when %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
  it('is one when somebody has to show a paper, also in the next piece of the same part', async () => {
    const two = (between) => shownOn(h(1, 'Prices') + h(2, 'Students') + p('Students pay $9 a month.') + between + p('Bring your student ID to the front desk.'));
    expect(await two('')).toEqual(['students: Students pay $9 a month.']);
    expect(await two(h(2, 'Lockers'))).toEqual([]);
  });
});

/** Below the name of a group can stand what everybody gets. */
describe('a saving below the heading of a group', () => {
  const below = (...said) => shownOn(h(1, 'Military discount') + p(...said));
  it.each(['Take 15% off your order when you verify with ID.me.', 'Receive 10% off the regular price.'])('is theirs: %s', async (said) => {
    expect(await below(said)).toHaveLength(1);
  });
  it.each([
    'Take 15% off your cart today, no ID needed.', 'Take 15% off your cart today, for all shoppers.', 'No verification required: 20% off for all.', 'Free shipping on orders over $50.', 'Every shopper gets 20% off this week.', 'Save 10% with code SAVE10.'
  ])('is for everybody: %s', async (said) => {
    expect(await below(said)).toEqual([]);
  });
  it.each([
    'all shoppers', 'all customers', 'all guests', 'all visitors', 'all members', 'all orders', 'all riders', 'all users', 'anybody', 'anyone', 'everyone', 'all', 'one and all', 'every shopper', 'any customer', 'all of our guests'
  ])('is not theirs when it is for %s', async (everybody) => {
    for (const said of [`Take 15% off your cart today, for ${everybody}.`, `Take 15% off your cart today, no ID needed, for ${everybody}.`, `Free entry for ${everybody} today.`]) expect(await below(said)).toEqual([]);
    // The same words without everybody are theirs, and so is a saving for everybody who has such a paper.
    expect(await below('Take 15% off your cart today.')).toHaveLength(1);
    expect(await below('Take 15% off your cart today with your military ID.')).toHaveLength(1);
  });
  it('can be one day of the week', async () => {
    const day = (heading) => shownOn(h(1, 'Weekly deals') + h(2, heading) + p('Take 10% off your whole order every Tuesday with a valid ID.'));
    expect(await day('Senior Day')).toEqual(['seniors: Senior Day: Take 10% off your whole order every Tuesday with a valid ID.']);
    // That is a holiday, and everybody gets what is sold on it.
    expect(await day('Veterans Day')).toEqual([]);
  });
});

it('a list of prices is one also when its name speaks of a small budget', async () => {
  const of = (name) => shownOn(h(1, name) + list('Adults: $20', 'Students: $12'));
  expect(await of('Tickets for a small budget')).toEqual(['students: Students: $12']);
  expect(await of('The average budget')).toEqual([]);
});

describe('what a page says in two places', () => {
  const LINE = 'One line is $35 a month instead of $50.';
  const unlimited = (heading, who) => shownOn(h(1, heading) + p(LINE) + h(2, 'How it works') + p(who, 'Bring a photo ID to a store.'));
  it('belongs together when the next part says who must be of the group', async () => {
    expect(await unlimited('Lumora Unlimited for 55 and up', 'The account holder must be 55 or older.')).toEqual([`seniors: Lumora Unlimited for 55 and up: ${LINE}`]);
    expect(await unlimited('Lumora Unlimited for 55 and up', 'The account holder must be at home.')).toEqual([]);
    expect(await unlimited('Lumora Unlimited', 'The account holder must be at home.')).toEqual([]);
  });
  it('belongs together when a list is what a group pays, and the proof stands below it', async () => {
    const storage = (heading, proof) => shownOn(h(1, 'Storage') + h(2, heading) + list('No administration fee', '15% off the monthly price of any 5 x 5') + p(proof));
    expect(await storage('What students pay', 'Bring your student ID on the day you move in.')).toEqual(['students: What students pay: 15% off the monthly price of any 5 x 5']);
    expect(await storage('What students store', 'Bring your boxes on the day you move in.')).toEqual([]);
  });
  it('belongs together when a question asks who can have it', async () => {
    const SAID = 'Our 300 Mbps plan for $19.95 a month, $30 less than the regular price, with free installation.';
    const connect = (...rows) => shownOn(h(1, 'Lumora Connect') + p(SAID) + h(2, 'Do I qualify?') + p('You do if someone in your home has one of these:') + list(...rows));
    expect(await connect('SNAP', 'Medicaid')).toEqual([`assistance: Lumora Connect: ${SAID} You do if someone in your home has one of these: SNAP, Medicaid`]);
    expect(await connect('A phone', 'A table')).toEqual([]);
  });
});

describe('cards beside each other', () => {
  const cards = (...pairs) => shownOn(h(1, 'Ways we help') + pairs.map(([who, said]) => h(3, who) + p(said)).join(''));
  it('prove each other when each group has a saving of its own', async () => {
    expect(await cards(['Teachers', '15% off every class.'], ['Veterans', '20% off every class.'])).toEqual(['military: Veterans: 20% off every class.', 'teachers: Teachers: 15% off every class.']);
  });
  it('do not when everyone has the same', async () => {
    expect(await cards(['Teachers', '15% off every class.'], ['Everyone', '15% off every class.'])).toEqual([]);
  });
});

it('a heading with the word "news" is only about the news when it is what the page is called by', async () => {
  const SAID = 'Students read for $1 a month instead of $9.';
  expect(await shownOn(h(1, 'Local news takes local readers') + p(SAID))).toEqual([`students: ${SAID}`]);
  expect(await shownOn(h(1, 'News and events') + p(SAID))).toEqual([]);
});

it('a gift for a group is a thing that everybody can buy', async () => {
  const below = (heading) => shownOn(h(1, heading) + p('15% off mugs and socks.', 'Show your badge.'));
  expect(await below('Gifts for nurses')).toEqual([]);
  expect(await below('Savings for nurses')).toEqual(['medical: Savings for nurses: 15% off mugs and socks.']);
});

it('a part with the heading "Who qualifies" says for whom the plan above it is', async () => {
  const basic = (heading, said) => shownOn(h(1, 'Affordable internet') + h(3, 'Basic plan') + p('100 Mbps for $15 a month, one third of our normal price.') + h(3, heading) + p(said));
  expect(await basic('Who qualifies', 'Your household does if anyone in it is on SNAP or Medicaid.')).toEqual(['assistance: Basic plan: 100 Mbps for $15 a month, one third of our normal price. Your household does if anyone in it is on SNAP or Medicaid.']);
  expect(await basic('Who installs it', 'Your household does if anyone in it is on SNAP or Medicaid.')).toEqual([]);
  expect(await basic('Who qualifies', 'Your household does if anyone in it is on our list.')).toEqual([]);
});
