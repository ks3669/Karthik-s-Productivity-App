import { describe, expect, it } from 'vitest';
import { MENU, offersOf, page, saidOn, shows } from './madeUp/lumora.mjs';

/**
 * Sentences that look like an offer and are none, each beside a true one that is built alike and must be shown.
 * The company is always the made-up Lumora, and the day is the first of January 2027.
 */
const PAIRS = {
  'an offer that is over, or has not begun': [
    ['Students get 50% off until December 31, 2025.', 'Students get 50% off until December 31, 2027.'],
    ['Students get 50% off until December 31, 2026.', 'Students get 50% off until January 1, 2027.'],
    ['Student discount: 50% off until December 2025.', 'Student discount: 50% off until December 2027.'],
    ['Students get 50% off through August 2024.', 'Students get 50% off through August 2027.'],
    // A year that is over ends an offer, or begins it. Where nobody can tell which, nothing is shown.
    ['Until 2019, students get 50% off.', 'Since 2019, students get 50% off.'],
    ['Students get 50% off in 2024.', 'Students get 50% off since 2024.'],
    ['Only on May 5, 2024: students get 50% off.', 'Starting May 5, 2024, students get 50% off.'],
    ['From 2019 to 2021, students get 50% off.', 'From 2019 onwards, students get 50% off.'],
    ['Since 2019 and until 2023, students get 50% off.', 'Since 2019 and until 2028, students get 50% off.'],
    ['Student discount for the 2023-24 school year: 50% off.', 'Beginning in the 2023-24 school year, students get 50% off.'],
    ['Offer valid 1/1/2024 to 3/1/2024: students get 50% off.', 'Offer valid 12/1/2026 to 3/1/2027: students get 50% off.'],
    ['Save 50% with a student plan between March 1 and March 31, 2024.', 'Save 50% with a student plan between December 1 and March 31, 2027.'],
    ['Students get 50% off only on Black Friday 2024.', 'Students get 50% off on every day of the week.'],
    ['Student discount: 15% off for the 2023-24 school year.', 'Student discount: 15% off for the 2026-27 school year.'],
    ['Students get 50% off until December 31.', 'Students get 50% off until March 31.'],
    ['Starting in 2028, students will get 50% off.', 'Starting in 2027, students will get 50% off.'],
    ['Starting March 1, 2027, students get 50% off.', 'Starting December 1, 2026, students get 50% off until May 2027.'],
    ['Soon students will get 50% off.', 'Now students get 50% off.'],
    ['From next fall, students get 50% off.', 'From today, students get 50% off.'],
    ['Until last year students get 50% off.', 'All year students get 50% off.'],
    ['This offer has expired: students get 50% off.', 'This offer is for you: students get 50% off.'],
    ['The student discount of 20% is gone.', 'The student discount of 20% is back.'],
    ['Student discount - 50% off - paused.', 'Student discount - 50% off.'],
    ['Student discount suspended: 50% off.', 'Student discount: 50% off.'],
    ['Students get 50% off every plan (program closed).', 'Students get 50% off every plan (ID needed).'],
    ['Students get 50% off every plan, a program that closed in May.', 'Students get 50% off every plan, a program that we love.'],
    ['Students once got 50% off.', 'Students always get 50% off.'],
    ['Students may soon enjoy 20% off.', 'Students may now enjoy 20% off.'],
    ['Students won\'t get 20% off after June.', 'Students will get 20% off all year.'],
    ['Students got the chance to save 20% in May.', 'Students get the chance to save 20% every day.'],
    ['Students used to pay $5.', 'Students only pay $5 instead of $9.']
  ],
  'the offer of somebody else': [
    ['Rivalo offers students 50% off Premium.', 'Lumora offers students 50% off Premium.'],
    ['Rivalo Music gives college students 50% off.', 'Lumora Music gives college students 50% off.'],
    ['Rivalo offers a student discount of 50% on its plans.', 'Yes, Lumora offers a student discount of 50% on its plans.'],
    ['Students get 50% off at Rivalo.', 'Students get 50% off at Lumora.'],
    ['As a student, you save 50% at Rivalo, but here it is pricey.', 'As a student, you save 50% at Lumora, and here it is easy.'],
    ['Rivalo Music: Students get 50% off Premium.', 'Student Discount: Students get 50% off Premium.'],
    ['Many companies offer student discounts.', 'We offer student discounts.'],
    ['Some stores offer military discounts of 10%.', 'We also offer military discounts of 10%.'],
    ['Other gyms offer seniors a 20% discount.', 'We proudly offer seniors a 20% discount.'],
    ['Our competitors offer students 20% off.', 'Our plans offer students 20% off.'],
    ['Our partner Rivalo gives military members 20% off.', 'Our team gives military members 20% off.'],
    ['Military members save 10% at our partner hotels.', 'Military members save 10% at our hotels.'],
    ['Students may get 20% off at participating retailers.', 'Students may get 20% off at all our stores.'],
    ['As a student, you could save 50% somewhere else.', 'As a student, you could save 50% on every plan.'],
    ['Students get 50% off at the other gym down the road.', 'Students get 50% off at the front desk.'],
    ['Students get 50% off the test course by Rivalo.', 'Students get 50% off the test course by Lumora.'],
    ['Students get free access at their school.', 'Students get free access with their school email.'],
    ['The Rivalo student discount is 50% off.', 'The Lumora student discount is 50% off.'],
    ['They offer students 50% off.', 'We offer students 50% off.'],
    ['Bright offers students 50% off.', 'Lumora Plus offers students 50% off.'],
    ['According to Rivalo, students get 20% off.', 'At Lumora, students get 20% off.'],
    ['Seniors get 20% off health insurance from the government.', 'Seniors get 20% off Lumora Premium from the first day.'],
    ['Ask your school about 50% off for students.', 'Ask us about 50% off for students.']
  ],
  'work, and not a price': [
    ['Registered nurses: $45/hour.', 'Registered nurses: $45/month instead of $60.'],
    ['Nurses: $38 to $45 per hour', 'Nurses: $38 per month (regular price $45)'],
    ['Nurses get $5,000 sign-on bonus.', 'Verified nurses get $5 day passes.'],
    ['Nurses receive free housing and $40 an hour.', 'Nurses receive free access and $40 off.'],
    ['Students get free meals and $20 an hour on our team.', 'Students get free meals and $20 off on our app.'],
    ['Teachers get free parking when they work with us.', 'Teachers get free access when they sign up with us.'],
    ['Teachers receive $500 per session.', 'Teachers receive $500 off.'],
    ['Teachers receive $50 per class for leading workshops.', 'Teachers receive $50 off per class.'],
    ['Student nurses earn $20 an hour.', 'Student nurses save $20 a month.'],
    ['We pay students $20 for feedback.', 'Eligible students pay $20 for a year.']
  ],
  'no lower price': [
    ['Students get 0% off.', 'Students get 10% off.'],
    ['Students enjoy 0% discount.', 'Students enjoy 20% discount.'],
    ['Students pay $5 more.', 'Students pay $5 a month, adults pay $9.'],
    ['Student tickets are $5 more than adult tickets.', 'Student tickets are $5 less than adult tickets.'],
    ['Students pay $25, everyone else pays $15.', 'Students pay $15, everyone else pays $25.'],
    ['Seniors: $12, adults: $10.', 'Seniors: $10, adults: $12.'],
    ['Senior ticket $20, adult ticket $18.', 'Senior ticket $18, adult ticket $20.'],
    ['Teachers save 50% on grading with Lumora.', 'Teachers save 50% on every plan with Lumora.'],
    ['Nurses save 20% of their shift with our software.', 'Nurses save 20% on their plan with our software.'],
    ['Seniors can save 20% by turning down the heat.', 'Seniors can save 20% by showing their ID.'],
    ['Students can save 50% by buying used textbooks.', 'Students can save 50% by verifying their status.'],
    ['Students receive $500 in credits after paying $1,000.', 'Students receive $500 off after verifying their status.'],
    ['50% off desk for students.', '50% off membership for students.'],
    ['Save $20 on the laptop for students.', 'Save $20 on the annual plan for students.'],
    ['Get 20% off when you buy for students.', 'Get 20% off when you are a student.'],
    ['Military discount: 10% off (not valid in the US)', 'Military discount: 10% off (not valid in the gift shop)'],
    ['Students pay a $50 fee.', 'Students pay a $5 ticket price, adults $9.'],
    ['Students pay $50 for each missed class.', 'Students with a valid ID pay $5 for each class.'],
    ['Students must pay $50 extra.', 'Students with a valid ID pay only $5.'],
    ['Students pay $20 and adults pay $20.', 'Students pay $10 and adults pay $20.'],
    ['Students pay 20% more than members.', 'Students pay 20% less than members.'],
    ['Students get a 20% larger plan.', 'Students get a 20% cheaper plan.'],
    ['Students get $5 in points.', 'Students get $5 off.'],
    ['Students get 5% cash back.', 'Students get 5% off.'],
    ['Classes for seniors start at $12.', 'Discounted tickets for seniors start at $12.'],
    ['Students with disabilities get extra time for free.', 'Students with a valid ID get access for free.'],
    ['Students pay from $500 to $900 per term.', 'Eligible students pay $5 per term.']
  ],
  'doubt, a plan or a warning': [
    ['We are considering offering students 20% off.', 'We are proud to offer students 20% off.'],
    ['We hope to offer seniors a 20% discount.', 'We are happy to offer seniors a 20% discount.'],
    ['Ask whether students get 20% off.', 'Good news: students get 20% off.'],
    ['If we offered students 20% off, we would go broke.', 'If you are a student, we offer 20% off.'],
    ['It is a myth that students get 20% off.', 'It is simple: students get 20% off.'],
    ['Is it true that students get 50% off.', 'It is easy: students get 50% off.'],
    ['Do students get 50% off', 'Every day, students get 50% off.'],
    ['Students get 20% off? Think again.', 'Are you a student? Get 20% off.'],
    ['Will students get 50% off? Yes, from 2024 to 2025 they did.', 'Are you a student? Yes, get 50% off.'],
    ['Scam warning: fake ads claim students get 50% off.', 'Student offer: students get 50% off.'],
    ['Beware of emails saying students get 50% off.', 'With a school email, students get 50% off.'],
    ['The senate voted to give students half-price fares.', 'We are glad to give students half-price fares.'],
    ['Few students get 50% off.', 'All students get 50% off.'],
    ['Hardly any students get 50% off.', 'Students may be eligible for 20% off.'],
    ['Students of Ridge University get 50% off.', 'Students of any university get 50% off.'],
    ['Students at the University of Ridge get 50% off.', 'Students at a university in the US get 50% off.'],
    ['Students could get 20% off one day.', 'Students could save up to 20% today.'],
    ['Let\'s give students 50% off!', 'Yes, we give students 50% off!'],
    ['Help us give students 50% off.', 'We happily give students 50% off.'],
    ['Your gift gives students 50% off.', 'Your card gives students 50% off.'],
    ['Students get 20% off if the board agrees.', 'Students get 20% off if they sign up.'],
    ['April Fools! Students get 90% off.', 'Hello! Students get 90% off.'],
    ['Students dream of 50% off.', 'Students enjoy 50% off.'],
    ['Legend has it that students get 20% off.', 'Lumora makes sure that students get 20% off.'],
    ['Students get 20% off in our dreams.', 'Students get 20% off in our stores.'],
    ['For each ticket we give a student $5.', 'With each ticket we give students $5 off.'],
    ['Students get a discount like everyone else.', 'Students get a discount on everything.']
  ],
  'people who are not the group, and savings that are no cut': [
    ['Students save 30% compared to campus bookstores.', 'Students save 30% compared to the regular price.'],
    ['Students save up to 90% compared to buying new textbooks.', 'Students save up to 90% compared with adults.'],
    ['Students save 30% more than in any campus store.', 'Students save 30% on more than 20 plans.'],
    ['Former students get 20% off.', 'Current students get 20% off.'],
    ['Students who graduated get 50% off.', 'Students who graduate get 50% off for a year.'],
    ['Students who have left school get 50% off.', 'Students who have a card get 50% off.'],
    ['Seniors (12th grade) get $20 off yearbooks.', 'Seniors (65+) get $20 off yearbooks.'],
    ['Seniors save 20% on graduation photos.', 'Seniors save 20% on all photos.'],
    ['Class of 2027: seniors save 20%.', 'Class and club members: seniors save 20%.'],
    ['Seniors get $10 off prom tickets.', 'Seniors get $10 off concert tickets.'],
    ['High school: seniors get $10 off.', 'Seniors and high school students get $10 off.'],
    ['Rivalo students get 50% off.', 'Culinary students get 50% off. We love culinary schools.'],
    // Everybody can try before they buy.
    ['Students get a free trial.', 'Students get a free year.'],
    ['Students get a 7-day free trial.', 'Students get 7 free days.'],
    ['We offer all students a free 365-day trial.', 'We offer all students a free 365-day plan.'],
    ['Students get their trial for free.', 'Students get their plan for free.'],
    ['Free trial for students.', 'Free trial for everybody, and half price for students.']
  ],
  'two sentences that only stand side by side': [
    ['Are you a student? New customers get 50% off.', 'Are you a student? Get 50% off.'],
    ['Are you a student? Our annual plan is $99 for everybody.', 'Are you a student? Enjoy our annual plan for $99 instead of $150.'],
    ['Welcome teachers! Our spring sale is on: 40% off sitewide.', 'Welcome teachers! Enjoy 40% off every plan.'],
    ['Attention seniors! All plans are 20% off for everyone.', 'Attention seniors! Save 20% on all plans.']
  ]
};

