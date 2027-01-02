import { describe, expect, it } from 'vitest';
import { h, list, p, shownOn, table } from './madeUp/html.mjs';

/** Below 'Student discount' there can be a sale for everybody. So a saving there counts only when it cannot be one. */
describe('a saving below the heading of a group', () => {
  const below = (said, heading = 'Student discount') => shownOn(`${h(1, 'Savings')}${h(2, heading)}${p(said)}`);
  it.each([
    'Get 15% off your order when you verify with UNiDAYS.', 'Save 20% with a valid school ID.', 'Verify with SheerID for 20% off.', 'Get 10% off with proof of enrollment.',
    'Take 15% off the regular price.'
  ])('is shown with the heading when somebody has to prove it, or when it is off the regular price: %s', async (said) => {
    expect(await below(said)).toEqual([`students: Student discount: ${said}`]);
  });
  it.each([
    'Get 15% off your order.', 'Summer sale: 20% off everything.', 'Take 30% off regular price items this weekend.', 'Sign up for our newsletter and verify your email to get 10% off.', 'New customers get 20% off with a valid ID.', 'Everyone gets 20% off with a valid ID.',
    'Get 15% off when you verify with UNiDAYS until December 31, 2026.', 'You used to get 15% off when you verified with UNiDAYS.'
  ])('is not shown otherwise: %s', async (said) => {
    expect(await below(said)).toEqual([]);
  });
  it.each(['Expired student offers', 'Student discount at Rivalo Music', 'For everyone', 'Who we are'])('is not shown below the heading "%s"', async (heading) => {
    expect(await below('Get 15% off when you verify with UNiDAYS.', heading)).toEqual([]);
  });
  it('goes with its own heading, and not with one further up', async () => {
    const two = `${h(1, 'Savings')}${h(2, 'Student discount')}${p('We like students.')}${h(2, 'For everyone')}${p('Get 15% off with a valid ID.')}`;
    expect(await shownOn(two)).toEqual([]);
  });
  it('takes firms that look at papers for no other company', async () => {
    expect(await below('Students get 20% off through SheerID.')).toEqual(['students: Students get 20% off through SheerID.']);
    expect(await below('Students get 20% off at Rivalo Music.')).toEqual([]);
  });
});

