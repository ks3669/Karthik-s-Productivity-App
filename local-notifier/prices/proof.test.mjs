import { describe, expect, it } from 'vitest';
import { offersOf, page, saidOn, shows } from './madeUp/lumora.mjs';

/**
 * A price beside a group of people is no lower price yet. A university, a home for old people or a shop for teachers
 * names one in every second sentence, and it is what everybody pays there. So something must show that others pay more.
 */
const PLAIN = [
  'Undergraduate students pay $12,400 per semester.', 'Full-time students pay $6,200 a year.', 'Graduate students: $780 per credit.',
  'Students pay $350 a month for a meal plan.', 'Nursing students pay $9,800 a year.', 'Registered nurses pay $450 for the refresher course.',
  'Seniors pay $3,500 a month.', 'Seniors: $3,500 a month.', 'Residents 65+ pay $2,900 a month for a studio.', 'Seniors can get protected for $29.95 a month.',
  'Students pay $899 a month.', 'Student rates start at $899 a month.', 'Student plan: $899 a month.', 'Student pricing from $899 per month.',
  'Military packs $29.99.', 'Military packs are $29 a piece.', 'Students pay $450 per week.', 'Students ages 8-12 pay $450 a week.',
  'Students pay $40 per session.', 'Students can join a class for $25.', 'Students pay $120 per month for weekly lessons.', 'Students get access for $99 a month.',
  'High school students join for $99.', 'Nurses pay $29 a set.', 'Senior plan: $29.95 a month.', 'Nurses can subscribe for $49 a year.', 'Student tickets $3.',
  // These words say how little it is, and not that others pay more.
  'Students pay just $899 a month.', 'Students pay only $40.', 'Starting today, students pay $5 a month.'
];

describe('a price for a group', () => {
  it.each(PLAIN)('is not shown when it stands alone: %s', async (sentence) => {
    expect(await shows(sentence)).toBe(false);
  });

  it.each([
    'Students pay a discounted rate of $20 per month.', 'Discounted tickets for students: $5.', 'Student discount: $5 a month.', 'Plans with our nurse discount start at just $26 a month.',
    'Get a line for $30 a month on our Basic plan with student savings.', 'Plans start at $30 a month per line with Basic Saver w/55+ Savings.', 'Special student rate: $5 a month.', 'Exclusive pricing for teachers: $5 a month.',
    'Reduced fare for seniors 65+: $1.25.', 'Seniors pay a lower price of $9.'
  ])('is shown with a word for saving at the group: %s', async (sentence) => {
    expect(await shows(sentence)).toBe(true);
  });

  it.each([
    'Students pay $899 a month, with a discount for early birds.', 'Seniors pay $3,500 a month. Ask about our savings plan.', 'Students pay $899 a month and help us keep lower rates in town.'
  ])('is not shown when that word belongs to something else: %s', async (sentence) => {
    expect(await shows(sentence)).toBe(false);
  });

  it.each([
    'Qualifying students can join for just $49 a year.', 'Eligible teachers pay $5 a month.', 'Verified nurses can subscribe for $49 a year.', 'Students with a valid ID pay $5.', 'Show your student ID and pay only $5.',
    'Students pay $5 with proof of enrollment.', 'Students with a .edu address pay $5 a month.', 'Military (with ID): $18', 'EBT cardholders pay $6.99 a month.'
  ])('is shown when the group has to prove that it belongs there: %s', async (sentence) => {
    expect(await shows(sentence)).toBe(true);
  });
});