describe.each(Object.entries(PAIRS))('a sentence about %s', (_, pairs) => {
  it.each(pairs)('is not shown: %s', async (sentence) => {
    expect(await saidOn(`<p>${sentence}</p>`)).toEqual([]);
  });
  it.each(pairs.map(([, twin]) => [twin]))('but its twin is: %s', async (sentence) => {
    expect(await shows(sentence)).toBe(true);
  });
});

describe('a sentence for two groups', () => {
  it('is shown only for the one that pays less than others', async () => {
    const groupsIn = async (sentence) => (await offersOf({ '/student': `<p>${sentence}</p>` })).flatMap(({ groups }) => groups);
    expect(await groupsIn('Seniors pay $12, students pay $20, adults pay $20.')).toEqual(['seniors']);
    expect(await groupsIn('Students pay full price, but seniors get 20% off.')).toEqual(['seniors']);
    expect(await groupsIn('Students and seniors are welcome, and seniors get 20% off.')).toEqual(['seniors']);
    expect(await groupsIn('Seniors pay $12, students pay $10, adults pay $20.')).toEqual(['seniors', 'students']);
    expect(await groupsIn('Students with a teacher get 20% off.')).not.toContain('teachers');
  });
});

describe('the day', () => {
  it('is never guessed: without it, no sentence with a date is shown', async () => {
    expect(await shows('Students get 50% off until December 31, 2027.', { today: null })).toBe(false);
    expect(await shows('Students get 50% off in 2027.', { today: null })).toBe(false);
    expect(await shows('Students get 50% off every plan.', { today: null })).toBe(true);
    expect(await shows('Students get 50% off until December 31, 2027.', { today: 'soon' })).toBe(false);
  });

  it('decides whether an offer still runs', async () => {
    const until = 'Students get 50% off until June 30, 2027.';
    expect(await shows(until, { today: '2027-06-30' })).toBe(true);
    expect(await shows(until, { today: '2027-07-01' })).toBe(false);
  });

  it('is not seen in numbers that are no year', async () => {
    expect(await shows('Students save $2,024 on every plan.')).toBe(true);
    expect(await shows('Students get 50% off all 2,024 classes.')).toBe(true);
  });
});

