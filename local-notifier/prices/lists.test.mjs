import { describe, expect, it } from 'vitest';
import { h, list, p, shownOn, table } from './madeUp/html.mjs';
import { offersOf, page } from './madeUp/lumora.mjs';

/** In a price list nobody says 'students pay less'. The row for other people beside it says it, or the heading above. */
describe('a row of a price list', () => {
  it('is shown in its own words when others pay more', async () => {
    expect(await shownOn(table(['Adults', '$20'], ['Seniors (65+)', '$14'], ['Students with ID', '$12'], ['Kids', '$8'])))
      .toEqual(['seniors: Seniors (65+) $14', 'students: Students with ID $12']);
  });

  it.each(['Adults', 'General admission', 'Regular', 'Standard', 'Individual', 'Everyone', 'Non-members', 'Full price', 'Ages 13 to 61'])('is compared with the row for %s', async (others) => {
    expect(await shownOn(list(`${others}: $20`, 'Seniors: $14'))).toEqual(['seniors: Seniors: $14']);
    expect(await shownOn(list(`${others}: $14`, 'Seniors: $14'))).toEqual([]);
  });

  it.each([
    ['is as dear', [['Adults', '$10'], ['Seniors', '$10']]],
    ['is dearer', [['Adults', '$10'], ['Seniors', '$12']]],
    ['is as free as all others', [['Adults', 'Free'], ['Students', 'Free']]],
    ['stands beside members alone, who paid before', [['Members', '$10'], ['Seniors', '$8']]],
    ['stands beside children', [['Children', '$20'], ['Students', '$18']]],
    ['is a thing for sale', [['Standard desk', '$300'], ['Student desk', '$120'], ['Teacher desk', '$200']]],
    ['is a class', [['Regular yoga', '$20'], ['Senior yoga', '$12']]],
    ['is a dish', [['Adult burger', '$12'], ['Student lunch box', '$7']]],
    ['is for a whole group of them', [['Regular ticket', '$20'], ['Students in groups of 20', '$8']]],
    ['is a number of boxes', [['1 to 49', '$10'], ['50 to 64', '$9'], ['65 and up', '$8']]]
  ])('is not shown when it %s', async (_, rows) => {
    expect(await shownOn(table(...rows))).toEqual([]);
  });

  it.each([
    ['late fees', h(1, 'Late fees')], ['what people earn', h(1, 'Salaries')], ['what people spend', h(1, 'Average spending')], ['another place', h(1, 'Prices at other museums')], ['last season', h(1, 'Last season')]
  ])('is not shown below a heading about %s', async (_, heading) => {
    expect(await shownOn(`${heading}${table(['Adults', '$20'], ['Seniors', '$14'])}`)).toEqual([]);
  });

  it('needs no other row below a heading about saving', async () => {
    const rows = table(['Students', '$12'], ['Veterans', '$10']);
    expect(await shownOn(`${h(1, 'Reduced admission')}${rows}`)).toEqual(['military: Veterans $10', 'students: Students $12']);
    expect(await shownOn(`${h(1, 'Evening classes')}${rows}`)).toEqual([]);
    expect(await shownOn(`${h(1, 'Savings accounts')}${rows}`)).toEqual([]);
    expect(await shownOn(`${h(1, 'Special offers')}${list('Senior portraits: $99', 'Military boxes: $30')}`)).toEqual([]);
  });

  it('can have more words around the group, but only beside a row for other people', async () => {
    const rows = [['Reader 65+', '$28'], ['U.S. military, past or present', '$25'], ['Students 13 and older with school ID', '$18']];
    expect(await shownOn(table(['Regular', '$36'], ...rows))).toEqual(['military: U.S. military, past or present $25', 'seniors: Reader 65+ $28', 'students: Students 13 and older with school ID $18']);
    expect(await shownOn(table(['Yoga', '$36'], ...rows.slice(0, 2)))).toEqual([]);
  });

  it('is compared with the row of the same name', async () => {
    expect(await shownOn(table(['Day pass', '$14'], ['Annual', '$149'], ['Annual for students', '$79']))).toEqual(['students: Annual for students $79']);
    expect(await shownOn(table(['Day pass', '$14'], ['Annual', '$79'], ['Annual for students', '$79']))).toEqual([]);
  });

  it('is read in a table without table tags, and in lines', async () => {
    const pairs = ['General', '$16', 'Ages 60 and better', '$13'].map((text) => `<div>${text}</div>`).join('');
    expect(await shownOn(pairs)).toEqual(['seniors: Ages 60 and better $13']);
    expect(await shownOn(p('Adult cut $22<br>Kids $17<br>Seniors 65+ $18'))).toEqual(['seniors: Seniors 65+ $18']);
  });
});

