import { describe, expect, it } from 'vitest';
import { h, list, p, shownOn, table } from './madeUp/html.mjs';

/** In many price tables the name of the plan stands first, and a column further right says who may have it. */
describe('a table with a column that says who', () => {
  const accounts = (...rows) => shownOn(h(1, 'Checking accounts') + table(['Account', 'Monthly fee', 'To open', 'Who it is for'], ...rows));
  const USUAL = ['Everyday', '$10, or $0 with a $1,500 balance', '$25', 'Most people'];
  it('shows the plan that costs its group less, with all its prices', async () => {
    expect(await accounts(USUAL, ['Campus', '$0', '$0', 'Students 17 to 24 with proof of enrollment'], ['Heritage', '$0', '$25', 'Customers 62 and older']))
      .toEqual(['seniors: Heritage: Monthly fee $0, To open $25. Customers 62 and older', 'students: Campus: Monthly fee $0, To open $0. Students 17 to 24 with proof of enrollment']);
  });
  it('does not when the plan for everybody costs as little', async () => {
    expect(await accounts(['Everyday', '$0', '$25', 'Most people'], ['Heritage', '$0', '$25', 'Customers 62 and older'])).toEqual([]);
    expect(await accounts(USUAL, ['Heritage', '$12', '$25', 'Customers 62 and older'])).toEqual([]);
  });
  it('can have that column in the middle', async () => {
    const passes = (price) => shownOn(h(1, 'Season passes') + table(['Pass', 'Who', 'Price'], ['Hill Pass', 'Ages 23 to 64', '$719'], ['Service', 'Active military, veterans, police, fire and EMS', price], ['College', 'Full-time students of any age with a class schedule', price]));
    expect(await passes('$449')).toEqual(['military, responders: Service: $449 (price). Active military, veterans, police, fire and EMS', 'students: College: $449 (price). Full-time students of any age with a class schedule']);
    expect(await passes('$719')).toEqual([]);
  });
  it('can name what is saved in place of a price', async () => {
    const auto = (...rows) => shownOn(h(1, 'Auto discounts') + table(['Discount', 'Who can have it', 'Savings'], ['Paid in full', 'Anyone who pays six months at once', '7%'], ...rows));
    expect(await auto(['Educators', 'Teachers, principals and school librarians, working or retired', '8%'])).toEqual(['teachers: Educators: Teachers, principals and school librarians, working or retired: 8%']);
    expect(await auto(['Safe driver', 'No accidents in five years', '22%'])).toEqual([]);
  });
  it('can have words about the proof beside the group and the thing', async () => {
    const gym = (price) => shownOn(h(1, 'Memberships') + table(['', 'Per month', 'Joining fee'], ['One Gym', '$39', '$49'], ['Student, One Gym (ID each semester)', price, '$0']));
    expect(await gym('$27')).toEqual(['students: Student, One Gym (ID each semester): Per month $27, Joining fee $0']);
    expect(await gym('$45')).toEqual([]);
  });
});

describe('a card with the name of a plan', () => {
  const cards = (said, price = '$13.99 a month') => shownOn(h(1, 'Ways to watch') + h(3, 'Premium') + p(price) + h(3, 'Campus') + p(said));
  it('can say behind the price who may have it', async () => {
    const said = '$6.99 a month for everything in Premium, as long as you are enrolled at a U.S. college or university';
    expect(await cards(said)).toEqual([`students: Campus: ${said}`]);
    expect(await cards(said, '$6.99 a month')).toEqual([]);
    expect(await cards('$6.99 a month for everything in Premium, as long as you watch alone')).toEqual([]);
  });
  it('can say it in the next sentence, when somebody asks for a proof', async () => {
    const paper = (who, proof = 'A school email address is required.') => shownOn(h(1, 'Subscribe') + h(3, 'All Digital') + p('$14 a month. Every story.') + h(3, 'Classroom Digital') + p(`$4 a month. ${who} ${proof}`));
    expect(await paper('All Digital for college students and the people who teach them.')).toEqual(['students, teachers: Classroom Digital: $4 a month. All Digital for college students and the people who teach them.']);
    expect(await paper('Stories for college students and everyone else.')).toEqual([]);
  });
});

/** 'Bags that fly free' names nobody, and the list below it does. */
describe('a list of what is free and for whom', () => {
  const free = (heading, ...rows) => shownOn(h(1, 'Good to know') + h(2, heading) + list(...rows));
  it('is shown with the heading', async () => {
    expect(await free('Bags that fly free', 'Strollers', 'Up to five checked bags for active-duty U.S. military with ID')).toEqual(['military: Bags that fly free: Up to five checked bags for active-duty U.S. military with ID']);
    expect(await free('Who gets in free', 'Children under 3', 'Veterans with ID')).toEqual(['military: Who gets in free: Veterans with ID']);
  });
  it.each([
    ['Free', 'Guides for teachers'], ['Free guides', 'Teachers'], ['Who does not get in free', 'Veterans'], ['Everyone rides free', 'Veterans'], ['Who gets in free', 'Veterans until June 2026']
  ])('is not when the heading is "%s" and the row "%s"', async (heading, row) => {
    expect(await free(heading, row, 'Children under 3')).toEqual([]);
  });
});

describe('a row of a group beside the row that it is a part of', () => {
  it('is shown when it costs less, and not when it costs the same', async () => {
    const tuition = (price) => shownOn(h(1, 'Tuition') + table(['Program', 'Rate'], ['Undergraduate', '$890 per credit'], ['Graduate', '$615 per credit'], ['Graduate, working K–12 teachers', price]));
    expect(await tuition('$395 per credit')).toEqual(['teachers: Graduate, working K–12 teachers $395 per credit']);
    expect(await tuition('$615 per credit')).toEqual([]);
  });
  it.each([['Plus: $65', 1], ['Plus (one person): $65', 1], ['Plus: $40', 0], ['Plus (one person): $40', 0], ['Plus: $30', 0]])('counts also when it asks for a badge: beside "%s" %i is shown', async (plus, count) => {
    expect(await shownOn(h(1, 'Membership') + list(plus, 'Plus for teachers: $40. Bring your badge.', 'Duo (two people): $95'))).toHaveLength(count);
  });
  it('is no row when a second price stands behind it', async () => {
    expect(await shownOn(h(1, 'Tickets') + list('Student ticket: $20. Adult ticket: $18.', 'Parking: $5'))).toEqual([]);
  });
  it('can be free with an ID in one column and have nothing in the others', async () => {
    const fares = (who) => shownOn(h(1, 'Fares') + table(['Rider', 'One ride', 'Day pass'], ['Regular', '$2.00', '$5.00'], [who, 'Free with school ID', '–']));
    expect(await fares('K-12 and college students')).toEqual(['students: K-12 and college students Free with school ID']);
    expect(await fares('Children under 6')).toEqual([]);
  });
});

it('a table of plans compares them with each other, and a table of other things does not', async () => {
  const table3 = (head, price) => shownOn(h(1, 'Pricing') + table([head, 'Price', 'Who it is for'], ['Solo', '$14', 'Freelancers and hobbyists'], ['Student', price, 'Anyone enrolled in high school, college or trade school']));
  expect(await table3('Plan', '$4')).toEqual(['students: Student: $4 (price). Anyone enrolled in high school, college or trade school']);
  expect(await table3('Plan', '$14')).toEqual([]);
  expect(await table3('Extra', '$4')).toEqual([]);
});