describe('a true sentence whose neighbours say that it is not so', () => {
  const TRUE = 'Students get 50% off every plan.';
  const P = `<p>${TRUE}</p>`;
  it.each([
    ['a heading for what is over', `<h2>Expired offers</h2>${P}`, `<h2>Current offers</h2>${P}`],
    ['a heading further up', `<h2>Past promotions</h2><h3>Students</h3>${P}`, `<h2>Our promotions</h2><h3>Students</h3>${P}`],
    ['a heading that is over by the next one', `<h2>Current offers</h2><p>None today.</p><h2>Expired offers</h2>${P}`, `<h2>Expired offers</h2><p>A lamp for $5.</p><h2>Current offers</h2>${P}`],
    ['the next sentence', `<p>${TRUE} This offer ended on June 1, 2025.</p>`, `<p>${TRUE} This offer ends on June 1, 2027.</p>`],
    ['the next piece of text', `${P}<p>Offer ended December 2025.</p>`, `${P}<p>Offer ends December 2027.</p>`],
    ['a date in the small print', `${P}<p>Offer valid through 12/31/2025.</p>`, `${P}<p>Offer valid through 12/31/2027.</p>`],
    ['two words behind it', '<p>Student discount: 50% off. Sold out.</p>', '<p>Student discount: 50% off. Sign up.</p>'],
    ['who could have it once', `${P}<p>This offer was only available to students in 2024.</p>`, `${P}<p>This offer is only available to students in 2027.</p>`],
    ['what was true once', `<p>${TRUE} That was true until we closed the program.</p>`, `<p>${TRUE} That is true for all our programs.</p>`],
    ['the sentence before', `<p>This program has closed. ${TRUE}</p>`, `<p>This program has started. ${TRUE}</p>`],
    ['a myth', `<h3>Myth</h3>${P}<h3>Fact</h3><p>There is no such discount.</p>`, `<h3>Good to know</h3>${P}<h3>Fact</h3><p>It takes a minute.</p>`],
    ['the first line of a list', '<p>Discounts that ended:<br>Students: 50% off<br>Seniors: 20% off</p>', '<p>Discounts that we love:<br>Students: 50% off<br>Seniors: 20% off</p>'],
    ['the words before a list', '<p>The following do not qualify:</p><ul><li>Veterans: 20% off</li><li>Students: 50% off</li></ul>', '<p>The following all qualify:</p><ul><li>Veterans: 20% off</li><li>Students: 50% off</li></ul>'],
    ['a heading about jobs', `<h2>Join our team</h2>${P}`, `<h2>Join our club</h2>${P}`]
  ])('is not shown after %s', async (_, over, twin) => {
    expect(await saidOn(over)).toEqual([]);
    expect((await saidOn(twin)).length).toBeGreaterThan(0);
  });

  it.each([
    ['a heading with a year', `<h2>2024 student offer</h2>${P}`, `<h2>2027 student offer</h2>${P}`],
    ['a heading with a season', `<h2>Summer 2025</h2>${P}`, `<h2>Winter 2027</h2>${P}`],
    ['last year', `<h2>Last year’s deals</h2>${P}`, `<h2>This year’s deals</h2>${P}`],
    ['ideas', `<h2>Ideas we are discussing</h2>${P}`, `<h2>Plans we are proud of</h2>${P}`],
    ['a word further up', `<p><b>This promotion has ended.</b></p><p>Thank you to everyone who joined.</p>${P}`, `<p><b>This promotion has started.</b></p><p>Thank you to everyone who joined.</p>${P}`],
    ['small print further down', `${P}<p>Sign in to start.</p><p>It takes a minute.</p><p>*Offer ended 6/30/2026.</p>`, `${P}<p>Sign in to start.</p><p>It takes a minute.</p><p>*Offer ends 6/30/2027.</p>`],
    ['small print that begins with the day', `${P}<p>*Valid through June 30, 2026. Terms apply.</p>`, `${P}<p>*Valid through June 30, 2027. Terms apply.</p>`],
    ['a closed list', `${P}<p>Enrollment is now closed.</p>`, `${P}<p>Enrollment is now open.</p>`],
    ['plans that cannot be had', `${P}<p>Student plans are currently unavailable.</p>`, `${P}<p>Student plans are currently available.</p>`],
    ['a short word that ends it', `<p>${TRUE} We ended that.</p>`, `<p>${TRUE} We love that.</p>`],
    ['a year in which it was so', `<p>${TRUE} This was in 2019.</p>`, `<p>${TRUE} This began in 2019.</p>`],
    ['the age of the page', `<p>${TRUE} Oops, this page is outdated.</p>`, `<p>${TRUE} Oh, this page is new.</p>`],
    ['days that are gone', `<p>${TRUE} Those days are behind us.</p>`, `<p>${TRUE} Those days are the best.</p>`],
    ['news that it had to end', `<p>Update: we had to end our program for students.</p>${P}`, `<p>Update: we had to extend our program for students.</p>${P}`],
    ['perks of a job', `<h1>Student workers</h1>${P}`, `<h1>Student life</h1>${P}`],
    ['a no', `<p>${TRUE} No, really, they do not.</p>`, `<p>${TRUE} Yes, really, they do.</p>`],
    ['a question of a visitor', `<h3>Maria asks:</h3>${P}`, `<h3>How it works:</h3>${P}`],
    ['another company in the heading', `<h2>How we compare to Rivalo</h2><h3>Rivalo</h3>${P}`, `<h2>How our plans compare</h2><h3>Student</h3>${P}`],
    ['offers of partners', `<h2>Perks from our partners</h2>${P}`, `<h2>Perks from our team</h2>${P}`],
    ['other places', `<p>Other places with student deals:</p><ul><li>${TRUE}</li></ul>`, `<p>All places with student deals:</p><ul><li>${TRUE}</li></ul>`],
    ['work at the company', `<h1>Work for Lumora</h1>${P}`, `<h1>Plans that work for you</h1>${P}`],
    ['a list of jobs', `<h2>Jobs for students</h2>${P}`, `<h2>A plan for every job</h2>${P}`],
    ['benefits for the staff', `<h2>Benefits for our staff</h2>${P}`, `<h2>Benefits for our members</h2>${P}`],
    ['text that only fills the page', `<p>Lorem ipsum dolor sit amet.</p>${P}`, `<p>Terms apply, see below.</p>${P}`],
    ['what everybody has for nothing', '<p>Admission is free for everyone.</p><p>It is free for students.</p>', '<p>Parking is free on Sundays.</p><p>It is free for students.</p>']
  ])('is not shown with %s either', async (_, over, twin) => {
    expect(await saidOn(over)).toEqual([]);
    expect((await saidOn(twin)).length).toBeGreaterThan(0);
  });

  it.each(['Expired student discount', 'Student discount 2023', 'Student discount idea', 'Work at Lumora', 'Case study: a student discount', 'Press release', '15 stores with student discounts'])('is not shown on a page that is called: %s', async (title) => {
    expect(await offersOf({ '/student': page(title, P) })).toEqual([]);
    expect(await offersOf({ '/student': page('Lumora', `<h1>${title}</h1>${P}`) })).toEqual([]);
  });

  it.each([
    '<p>© 2019-2026 Lumora. All rights reserved.</p>', '<h2>Helping students since 1998</h2>', '<p>We have had this offer since 2019.</p>', '<p>Terms updated March 3, 2026.</p>', '<p>Rated best app of 2025.</p>', '<p>We are closed on Mondays.</p>', '<p>Offer is not valid with other discounts.</p>',
    '<p>Your plan is no longer discounted once you graduate.</p>', '<p>If your ID has expired, please renew it first.</p>', '<p>Your offer ends after four years.</p>', '<p>We do not offer a military discount.</p>', '<h2>What happens when I am no longer a student?</h2>', '<button>No, thanks</button>'
  ])('is still shown when this stands beside it: %s', async (words) => {
    expect(await saidOn(`${P}${words}`)).toEqual([TRUE]);
    expect(await saidOn(`${words}${words.startsWith('<h2>') ? '<h2>Prices</h2>' : ''}${P}`)).toEqual([TRUE]);
  });

  it('is not shown where the page says that it has no such offer', async () => {
    expect(await saidOn(`<p>We do not offer a student discount.</p><h2>Plans</h2>${P}`)).toEqual([]);
    const about = (words) => offersOf({ '/student': page('Student Discount', `<h1>Student Discount</h1><p>${words}</p><p>Save 30% on all plans.</p>`) });
    expect(await about('We do not offer one at this time.')).toEqual([]);
    expect(await about('Sorry, this program has closed.')).toEqual([]);
    expect(await about('It takes two minutes to sign up.')).toHaveLength(1);
  });
});