describe('a price for a group beside what others pay', () => {
  it.each([
    ['Everyone pays $12. Students pay $6.', 'Everyone pays $6. Students pay $6.'],
    ['Students pay $10. Adults pay $12.', 'Students pay $12. Adults pay $10.'],
    ['Student ticket: $18. Adult ticket: $20.', 'Student ticket: $20. Adult ticket: $18.'],
    ['Student price $18, regular price $20.', 'Student price $20, regular price $18.'],
    ['Student Price: $49 Regular Price: $99', 'Student Price: $99 Regular Price: $49'],
    ['Regular price $12, student price $6.', 'Regular price $6, student price $12.'],
    ['Students pay $5.99/mo (regularly $11.99/mo).', 'Students pay $11.99/mo (regularly $5.99/mo).'],
    ['The student plan costs $5 a month instead of $10.', 'The student plan costs $10 a month instead of $5.'],
    ['$5 student tickets, $10 adult tickets.', '$10 student tickets, $5 adult tickets.'],
    ['Free for children, $5 for students, $10 for adults.', 'Free for children, $10 for students, $5 for adults.'],
    ['$5 for seniors, $10 for everyone else.', '$10 for seniors, $10 for everyone else.'],
    ['$5 for seniors, $10 regular.', '$10 for seniors, $5 regular.'],
    ['Adults $18, seniors $14, children under 3 free.', 'Adults $14, seniors $18, children under 3 free.'],
    ['Students pay $6. Non-members pay $12.', 'Students pay $12. Members pay $9.'],
    ['Students pay $6. Everyone else pays $12.', 'Students pay $12, the same as everyone else.'],
    // A year for $50 is less than twelve months for $5, so these two say nothing about each other.
    ['Students pay $50 a year. Adults pay $90 a year.', 'Students pay $5 a month. Adults pay $50 a year.'],
    // Another kind of students is no other people, and a thing is nobody at all.
    ['Students pay $12. The general public pays $15.', 'Undergraduate students pay $12,400. Graduate students pay $15,800.'],
    ['Seniors pay $35 a day. Adults pay $52 a day.', 'Seniors pay $3,500 a month. Memory care: $5,200.'],
    ['Students pay $89 a month. Standard price: $99.', 'Students pay $899 a month. Standard rooms: $999.'],
    ['Students pay $5. The individual plan is $12.', 'Students pay $5. The family plan is $12.']
  ])('is shown for: %s, and not for: %s', async (cheaper, dearer) => {
    expect(await shows(cheaper)).toBe(true);
    expect(await shows(dearer)).toBe(false);
  });

  it('is compared with the lines before and behind it', async () => {
    expect(await saidOn('<p>Student plan: $7.99 a month.</p><p>Individual plan: $9.99 a month.</p>')).toEqual(['Student plan: $7.99 a month.']);
    expect(await saidOn('<p>Student plan: $9.99 a month.</p><p>Individual plan: $7.99 a month.</p>')).toEqual([]);
    expect(await saidOn('<p>Adults pay $20.</p><p>Seniors pay $15.</p>')).toEqual(['Seniors pay $15.']);
    expect(await saidOn('<p>Adults pay $15.</p><p>Seniors pay $15.</p>')).toEqual([]);
  });

  it('is compared with the other rows of its list or table', async () => {
    const list = (adults) => `<ul><li>Adults (16-64): ${adults}</li><li>Children (3-15): $20</li><li>Under 3: Free</li><li>Seniors (65+): $24</li></ul>`;
    expect(await saidOn(list('$27'))).toEqual(['Seniors (65+): $24']);
    expect(await saidOn(list('$24'))).toEqual([]);
    const rows = (adults) => `<dl><dt>Adults:</dt><dd>${adults}</dd><dt>Seniors:</dt><dd>$15</dd></dl>`;
    expect(await saidOn(rows('$20'))).toEqual(['Seniors: $15']);
    expect(await saidOn(rows('$12'))).toEqual([]);
    expect(await saidOn('<dl><dt>Seniors:</dt><dd>$15</dd><dt>Children:</dt><dd>$20</dd></dl>')).toEqual([]);
    expect(await saidOn('<dl><dt>Adults:</dt><dd>$5</dd><dt>Seniors:</dt><dd>Free</dd></dl>')).toEqual(['Seniors: Free']);
    expect(await saidOn('<dl><dt>Adults:</dt><dd>Free</dd><dt>Seniors:</dt><dd>Free</dd></dl>')).toEqual([]);
  });

  it('is compared with the old price that is struck out beside it', async () => {
    expect(await saidOn('<p>Students pay <s>$10</s> $5 a month.</p>')).toEqual(['Students pay $5 a month.']);
    expect(await saidOn('<p>Students pay $5 a month.</p>')).toEqual([]);
    expect(await saidOn('<p>Students pay <s>$4</s> $5 a month.</p>')).toEqual([]);
    expect(await saidOn('<p>Students pay <s>soon</s> $5 a month.</p>')).toEqual([]);
  });

  it('also counts for a percentage', async () => {
    expect(await shows('Students get 50% off. Everyone else gets 10% off.')).toBe(true);
    expect(await shows('Students get 50% off. Everyone else gets 60% off.')).toBe(false);
    expect(await shows('Students get 50% off. Everyone gets 50% off.')).toBe(false);
  });
});