describe('groups side by side, each below its own small heading', () => {
  const side = (...pairs) => h(1, 'Verified savings') + pairs.map(([head, said]) => h(3, head) + p(said)).join('');
  it('have each their own saving', async () => {
    const wanted = ['medical: Nurses: 30% off any plan.', 'students: Students: Half off any plan.'];
    expect(await shownOn(side(['Students', 'Half off any plan.'], ['Nurses', '30% off any plan.']))).toEqual(wanted);
    expect(await shownOn(`${h(1, 'More ways to save')}<div><b>Students</b><br>Half off any plan.</div><div><b>Nurses</b><br>30% off any plan.</div>`)).toEqual(wanted);
  });
  it('can have the same one', async () => {
    expect(await shownOn(side(['Students', '15% comes off each order.'], ['Teachers', 'The same 15%, whatever you teach.'])))
      .toEqual(['students: Students: 15% comes off each order.', 'teachers: Teachers: The same 15%, whatever you teach.']);
  });
  it.each([
    ['one group stands alone', side(['Students', 'Half off any plan.'], ['Our story', 'We like lamps.'])],
    ['it is a sale for all', side(['Students', 'Our spring sale: 20% off everything.'], ['Nurses', 'Our spring sale: 20% off everything.'])],
    ['nothing of it is a price', side(['Students', 'Cut study time by 30%.'], ['Teachers', 'Save 5 hours a week.'])],
    ['the headings name things', side(['Gifts for nurses', 'Mugs are 20% off.'], ['Gifts for teachers', 'Notebooks are 30% off.'])]
  ])('are not shown when %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
});

describe('a price and who may have it', () => {
  it('are shown together when one sentence follows the other', async () => {
    expect(await shownOn(`${h(1, 'Home internet')}${h(2, 'Lumora Basics')}${p('$14.95 a month. You qualify if someone in your home receives SNAP.')}`))
      .toEqual(['assistance: Lumora Basics: $14.95 a month. You qualify if someone in your home receives SNAP.']);
    expect(await shownOn(h(1, 'Passes') + h(2, 'Student membership') + p('$49 a year', 'You must be a full-time student.')))
      .toEqual(['students: Student membership: $49 a year. You must be a full-time student.']);
  });
  it.each([
    ['a flat', h(1, 'Apartments 55+') + p('One bedroom from $1,500 a month.', 'Residents must be 55 or older.')], ['a class', h(1, 'Senior yoga') + p('$12 a class', 'Open to adults 60 and older.')],
    ['a course', h(1, 'Wound care course') + p('$40 a month', 'You must be a registered nurse.')], ['help from somebody else', h(1, 'Help') + p('Our starter plan is $15 a month.') + h(3, 'You can apply for help from the state if you receive') + list('SNAP', 'Medicaid')]
  ])('prove no lower price for %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
  it('count as well when the next sentence asks for a paper', async () => {
    expect(await shownOn(`${h(1, 'Prices')}${p('Students can file with Deluxe for $15. Sign in with a .edu email to see the price.')}`)).toEqual(['students: Students can file with Deluxe for $15.']);
    expect(await shownOn(`${h(1, 'Prices')}${p('Students can file with Deluxe for $15. Sign in to see the price.')}`)).toEqual([]);
    expect(await shownOn(`${h(1, 'Apartments')}${p('Seniors pay $900 a month. Bring proof of income and a photo ID.')}`)).toEqual([]);
  });
  it('belong together when the second takes the fee away', async () => {
    expect(await shownOn(p('The application fee is $30. It is waived for veterans.'))).toEqual(['military: The application fee is $30. It is waived for veterans.']);
    for (const said of ['The application fee is $30. It is not waived for veterans.', 'The application fee is $30. It was waived for veterans in 2025.', 'The deposit is $50. It is refunded to students.']) expect(await shownOn(p(said))).toEqual([]);
  });
  it('can be the same as in the sentence before', async () => {
    expect(await shownOn(p('Police and EMS get 40% off voice lines.', 'Nurses get the same savings.'))).toEqual(['medical: Police and EMS get 40% off voice lines. Nurses get the same savings.', 'responders: Police and EMS get 40% off voice lines.']);
    expect(await shownOn(p('Adults get 20% off on Mondays.', 'Students get the same price.'))).toEqual([]);
  });
});

/** Pages of a program name the saving once, and below it those who are meant. */
describe('one saving and a list of those who may have it', () => {
  const rows = list('Nurses and doctors', 'Police officers');
  const wanted = (opens) => [`medical: ${opens} Nurses and doctors`, `responders: ${opens} Police officers`];
  it.each(['Who is eligible', 'Who can verify?', 'Eligible professions', 'Who can shop here'])('is shown below a heading like "%s"', async (who) => {
    expect(await shownOn(`${h(1, 'Hometown heroes')}${p('Hometown Heroes members get 15% off monthly dues.')}${h(2, who)}${rows}`)).toEqual(wanted(`Hometown Heroes members get 15% off monthly dues. ${who}${who.endsWith('?') ? '' : ':'}`));
  });
  it.each(['We take 10% off the nightly rate for the guests listed here.', 'We give 10% off to the people below.', 'Take 10% off with code SERVE. You can use it if you are:'])('is shown when the sentence points at it: %s', async (said) => {
    expect(await shownOn(`${h(1, 'Rates')}${p(said)}${rows}`)).toEqual(wanted(said));
  });
  it('can have small headings in place of a list', async () => {
    expect(await shownOn(`${h(1, 'Special pricing')}${p('We give 10% off to the people below.')}${h(3, 'Students')}${p('At any college')}${h(3, 'Questions?')}${p('Chat with us')}${h(1, 'Teachers')}`))
      .toEqual(['students: We give 10% off to the people below. Students']);
  });
  it('can be a sentence with the name of the program', async () => {
    expect(await shownOn(h(1, 'The Lumora Hero Plan') + p('Get Unlimited for $35 a month, a savings of $15.', 'Firefighters and paramedics qualify for the Hero Plan.'), { title: 'Hero Plan' }))
      .toEqual(['responders: Get Unlimited for $35 a month, a savings of $15. Firefighters and paramedics qualify for the Hero Plan.']);
  });
  it('takes a price alone only for people with little money', async () => {
    const at = (...who) => shownOn(`${h(1, 'Affordable internet')}${p('Approved customers pay $9.95 a month.')}${h(3, 'You can be approved if someone at home receives')}${list(...who)}`);
    expect(await at('SNAP', 'Medicaid')).toHaveLength(1);
    expect(await at('Students', 'Nurses')).toEqual([]);
  });
  it.each([
    ['the list has everybody in it', h(1, 'Rewards program') + p('Members get 10% off every order.') + h(2, 'Who can join?') + list('Students', 'Teachers', 'Everyone else')],
    ['it is a sale', h(1, 'Spring savings') + p('Take 20% off our spring sale.') + h(2, 'Who we serve') + list('Students', 'Nurses and doctors')],
    ['they are not meant', h(1, 'Hero program') + p('Members save 20% on gear.') + h(2, 'Who is not eligible') + list('Students', 'Retired military')],
    ['the sentence says no', h(1, 'Discounts') + p('10% off is not available to these groups:') + list('Students', 'Seniors')],
    ['it is over', h(1, 'Hero program') + p('Our hero program gave 20% off until May 2026.') + h(2, 'Who is eligible') + list('Firefighters', 'Nurses')],
    ['it is money for a prize', h(1, 'Scholarship program') + p('The winner saves $500 on tuition.') + h(2, 'Who is eligible') + list('Students', 'Veterans')],
    ['it is for work', h(1, 'Jobs') + p('Our staff get 20% off. You can apply if you are:') + list('A nurse', 'A paramedic')],
    ['only large groups save', h(1, 'Group rates') + p('Groups of ten save 20%. We often see these groups:') + list('Students', 'Seniors')],
    ['the list names things', h(1, 'Sale') + p('We take 20% off the following:') + list('Military jackets', 'Police scanners', 'Teacher planners')],
    ['the money goes to somebody', h(1, 'Community') + p('We give 10% of every sale to the people below.') + h(3, 'Veterans') + p('A group that builds homes.')]
  ])('is not shown when %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
});

describe('a plan with a name of its own that only some can have', () => {
  const plans = (who, price = '$68') => `${h(1, 'Memberships')}${table(['Standard', '$84'], ['Community', price])}${p(who)}`;
  it('is shown when it is cheaper, with the sentence that says who', async () => {
    expect(await shownOn(plans('The Community membership is open to students and nurses.'))).toEqual(['students, medical: Community: $68. The Community membership is open to students and nurses.']);
    expect(await shownOn(`${h(1, 'Passes')}${h(3, 'Lake Pass')}${p('$89')}${h(3, 'Heroes Pass')}${p('$69', 'Every benefit of the Lake Pass for military and police officers.')}`))
      .toEqual(['military, responders: Heroes Pass: $69. Every benefit of the Lake Pass for military and police officers.']);
  });
  it.each([
    ['it is dearer', plans('The Community membership is open to students and nurses.', '$90')], ['everybody can have it', plans('The Community membership is open to everyone.')], ['they are shut out', plans('The Community membership is not open to students.')],
    ['it is only praised', `${h(1, 'Plans')}${h(3, 'Starter')}${p('$5 a month', 'Perfect for students.')}${h(3, 'Pro')}${p('$12 a month', 'Perfect for teams.')}`],
    ['others are named as well', `${h(1, 'Plans')}${h(3, 'Starter')}${p('$5 a month', 'For students and hobbyists.')}${h(3, 'Pro')}${p('$12 a month', 'For professionals.')}`]
  ])('is not shown when %s', async (_, body) => {
    expect(await shownOn(body)).toEqual([]);
  });
});

/** At a university nearly everybody is a student, so what is free there is no lower price for students. */
describe('a place that is there for a group', () => {
  const at = (front, ...said) => shownOn(`${h(1, 'Life here')}${p(...said)}`, { front, host: `${front.toLowerCase().replace(/[^a-z]/g, '')}.example` });
  it.each([
    ['Ridge University', 'Students get free admission to all games.'], ['Ridge University', 'Students ride campus buses free with a valid ID.'], ['Ridge University', 'Enrolled students pay $250 per credit with proof of enrollment.'],
    ['Oak Senior Living', 'Seniors enjoy free meals.'], ['Apple Cart Teaching Supplies', 'Teachers get a free card.']
  ])('shows nothing of that kind: %s, %s', async (front, said) => {
    expect(await at(front, said)).toEqual([]);
    // Anywhere else the same sentence can be an offer, and it is the place alone that speaks against it.
    if (/free admission/.test(said)) expect(await at('Lumora', said)).toHaveLength(1);
  });
  it('shows a saving in numbers, and what it gives to others', async () => {
    expect(await at('Ridge University', 'Students get 20% off at the book store.')).toEqual(['students: Students get 20% off at the book store.']);
    expect(await at('Ridge University', 'Veterans get free admission to all games.')).toEqual(['military: Veterans get free admission to all games.']);
  });
  it('shows a price when others pay more', async () => {
    expect(await shownOn(table(['Adults', '$12'], ['Students', '$9']), { front: 'Ridge University', host: 'ridgeuniversity.example' })).toEqual(['students: Students $9']);
  });
});

describe('pieces of text that belong together', () => {
  it('are a saving and the sentence behind it that asks for a proof', async () => {
    const below = (...said) => shownOn(`${h(1, 'Savings')}${h(2, '65+')}<p>${said.join(' ')}</p>`);
    expect(await below('You pay half the one-way price.', 'Just show us something with your date of birth on it.')).toEqual(['seniors: 65+: You pay half the one-way price.']);
    expect(await below('You pay half the one-way price.', 'Have a good trip.')).toEqual([]);
  });
  it('are two cards side by side, each with a group and its saving', async () => {
    const cards = (...all) => h(1, 'Specials') + all.map(([who, said]) => `<div><p>${who}</p><p>${said}</p></div>`).join('');
    expect(await shownOn(cards(['SENIORS 65+ AND VETERANS', '10% off any repair.'], ['POLICE - FIRE - EMS', '$40 off any repair.'])))
      .toEqual(['responders: POLICE - FIRE - EMS: $40 off any repair.', 'seniors, military: SENIORS 65+ AND VETERANS: 10% off any repair.']);
    expect(await shownOn(cards(['SENIORS 65+ AND VETERANS', 'We like to see you.'], ['NEW FURNACE', '$500 off any furnace.']))).toEqual([]);
  });
  it('are an offer and the group that gets the same', async () => {
    const first = 'If you are 65 or older, your first visit is $99 instead of $149.';
    expect(await shownOn(h(1, 'About us') + `<p>${first} Same goes for veterans.</p>`)).toEqual([`military: ${first} Same goes for veterans.`, `seniors: ${first}`]);
    expect(await shownOn(h(1, 'About us') + '<p>Our first visit is $99. Same goes for veterans.</p>')).toEqual([]);
  });
});

describe('a saving and the list of those who get it', () => {
  it('can be lines of one piece of text', async () => {
    const lines = (said) => shownOn(`${h(1, 'Savings')}<p>${said}</p><p>✓ Nurses and doctors<br>✓ Teachers</p>`);
    expect(await lines('We take $400 off each eye for:')).toEqual(['medical: We take $400 off each eye for: Nurses and doctors', 'teachers: We take $400 off each eye for: Teachers']);
    expect(await lines('We say thank you to:')).toEqual([]);
  });
  it('can be one day for each group', async () => {
    const days = (said) => shownOn(h(1, 'Thank-you days') + p(said) + list('Monday: teachers', 'Tuesday: nurses and everyone who works in a hospital'));
    expect(await days('On your day, the $16 wash is only $8.')).toEqual(['medical: On your day, the $16 wash is only $8. Tuesday: nurses and everyone who works in a hospital', 'teachers: On your day, the $16 wash is only $8. Monday: teachers']);
    expect(await days('On your day, the $16 wash comes with a song.')).toEqual([]);
  });
  it('can name what the program itself costs', async () => {
    const license = (title, said) => shownOn(h(1, title) + p(said, 'Eligible:') + list('Students in high school or college', 'Teachers'));
    expect((await license('Academic license', 'It costs nothing and is renewed every year.')).length).toBe(2);
    expect(await license('Our guide', 'It costs nothing and is renewed every year.')).toEqual([]);
    expect(await license('Academic license', 'It costs $900 and is renewed every year.')).toEqual([]);
  });
});

describe('a sentence for more groups than one offer may have', () => {
  it('is shown for all of them', async () => {
    const said = 'Students, teachers, nurses, veterans and firefighters save 15% on every plan.';
    expect(await shownOn(h(1, 'Savings') + p(said))).toEqual([`responders: ${said}`, `students, teachers, medical, military: ${said}`].sort());
  });
});

describe('the price of a group that is the lowest of its page', () => {
  const beside = (...others) => shownOn(h(1, 'Subscribe') + p('Students and teachers: read for $1 a month.', ...others));
  it('is shown when everything else for the same time is dearer', async () => {
    expect(await beside('Everything we write, for $12 a month.')).toEqual(['students, teachers: Students and teachers: read for $1 a month.']);
  });
  it('is not shown beside something cheaper, beside nothing, or beside another kind of price', async () => {
    expect(await beside('Everything we write, for $12 a month.', 'Just the puzzles, for $1 a month.')).toEqual([]);
    expect(await beside('We like readers.')).toEqual([]);
    expect(await beside('A whole year is $90 a year.')).toEqual([]);
  });
  it('is not shown for a thing that only they rent', async () => {
    expect(await shownOn(h(1, 'Join') + p('Students get a locker for $5 a month.', 'A bench costs $40 a month.'))).toEqual([]);
  });
});

describe('a price for those who take part in a program for people with little money', () => {
  const connect = (said, ...rows) => shownOn(h(1, 'Connect Assist') + p(said) + list(...rows));
  const said = 'Get 100 Mbps internet for $14.95 a month if someone in your home takes part in, or gets help from, one of these programs:';
  it('is shown with the first of these programs', async () => {
    const ours = said.replace('takes part in, or gets help from,', 'participates in');
    expect(await connect(ours, 'SNAP (food stamps)', 'Medicaid', 'WIC')).toEqual([`assistance: ${ours} SNAP (food stamps)`]);
  });
  it('is not when the list names others, or when nobody has to take part in anything', async () => {
    const ours = said.replace('takes part in, or gets help from,', 'participates in');
    expect(await connect(ours, 'Our newsletter', 'Our loyalty club')).toEqual([]);
    expect(await connect('Get 100 Mbps internet for $14.95 a month with these extras:', 'SNAP (food stamps)', 'Medicaid')).toEqual([]);
  });
});