describe('a page that is a story, or about jobs', () => {
  const OTHERS = '<p>Students get 50% off Premium.</p>';
  const OURS = '<p>We give students 50% off Premium.</p>';

  it('gives an offer only when it names this company as the giver', async () => {
    const story = (body) => page('10 best student discounts', body);
    expect(await offersOf({ '/student': story(OTHERS) })).toEqual([]);
    expect(await offersOf({ '/student': story(OURS) })).toHaveLength(1);
    const marked = (body) => page('Students', `<script type="application/ld+json">{"@type":"NewsArticle","headline":"Discounts"}</script>${body}`);
    expect(await offersOf({ '/student': marked(OTHERS) })).toEqual([]);
    expect(await offersOf({ '/student': marked(OURS) })).toHaveLength(1);
  });

  it('is no offer either when a front page only leads to the story', async () => {
    const link = (to) => `<h1>Lumora</h1><p><a href="${to}">Students get 50% off Premium</a></p>`;
    expect(await offersOf({}, { home: link('/news/students-get-half-off') })).toEqual([]);
    expect(await offersOf({}, { home: link('/2026/11/premium') })).toEqual([]);
    expect(await offersOf({}, { home: link('/premium') })).toHaveLength(1);
  });

  it('is what a newspaper mostly has, beside its own subscriptions', async () => {
    const paper = { front: 'The Lumora Times' };
    expect(await offersOf({ '/student': '<p>Students get 50% off at the movies.</p><p>Seniors ride for half price.</p>' }, paper)).toEqual([]);
    expect(await offersOf({ '/student': '<p>Students get 50% off a digital subscription.</p>' }, paper)).toHaveLength(1);
    expect(await offersOf({ '/student': '<p>We offer students 50% off.</p>' }, paper)).toHaveLength(1);
  });

  it('is told apart from a shop that only has such a word in its title', async () => {
    const save = { '/student': '<p>Get off campus and save with your student discount.</p>' };
    expect(await offersOf(save, { front: 'Lumora: Car Sharing for Daily and Hourly Trips' })).toHaveLength(1);
    expect(await offersOf(save, { front: 'The Daily Lumora' })).toEqual([]);
  });

  it('shows nothing of a page about jobs', async () => {
    expect(await offersOf({ '/student': page('Jobs at Lumora', '<p>Students get free lunch every day.</p>') })).toEqual([]);
    expect(await offersOf({ '/student': page('Lunch at Lumora', '<p>Students get free lunch every day.</p>') })).toHaveLength(1);
  });
});