describe('a price for a group on the page about its discount', () => {
  const on = async (title, heading) => (await offersOf({ '/student': page(title, `<h1>${heading}</h1><p>Students pay $4.99 a month.</p>`) })).length > 0;
  it('is shown, because the title or the main heading says it', async () => {
    expect(await on('Student Discount | Lumora', 'For you')).toBe(true);
    expect(await on('Lumora', 'Student Discount')).toBe(true);
    expect(await on('Lumora', 'Savings for students')).toBe(true);
    expect(await on('Students save 50% | Lumora', 'Welcome')).toBe(true);
  });

  it('is not shown on a page that only names the group, or the discount of another one', async () => {
    expect(await on('Student housing | Lumora', 'Student housing')).toBe(false);
    expect(await on('Student rates | Lumora', 'Student plan')).toBe(false);
    expect(await on('Military Discount | Lumora', 'Military Discount')).toBe(false);
  });
});

describe('money that is no price', () => {
  it.each([
    ['SNAP households receive $291 a month.', 'SNAP households with a valid card receive $5 tickets.'],
    ['Eligible veterans receive $3,700 a month for a 100% rating.', 'Eligible veterans receive membership for $37 a month.'],
    ['Eligible SNAP recipients get $10 in benefits per month.', 'Eligible SNAP recipients get $10 off per month.'],
    ['Verified students get $50 when they open an account.', 'Verified students get a class for $50 when they join.'],
    // What somebody has to pay on the way is a fee.
    ['Eligible students pay $50 to apply.', 'Eligible students pay $5 to join.'],
    ['Verified students pay $5 to replace a card.', 'Verified students pay $5 to enter.'],
    ['Students save 0.25% with automatic payments.', 'Students save 25% with a valid ID.']
  ])('is not shown: %s, but its twin is: %s', async (sentence, twin) => {
    expect(await shows(sentence)).toBe(false);
    expect(await shows(twin)).toBe(true);
  });
});

describe('a table with two columns', () => {
  const table = (...rows) => saidOn(`<table>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table>`);
  it('has the price of each row behind its label', async () => {
    expect(await table(['Ticket', 'Price'], ['Adult', '$20'], ['Senior (65+)', '$15'])).toEqual(['Senior (65+) $15']);
    expect(await table(['Seniors', '$15'], ['Children', '$8'], ['Adults', '$20'])).toEqual(['Seniors $15']);
  });

  it.each([
    ['nobody else pays more', [['Adult', '$15'], ['Senior (65+)', '$15']]],
    ['nobody else is in it', [['Child', '$20'], ['Senior (65+)', '$15']]],
    ['it has a column more', [['Adult', '$20', '$30'], ['Senior (65+)', '$15', '$25']]],
    ['its prices stand in front', [['$20', 'Adult'], ['$15', 'Senior (65+)'], ['$10', 'Child']]],
    ['its groups stand in one row', [['Adult', 'Senior (65+)', 'Child'], ['$20', '$15', '$10']]]
  ])('tells nothing when %s', async (_, rows) => {
    expect(await table(...rows)).toEqual([]);
  });
});