describe('a table with more than one price in a row', () => {
  const head = ['', 'Weekday', 'Weekend'];
  it('shows all prices with what stands above them', async () => {
    expect(await shownOn(table(head, ['Adult', '$10', '$12'], ['Senior', '$8', '$9']))).toEqual(['seniors: Senior: Weekday $8, Weekend $9']);
  });
  it('shows nothing when one of them is dearer', async () => {
    expect(await shownOn(table(head, ['Adult', '$10', '$12'], ['Senior', '$8', '$14']))).toEqual([]);
  });
  it('reads the groups on top of the columns as well', async () => {
    expect(await shownOn(table(['', 'Adult', 'Student'], ['Museum', '$20', '$12'], ['Dome film', '$8', '$6']))).toEqual(['students: Student: Museum $12, Dome film $6']);
    expect(await shownOn(table(['', 'Adult', 'Student'], ['Piano', '$50', '$50'], ['Violin', '$60', '$60']))).toEqual([]);
  });
});

describe('a table that says what a group saves', () => {
  it('shows the group with its own saving', async () => {
    expect(await shownOn(table(['Who', 'You save'], ['Students', '15% off every order'], ['Teachers', '20%'])))
      .toEqual(['students: Students: 15% off every order', 'teachers: Teachers: 20%']);
  });
  it.each([
    ['everybody saves as much', table(['Who', 'You save'], ['Students', '15% off'], ['Everyone', '15% off'])],
    ['it is over', table(['Who', 'You save'], ['Students', '15% off until May 2026'], ['Nurses', '10% off ended'])],
    ['the numbers are about something else', table(['Group', 'Improvement'], ['Students', '15%'], ['Teachers', '20%'])],
    ['it is a score', table(['Score', 'Prize'], ['60+', '20% off'], ['80 and above', '30% off'])],
    ['another company gives it', table(['Shop', 'Who', 'Offer'], ['Rivalo Music', 'Students', '50% off'], ['Burger Barn', 'Seniors', '10% off'])]
  ])('shows nothing when %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
  it('finds who it is for in a column of its own', async () => {
    expect(await shownOn(table(['Program', 'Who it is for', 'What you get'], ['Warm Home Rate', 'Households that receive SNAP', '30% off delivery charges'])))
      .toEqual(['assistance: Warm Home Rate: Households that receive SNAP: 30% off delivery charges']);
    expect(await shownOn(table(['Plan', 'Price', 'Who it is for'], ['Starter', '$15 a month', 'Everyone'], ['Campus', '$9 a month', 'Students'])))
      .toEqual(['students: Campus: $9 a month (price). Students']);
    expect(await shownOn(table(['Plan', 'Price', 'Who it is for'], ['Starter', '$15 a month', 'Everyone'], ['Campus', '$15 a month', 'Students']))).toEqual([]);
  });
  it('finds who it is for in a note with a star', async () => {
    const rows = table(['Monthly', '$85'], ['Reduced monthly*', '$65']);
    expect(await shownOn(`${rows}${p('*Open to students and nurses.')}`)).toEqual(['students, medical: Reduced monthly* $65 *Open to students and nurses.']);
    for (const note of ['*Open to everyone before noon.', '*Not available to students.', '*For students until June 2026.']) expect(await shownOn(`${rows}${p(note)}`)).toEqual([]);
  });
});

/** The very example this all began with: a plan that carries the name of the group, and costs less than the ordinary one. */
describe('a plan with the name of the group', () => {
  const plans = (student, other = 'Premium', price = '$11.99/month') => `${h(1, 'Plans')}${h(3, other)}${p(price)}${h(3, 'Premium Student')}${p(student)}`;
  it('is shown when the ordinary plan is dearer', async () => {
    expect(await shownOn(plans('$5.99/month'))).toEqual(['students: Premium Student $5.99/month']);
    expect(await shownOn(plans('$5.99/month', 'Individual'))).toEqual(['students: Premium Student $5.99/month']);
  });
  it.each([
    ['as dear', plans('$11.99/month')], ['dearer', plans('$12.99/month')], ['for another time', plans('$5.99/month', 'Premium', '$60/year')], ['beside a plan for families alone', plans('$5.99/month', 'Family')]
  ])('is not shown when it is %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
  it('is compared with the ordinary plan on another page', async () => {
    const both = async (price) => (await offersOf({
      '/student': page('Lumora Student', `${h(1, 'Lumora Student')}${p('Premium Student is $5.99 a month.')}`), '/premium': page('Lumora Premium', `${h(1, 'Plans')}${p(`Premium costs ${price}.`)}`)
    }, { home: `${h(1, 'Lumora')}<a href="/student">Student</a> <a href="/premium">Premium</a>` })).map(({ said }) => said);
    expect(await both('$11.99 a month')).toEqual(['Premium Student is $5.99 a month.']);
    expect(await both('$5.99 a month')).toEqual([]);
    expect(await both('$60 a year')).toEqual([]);
  });
});

describe('rows that are written in another way', () => {
  it('can stand in one line with bars between them', async () => {
    expect(await shownOn(h(1, 'Tickets') + p('General $13 | Student $9 | 65 or older $10'))).toEqual(['students, seniors: General $13 | Student $9 | 65 or older $10']);
    expect(await shownOn(h(1, 'Tickets') + p('General $13 | Member $8 | Student $9 | Before 5 p.m. on weekdays, everyone pays $9'))).toEqual(['students: Student $9']);
    expect(await shownOn(h(1, 'Tickets') + p('General $9 | Student $9 | 65 or older $10'))).toEqual([]);
  });
  it('can have an age with a capital letter, and how little somebody earns', async () => {
    expect(await shownOn(h(1, 'Pools') + table(['Fee', 'Adult', '60 &amp; Over'], ['Daily swim', '$6', '$3']))).toEqual(['seniors: 60 & Over $3']);
    const income = (title) => shownOn(h(1, 'Fees') + table(['Individual session', '$120']) + h(3, title) + table(['People on Medicaid, or earning less than $30,000 a year', '$45'], ['Nurses, doctors and other health workers', '$85']));
    expect((await income('Reduced fees')).length).toBe(2);
  });
});

describe('a row that also names a thing', () => {
  const prices = (...rows) => shownOn(h(1, 'Prices') + p(rows.join('<br>')));
  it('is for the group when the same thing stands there dearer', async () => {
    expect(await prices('Haircut ........ $28', 'Skin fade ........ $20', 'Seniors 65+ haircut ........ $22', 'Military haircut (with ID) ........ $22'))
      .toEqual(['military: Military haircut (with ID) ........ $22', 'seniors: Seniors 65+ haircut ........ $22']);
    expect(await prices('Haircut $22', 'Skin fade $32', 'Seniors 65+ haircut $22')).toEqual([]);
  });
  it('is a thing with that name otherwise', async () => {
    expect(await prices('Desk $80', 'Student desk $50')).toEqual([]);
    expect(await prices('Portrait $200', 'Senior portrait $150')).toEqual([]);
  });
});

it('a day on which everybody comes in for nothing leaves the price of a group as it is', async () => {
  const free = (said) => shownOn(h(1, 'Admission') + p('Adults $16<br>Active military with ID free', said));
  expect(await free('Community Day is the first Wednesday of every month, when admission is free for everyone.')).toEqual(['military: Active military with ID free']);
  expect(await free('Now admission is free for everyone.')).toEqual([]);
});

it.each([
  '<dl><table></dl><tr><td>Lamps</td></tr></table>', '<table><dl><ul></table></ul></dl>', '<ul/></ul>', '<table/></table></table>', '<table><li><dd>Get 15% off when you verify.</dd></li></table>', '</ul></ol></dl></table>'
])('a page whose lists end in the wrong order is read like any other: %s', async (mixed) => {
  expect(await shownOn(h(1, 'Tickets') + mixed + table(['Adults', '$20'], ['Students with ID', '$12']))).toEqual(['students: Students with ID $12']);
});