describe('text that nobody can see', () => {
  const TRUE = 'Students get 50% off every plan.';
  it.each([
    ['hidden', `<p hidden>${TRUE}</p>`],
    ['hidden with a value', `<div hidden="hidden"><p>Hello</p><p>${TRUE}</p></div>`],
    ['taken out of the page', `<div style="color:red; display : none"><div>Hello</div><p>${TRUE}</p></div>`],
    ['made invisible', `<p style='visibility:hidden'>${TRUE}</p>`],
    ['in a window that is not open', `<dialog><p>${TRUE}</p></dialog>`],
    ['a list of suggestions', `<datalist><option>${TRUE}</option></datalist>`],
    ['struck out', `<p><del>${TRUE}</del></p><p><s>${TRUE}</s></p><p><strike>${TRUE}</strike></p>`],
    ['a template in a template', `<template><template>a</template><p>${TRUE}</p></template>`],
    ['an attribute with spaces', `<p title = "a > ${TRUE} <b">x</p><a title = 'a > ${TRUE}' href="/x">Hi</a>`],
    ['in a list item that is hidden', `<ul><li hidden>Hello<ul><li>Hi</li></ul>${TRUE}</li></ul>`]
  ])('is left out when it is %s', async (_, body) => {
    expect(await saidOn(body)).toEqual([]);
  });

  it.each([
    ['a hidden part that has ended', `<div hidden><div>a</div></div><p>${TRUE}</p>`],
    ['a hidden paragraph that was never closed', `<p hidden>a<p>${TRUE}</p>`],
    ['a hidden list item that was never closed', `<ul><li hidden>a<li>${TRUE}</ul>`],
    ['a hidden part whose parent has ended', `<div><p hidden>a</div><div>${TRUE}</div>`],
    ['a hidden field', `<input type="hidden" value="a"><p>${TRUE}</p>`],
    ['an open window', `<dialog open><p>${TRUE}</p></dialog>`],
    ['words about hidden things', `<p title="hidden" style="overflow:hidden" class="hidden-xs">${TRUE}</p>`]
  ])('does not swallow what stands after or in %s', async (_, body) => {
    expect(await saidOn(body)).toEqual([TRUE]);
  });

  it('is read when the page itself moves it into view at once, as React does', async () => {
    const part = (id) => `<div hidden id="${id}"><p>${TRUE}</p></div>`;
    const orders = ['$RC("B:0","S:0")', '$RS("S:0","P:1")', '$RR("B:0","S:0",[["/a.css","b"]])'].flatMap((order) => [order, order.replace(/"/g, "'")]);
    for (const order of orders) {
      expect(await saidOn(`${part('S:0')}<script>${order}</script>`), order).toEqual([TRUE]);
      // The order for another part, or none, changes nothing.
      expect(await saidOn(`${part('S:1')}<script>${order}</script>`), order).toEqual([]);
    }
    expect(await saidOn(part('S:0'))).toEqual([]);
    // These name the part in the wrong place, or are no order of React.
    for (const other of ['$RR("S:0","B:0",[])', '$RX("B:0","S:0")', '$RC("B:0")']) expect(await saidOn(`${part('S:0')}<script>${other}</script>`), other).toEqual([]);
  });

  it('is read when the page hides all of itself until a script has run', async () => {
    const all = { text: `<html><head><title>Lumora</title></head><body style="display: none">${MENU}<p>${TRUE}</p></body></html>` };
    expect(await offersOf({ '/student': all })).toHaveLength(1);
  });

  it('leaves the old price out of a sentence', async () => {
    expect(await saidOn('<p>Students pay <s>$10</s> $5 a month.</p>')).toEqual(['Students pay $5 a month.']);
  });
});

describe('prices that are written with small raised cents', () => {
  it.each([
    ['$9<sup>99</sup>', '$9.99'], ['$9<sup>99*</sup>', '$9.99'], ['<span>$9</span> <sup>99</sup>', '$9.99'], ['$9<sup>.99</sup>', '$9.99'], ['$1,299<sup>99</sup>', '$1,299.99'], ['$9.99<sup>1</sup>', '$9.99'], ['$9<sup>1</sup>', '$9']
  ])('reads %s as %s', async (written, read) => {
    expect(await saidOn(`<p>Eligible students pay ${written} a month.</p>`)).toEqual([`Eligible students pay ${read} a month.`]);
  });
  it('reads what stands behind the cents', async () => {
    expect(await saidOn('<p>Eligible students pay $9<sup>99/mo</sup>.</p>')).toEqual(['Eligible students pay $9.99/mo.']);
  });
  it.each(['$9<span>99</span> a month', '$5<sup>12</sup> a month'])('shows no price where nobody can tell: %s', async (written) => {
    expect(await saidOn(`<p>Eligible students pay ${written}.</p>`)).toEqual([]);
  });
  it.each(['1<sup>5</sup>%', '<span>5</span><span>10</span>%'])('shows no percentage where nobody can tell: %s', async (written) => {
    expect(await saidOn(`<p>Students get ${written} off every plan.</p>`)).toEqual([]);
  });
  it('leaves the number of a footnote out', async () => {
    expect(await saidOn('<p>Students get 50% off<sup>2</sup>.</p>')).toEqual(['Students get 50% off.']);
  });
});

describe('the sentence about who may have an offer', () => {
  const termsOf = async (more) => (await offersOf({ '/student': `<p>Students get 50% off every plan.</p><p>${more}</p>` }))[0].terms;
  it.each([
    'Applicants for the internship must be enrolled students with a car.',
    'The library is open to students of Ridge University and their guests only.',
    'The scholarship program is open only to students with good grades.'
  ])('is left out when it is about something else: %s', async (sentence) => {
    expect(await termsOf(sentence)).toBeUndefined();
  });
  it.each([
    'This offer is available only to students at an accredited college.', 'The student plan is open only to enrolled students.'
  ])('is shown when it is about the offer: %s', async (sentence) => {
    expect(await termsOf(sentence)).toBe(sentence);
  });
});
