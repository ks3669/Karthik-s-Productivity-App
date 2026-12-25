import { describe, expect, it } from 'vitest';
import { parseReminderDraft } from './parseReminder';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const read = (words: string) => parseReminderDraft(words, NOW);

/** These say nothing about when, so not a single letter may change. */
const STAYS = [
  '7 eggs',
  '2 tickets for Mia',
  '50 push-ups',
  '911 call back',
  '3 eggs and milk',
  '10 minutes of reading',
  '1st draft of the letter',
  '30th birthday of Anna',
  '5k run with Ben',
  '100 days without sugar',
  '2026 taxes',
  '24/7 hotline number',
  '50% off',
  '-20% coupon',
  '+1 for the party',
  '#1 priority',
  '#5 on the list',
  '#tag note',
  '.env file',
  '- laundry',
  '* laundry',
  '1. laundry',
  '1) laundry',
  '[ ] laundry',
  'Xmas presents for Mia',
  'X-ray for Tom',
  'Xavier birthday',
  'xylophone lesson',
  'XL shirt for Ben',
  'What time does the shop open?',
  'Is it done?',
  'Is it 5? ask Ben',
  'Really!',
  'Do you know the way?',
  'Do you know where the keys are',
  'Ask the ER nurse about the bill',
  'ER visit notes',
  'Dr. Um',
  'Hmm think about the plan',
  'Ah remember the milk',
  'Um 8 Uhr aufstehen',
  'Er schreibt um acht',
  'Renew the passport before it expires',
  'Water the plants before I forget',
  'Pay the bill or else',
  'Call Sam or fine is due',
  'Buy milk otherwise no breakfast',
  'Remember to breathe',
  "Don't forget the milk",
  'need to talk to Ben',
  'todo: laundry',
  'Read https://www.youtube.com/watch?v=abc123',
  'https://shop.example/?item=5&size=XL',
  'Read https://news.example/2026-12-28/today/3pm',
  'Mail to today@mail.example',
  'Read "Tomorrow, and tomorrow"',
  'Buy milk, eggs, and bread',
  'Room 204',
  'Gate 5',
  'Read pages 10-20',
  'Pay 12.50 to Tom',
  'Order 3x M8 screws (50mm)',
  'E = mc²',
  'Mia (mum) calls',
  // Words that only look like a day, a time or a rhythm.
  'Sun cream for Mia',
  'Bring sun hats',
  'Get some sun',
  'Sit in the sun',
  'Sat nav update',
  'Register for the SAT',
  'Watch The Morning Show',
  'Say good morning',
  'Movie night',
  'Ask about the morning after pill',
  'Midnight snack',
  'Buy a weekly planner for Mia',
  'Read chapter 3/4',
  'Read chapter 3/4 of the book',
  'Add 1/2 cup of sugar',
  'Book Friday the 13th tickets',
  'Watch Friday the 13th',
  'Watch a film every Friday the 13th',
  'Reduce the sugar by 1/2 cup',
  "Print today's list",
  "Do Friday's homework",
  'Put cream on sun burns',
  'Fix the sun roof',
  'Practice for the SAT',
  'SAT prep with Mia',
  'Enjoy the Sun',
  'Take 1/2',
  'Take 1/2 with food',
  'Use 1/2 of the flour',
  '1/2 pill for Mia',
  'Run 1/2 marathon',
  'Buy high noon tickets',
  'Read the daily',
  'Read Daily Mail',
  'Buy weekly planner',
  'Buy evening dress',
  'Watch Morning Show',
  'Ask about evening primrose oil',
  'Read chapters 3/4 to 7/8',
  'Buy a 5/8 inch bolt',
  'Update the monday.com board',
  'Buy a gift for Black Friday',
  'Easter Monday brunch',
  'Ship it to 12/14 Main Street',
  'Send photos from last Friday',
  'Send photos from last Friday evening',
  'Come back, but not on Friday evening'
];

describe('typed words stay as they were typed', () => {
  it.each(STAYS)('%s', (words) => {
    expect(read(words)).toMatchObject({ title: words, schedule: null, didStrip: false });
  });
});

const once = (date: string, time: string | null = null) => ({ date, time, repeat: 'none' });

describe('only the words that say when are taken out', () => {
  it.each([
    ['7 eggs tomorrow', '7 eggs', once('2026-12-24')],
    ['2 tickets for Ben tomorrow', '2 tickets for Ben', once('2026-12-24')],
    ['Buy 3 apples tomorrow at 5pm', 'Buy 3 apples', once('2026-12-24', '17:00')],
    ['12 roses for Anna tomorrow', '12 roses for Anna', once('2026-12-24')],
    ['X-ray for Tom tomorrow', 'X-ray for Tom', once('2026-12-24')],
    ['Take Mia to the ER tomorrow', 'Take Mia to the ER', once('2026-12-24')],
    ['Go to the ER at 5pm', 'Go to the ER', once('2026-12-23', '17:00')],
    ['Dr. Um at 3pm', 'Dr. Um', once('2026-12-23', '15:00')],
    ['Read https://example.com/a?b=c&d=e#f tomorrow', 'Read https://example.com/a?b=c&d=e#f', once('2026-12-24')],
    ['https://meet.example/abc?pwd=7 at 3pm', 'https://meet.example/abc?pwd=7', once('2026-12-23', '15:00')],
    ['Pay $20 by Friday', 'Pay $20', once('2026-12-25')],
    ['Flight AA100 on Friday', 'Flight AA100', once('2026-12-25')],
    ['4 chairs for the garden friday', '4 chairs for the garden', once('2026-12-25')],
    ['Room 204 at 5pm', 'Room 204', once('2026-12-23', '17:00')],
    ['Gate 5 at 6:30am', 'Gate 5', once('2026-12-24', '06:30')],
    ['Call the plumber! tomorrow', 'Call the plumber!', once('2026-12-24')],
    ['Renew the passport tomorrow before it expires', 'Renew the passport before it expires', once('2026-12-24')],
    ['Buy milk 🥛 tomorrow', 'Buy milk 🥛', once('2026-12-24')],
    ['iPhone case tomorrow', 'iPhone case', once('2026-12-24')],
    // The short names of the days, beside a time, at the end, or after "on".
    ['Dentist sat 3pm', 'Dentist', once('2026-12-26', '15:00')],
    ['Dentist Sat', 'Dentist', once('2026-12-26')],
    ['Brunch on sun', 'Brunch', once('2026-12-27')],
    ['Brunch Sun', 'Brunch', once('2026-12-27')],
    ['Brunch sun 11am', 'Brunch', once('2026-12-27', '11:00')],
    ['Fri 3pm dentist', 'Dentist', once('2026-12-25', '15:00')],
    ['Sun cream on sun', 'Sun cream', once('2026-12-27')],
    ['SAT prep sat 10am', 'SAT prep', once('2026-12-26', '10:00')],
    ['Dentist 1/5', 'Dentist', once('2027-01-05')],
    ['Read chapter 3/4 on 1/5', 'Read chapter 3/4', once('2027-01-05')],
    // Parts of the day.
    ['Walk the dog in the morning', 'Walk the dog', once('2026-12-24', '09:00')],
    ['Call Ana tomorrow evening', 'Call Ana', once('2026-12-24', '18:00')],
    ['Movie night Friday night', 'Movie night', once('2026-12-25', '19:00')],
    ['Lunch at noon with Ben', 'Lunch with Ben', once('2026-12-23', '12:00')],
    ['Watch The Morning Show tonight', 'Watch The Morning Show', once('2026-12-23', '19:00')],
    // Together, with commas and brackets, and in front.
    ['Dentist, tomorrow, 3pm', 'Dentist', once('2026-12-24', '15:00')],
    ['Dentist (tomorrow 3pm)', 'Dentist', once('2026-12-24', '15:00')],
    ['Dentist Friday, Jan 8 at 3pm', 'Dentist', once('2027-01-08', '15:00')],
    ['Dentist Jan 5th', 'Dentist', once('2027-01-05')],
    // The next 8th is a Friday, and the next 13th is none.
    ['Dentist Friday the 8th', 'Dentist', once('2027-01-08')],
    ['Dentist Mon 28th 3pm', 'Dentist', once('2026-12-28', '15:00')],
    ['Dentist Friday 5th of February', 'Dentist', once('2027-02-05')],
    ['Tomorrow call mom', 'Call mom', once('2026-12-24')],
    ['Friday: call mom', 'Call mom', once('2026-12-25')],
    ['Call Ana tomorrow about the trip', 'Call Ana about the trip', once('2026-12-24')],
    ['Call Ana on Friday about the trip', 'Call Ana about the trip', once('2026-12-25')],
    ['Call Ana the day after tomorrow', 'Call Ana', once('2026-12-25')],
    ['Dentist day after tomorrow', 'Dentist', once('2026-12-25')],
    ['Dentist Mon. 3pm', 'Dentist', once('2026-12-28', '15:00')],
    ['Call mom Monday.', 'Call mom.', once('2026-12-28')],
    ['Buy milk (tomorrow, 2 liters)', 'Buy milk (2 liters)', once('2026-12-24')],
    ['Call Ben [tomorrow]', 'Call Ben', once('2026-12-24')],
    ['Get milk tomorrow and 2 eggs', 'Get milk and 2 eggs', once('2026-12-24')],
    ['Buy a 5" pipe tomorrow, and a 3" one', 'Buy a 5" pipe, and a 3" one', once('2026-12-24')],
    // A letter out of a printed page. It has no capital one.
    ['ﬁnish the essay tomorrow', 'ﬁnish the essay', once('2026-12-24')],
    ['Remind me to call mom at 5pm', 'Call mom', once('2026-12-23', '17:00')],
    ['remind me tomorrow to call mom', 'Call mom', once('2026-12-24')],
    ['Remind me Friday at 3pm to call mom', 'Call mom', once('2026-12-25', '15:00')],
    ['Remind me Friday about the car', 'The car', once('2026-12-25')],
    ['Dentist Jan 10 - 3pm', 'Dentist', once('2027-01-10', '15:00')],
    ['Send it by evening to mom', 'Send it to mom', once('2026-12-23', '18:00')],
    // "By" and "on" can go with the verb. Then they stay, and the day with them.
    ['Stop by tomorrow', 'Stop by tomorrow', once('2026-12-24')],
    ['Turn the heating on tomorrow', 'Turn the heating on tomorrow', once('2026-12-24')],
    ['Turn the heating on Friday', 'Turn the heating on Friday', once('2026-12-25')],
    ['Turn in the essay on Friday', 'Turn in the essay', once('2026-12-25')],
    // The one that counts leaves, and the other word stays.
    ['Take 1/2 daily', 'Take 1/2', { date: null, time: null, repeat: 'daily' }],
    ['Take 1/2 tomorrow', 'Take 1/2', once('2026-12-24')],
    ['Take 1/2 every day at 8am', 'Take 1/2', { date: '2026-12-24', time: '08:00', repeat: 'daily' }],
    ['Take 1/2 at 11am', 'Take 1/2', once('2026-12-23', '11:00')],
    ['Dentist 1/2 at 3pm', 'Dentist 1/2', once('2027-01-02', '15:00')],
    ['Get some sun at 3pm', 'Get some sun', once('2026-12-23', '15:00')],
    ['Call mom sun every week', 'Call mom', { date: '2026-12-27', time: null, repeat: 'weekly' }],
    ['Meeting 3-4pm tomorrow', 'Meeting 3-4pm', once('2026-12-24', '15:00')],
    ['Shift Mon 9am-5pm', 'Shift 9am-5pm', once('2026-12-28', '09:00')]
  ])('%s', (words, title, schedule) => {
    expect(read(words)).toMatchObject({ title, schedule });
  });

  it.each([
    ['Take 2 pills every day at 8am', 'Take 2 pills', { date: '2026-12-24', time: '08:00', repeat: 'daily' }],
    ['Take 2 pills every morning', 'Take 2 pills', { date: '2026-12-24', time: '09:00', repeat: 'daily' }],
    ['Take vitamins daily', 'Take vitamins', { date: null, time: null, repeat: 'daily' }],
    ['Swim every Tuesday and Thursday', 'Swim', { date: '2026-12-24', time: null, repeat: 'weekly', weeklyDays: [2, 4] }],
    ['Gym on weekdays', 'Gym', { date: null, time: null, repeat: 'weekdays' }],
    // Several days, with whatever stands between them.
    ['Gym every mon wed fri', 'Gym', { date: '2026-12-23', time: null, repeat: 'weekly', weeklyDays: [1, 3, 5] }],
    ['Gym every mon wed fri 6am', 'Gym', { date: '2026-12-25', time: '06:00', repeat: 'weekly', weeklyDays: [1, 3, 5] }],
    ['Gym every Mon/Wed/Fri 6am', 'Gym', { date: '2026-12-25', time: '06:00', repeat: 'weekly', weeklyDays: [1, 3, 5] }],
    ['Gym every Mon, Wed, and Fri', 'Gym', { date: '2026-12-23', time: null, repeat: 'weekly', weeklyDays: [1, 3, 5] }],
    ['Gym every tue thu', 'Gym', { date: '2026-12-24', time: null, repeat: 'weekly', weeklyDays: [2, 4] }],
    ['Gym every monday wednesday', 'Gym', { date: '2026-12-23', time: null, repeat: 'weekly', weeklyDays: [1, 3] }],
    ['Gym every Mon-Thu', 'Gym', { date: '2026-12-23', time: null, repeat: 'weekly', weeklyDays: [1, 2, 3, 4] }],
    ['Standup every Mon-Fri 9am', 'Standup', { date: '2026-12-24', time: '09:00', repeat: 'weekdays' }],
    ['Every Friday SAT prep with Mia', 'Every Friday SAT prep with Mia', { date: '2026-12-25', time: null, repeat: 'weekly', weeklyDays: [5] }],
    ['Pay rent due 1/2 every month', 'Pay rent', { date: '2027-01-02', time: null, repeat: 'monthly' }],
    ['Every Friday sun cream for Mia', 'Every Friday sun cream for Mia', { date: '2026-12-25', time: null, repeat: 'weekly', weeklyDays: [5] }],
    ['Standup every Monday to Friday', 'Standup', { date: null, time: null, repeat: 'weekdays' }],
    // It begins on one of its days.
    ['Swim every Monday from Jan 5', 'Swim from Jan 5', { date: '2027-01-11', time: null, repeat: 'weekly', weeklyDays: [1] }],
    ['Swim every Monday until Jan 5', 'Swim until Jan 5', { date: '2026-12-28', time: null, repeat: 'weekly', weeklyDays: [1] }],
    ['Take meds every morning and evening', 'Take meds every morning and evening', { date: '2026-12-24', time: '09:00', repeat: 'daily' }],
    // Without a day it begins today. Without a first day it would never ring.
    ['Clean the kitchen every week', 'Clean the kitchen', { date: '2026-12-23', time: null, repeat: 'weekly' }],
    ['Clean the kitchen weekly', 'Clean the kitchen', { date: '2026-12-23', time: null, repeat: 'weekly' }],
    ['Renew the insurance every year', 'Renew the insurance', { date: '2026-12-23', time: null, repeat: 'yearly' }]
  ])('%s', (words, title, schedule) => {
    expect(read(words)).toMatchObject({ title, schedule });
  });
});

describe('a day in the middle of other words counts, and stays there', () => {
  it.each([
    ['Watch Freaky Friday', once('2026-12-25')],
    ['Listen to Blue Monday', once('2026-12-28')],
    ['Call Ana Friday about the trip', once('2026-12-25')],
    ['Prepare the Friday report', once('2026-12-25')],
    ['Book 3pm train to Rome', once('2026-12-23', '15:00')],
    ['Take the 3pm train', once('2026-12-23', '15:00')],
    ['Buy tickets for Friday', once('2026-12-25')],
    ['Buy food for tomorrow', once('2026-12-24')],
    ['Rent is due Friday', once('2026-12-25')],
    // A day that is not understood is an alert that never comes, so the short names count like the long ones.
    ['Dentist fri about the tooth', once('2026-12-25')],
    ['Lunch thu with Ana', once('2026-12-24')],
    ['wed call mom', once('2026-12-30')],
    ['Sat with Mia', once('2026-12-26')],
    ['Book a wed slot', once('2026-12-30')],
    ['Buy a wed dress', once('2026-12-30')],
    ['Mon ami: lettre', once('2026-12-28')],
    ['Book a table for fri', once('2026-12-25')],
    ['Book a table for noon', once('2026-12-23', '12:00')],
    ['Noon meeting with Ben', once('2026-12-23', '12:00')],
    ['Call mom 1/5 about the car', once('2027-01-05')],
    ['Book a table for 1/5', once('2027-01-05')],
    ['Call mom at Monday', once('2026-12-28')],
    // Also an ordinary word: it counts at the end, but it does not leave.
    ['Call mom sun', once('2026-12-27')],
    ['Call mom evening', once('2026-12-23', '18:00')],
    ['Family evening', once('2026-12-23', '18:00')],
    ['Dentist 1/3', once('2027-01-03')],
    ['Flight 1/2 to Rome', once('2027-01-02')],
    ['1/4 dentist with Mia', once('2027-01-04')],
    ['Sun call mom', once('2026-12-27')],
    ['Book sun brunch', once('2026-12-27')],
    // They say when as well, and they are the name of what there is to do.
    ['Evening pills', once('2026-12-23', '18:00')],
    ['Take evening pills', once('2026-12-23', '18:00')],
    ['Morning run', once('2026-12-24', '09:00')],
    // Capital letters in the middle of a sentence are a name.
    ['Watch The Day After Tomorrow', once('2026-12-25')],
    ['Watch Tomorrow Never Dies', once('2026-12-24')],
    // The day belongs to the question.
    ['Is it due today?', once('2026-12-23')],
    ['What time does the shop open on Friday?', once('2026-12-25')],
    // Only one day and one time can be kept, so the words have to say the rest.
    ['Meet Ana tomorrow 3pm to 5', once('2026-12-24', '15:00')],
    ['Swim Tuesday and Thursday', once('2026-12-29')],
    ['Meeting 5pm-6pm', once('2026-12-23', '17:00')],
    ['Meeting from 5pm to 6pm', once('2026-12-23', '17:00')],
    ['Shift mon tue wed 9am', once('2026-12-28', '09:00')],
    ['Gym mon tue 3pm', once('2026-12-28', '15:00')],
    ['Gym Mon/Wed/Fri 6am', once('2026-12-28', '06:00')],
    ['Gym Monday-Friday', once('2026-12-28')],
    ['Trip Jan 10-14', once('2027-01-10')],
    ['Trip Jan 10 - 14', once('2027-01-10')],
    ['Trip 1/10-1/14', once('2027-01-10')],
    ['Bring lunch Mon-Fri', once('2026-12-28')],
    ['Trip fri sat sun', once('2026-12-25')],
    ['Call mom sat sun', once('2026-12-26')],
    ['Dentist fri or sat 3pm', once('2026-12-25', '15:00')],
    ['Call Ben today/tomorrow', once('2026-12-23')],
    ['Take meds 8am/8pm', once('2026-12-24', '08:00')],
    ['Party Dec 31 Jan 1', once('2026-12-31')],
    // The time that stands beside the day belongs to it.
    ['Lecture mon 9am wed 11am', once('2026-12-28', '09:00')],
    ['Lecture mon 9am, lab on thu 11am', once('2026-12-24', '11:00')]
  ])('%s', (words, schedule) => {
    expect(read(words)).toMatchObject({ title: words, schedule });
  });
});

describe('"before Friday" is a border, and the title has to say so', () => {
  it.each([
    ['Submit the report before Friday', 'Submit the report before Friday', once('2026-12-25')],
    ['Submit the report before 5pm', 'Submit the report before 5pm', once('2026-12-23', '17:00')],
    ['Submit the report before Friday 5pm', 'Submit the report before Friday 5pm', once('2026-12-25', '17:00')],
    ['Report due before Jan 5th', 'Report due before Jan 5th', once('2027-01-05')],
    // The day itself is said by the schedule.
    ['Submit the report tomorrow before 5pm', 'Submit the report before 5pm', once('2026-12-24', '17:00')],
    ['Take pills every day before 8am', 'Take pills before 8am', { date: '2026-12-24', time: '08:00', repeat: 'daily' }],
    // The alert comes on the day that is meant for it.
    ['Buy the gift tomorrow, before Friday', 'Buy the gift, before Friday', once('2026-12-24')],
    ['Before Friday: buy the gift tomorrow', 'Before Friday: buy the gift', once('2026-12-24')],
    // By Friday includes Friday.
    ['Submit the report by Friday', 'Submit the report', once('2026-12-25')]
  ])('%s', (words, title, schedule) => {
    expect(read(words)).toMatchObject({ title, schedule });
  });
});

describe('a day that is left out is not the day', () => {
  it.each([
    ['Gym every weekday except Friday', { date: null, time: null, repeat: 'weekdays' }],
    ['Gym every day except on Sundays', { date: null, time: null, repeat: 'daily' }],
    ['Gym every day but Sunday', { date: null, time: null, repeat: 'daily' }],
    ['Gym daily at 8am except Sunday', { date: '2026-12-24', time: '08:00', repeat: 'daily' }],
    ['Call mom not at 3pm but at 5pm', once('2026-12-23', '17:00')],
    ['Call mom on Friday, not tomorrow', once('2026-12-25')],
    ['Open the gift not before Friday', once('2026-12-25')]
  ])('%s', (words, schedule) => {
    expect(read(words)).toMatchObject({ title: words, schedule });
  });
});

describe('a word like "daily" says how often, or it belongs to a thing', () => {
  const daily = (time: string | null = null) => ({ time, repeat: 'daily' });
  it.each([
    ['Take meds daily with food', 'Take meds daily with food', daily()],
    ['Read daily for 20 minutes', 'Read daily for 20 minutes', daily()],
    ['Daily: vitamins', 'Vitamins', daily()],
    ['Take pills daily 8am', 'Take pills', daily('08:00')],
    ['Daily standup 9am', 'Daily standup', daily('09:00')],
    ['Daily evening walk', 'Daily evening walk', daily('18:00')],
    ['Take daily vitamins', 'Take daily vitamins', daily()],
    ['Daily mail', 'Daily mail', daily()],
    ['Weekly review', 'Weekly review', { date: '2026-12-23', time: null, repeat: 'weekly' }],
    ['Write weekly report every Friday', 'Write weekly report', { date: '2026-12-25', time: null, repeat: 'weekly', weeklyDays: [5] }],
    ['Weekly review Friday', 'Weekly review', { date: '2026-12-25', time: null, repeat: 'weekly' }],
    ['Pay rent monthly yearly', 'Pay rent monthly yearly', { repeat: 'monthly' }],
    ['Evening pills tomorrow', 'Evening pills', once('2026-12-24', '18:00')],
    ['Send weekly report Friday 5pm', 'Send weekly report', { date: '2026-12-25', time: '17:00', repeat: 'weekly' }],
    ['Send the weekly report on Friday', 'Send the weekly report', once('2026-12-25')],
    ['Buy a weekly planner tomorrow', 'Buy a weekly planner', once('2026-12-24')]
  ])('%s', (words, title, schedule) => {
    expect(read(words)).toMatchObject({ title, schedule });
  });
});

describe('5,000 made-up sentences', () => {
  /** What nobody could take for a day. */
  const PLAIN = 'call|mom|buy|7|eggs|Ben|report|2|tickets|garden|the|new|(blue)|x|50%|ER|um|or|and|for|https://a.example/fri?b=1|#5|really!'.split('|');
  const day = (weekday: number) => ({ weekday });
  const WHEN: Record<string, { weekday?: number; date?: string; time?: string; repeat?: string }> = {
    mon: day(1), Tue: day(2), wed: day(3), Thursday: day(4), 'on fri': day(5), Sat: day(6), Sunday: day(0), 'next Monday': day(1),
    tomorrow: { date: '2026-12-24' }, today: { date: '2026-12-23' }, 'Jan 5': { date: '2027-01-05' }, 'on 1/9': { date: '2027-01-09' },
    '8am': { time: '08:00' }, 'at 3pm': { time: '15:00' }, '7:30pm': { time: '19:30' }, noon: { time: '12:00' }, tonight: { date: '2026-12-23' },
    'every day': { repeat: 'daily' }, daily: { repeat: 'daily' }, monthly: { repeat: 'monthly' }, 'every mon wed': { repeat: 'weekly' }, 'every Tue/Thu': { repeat: 'weekly' }
  };
  /** Always the same numbers, so that a red sentence stays red. */
  let seed = 7;
  const upTo = (most: number) => (seed = (seed * 48_271) % 2_147_483_647) % most;
  const pick = (from: readonly string[], count: number) => {
    const left = [...from];
    return Array.from({ length: count }, () => left.splice(upTo(left.length), 1)[0]);
  };
  const weekdayOf = (date: string) => new Date(`${date}T12:00`).getDay();

  it('lose no word that does not count, and get no day and no time that nobody named', () => {
    const wrong: string[] = [];
    for (let i = 0; i < 5000; i++) {
      const chosen = [...pick(PLAIN, 1 + upTo(4)), ...pick(Object.keys(WHEN), upTo(4))];
      const said = pick(chosen, chosen.length);
      const typed = said.reduce((words, part) => words + (upTo(5) ? ' ' : ', ') + part);
      const { title, schedule } = read(typed);

      // The title is the typed words in their order, without some of the phrases.
      let rest = ` ${title.toLowerCase().replace(/[\s,]+/g, ' ')} `;
      const gone: string[] = [];
      for (const part of said) {
        const place = rest.indexOf(` ${part.toLowerCase()} `);
        if (place === 0) rest = rest.slice(part.length + 1);
        else gone.push(part);
      }
      const days = said.flatMap((part) => (WHEN[part]?.date ?? WHEN[part]?.weekday) ?? []);
      const times = said.flatMap((part) => WHEN[part]?.time ?? []);
      const isSaid = (part: string) => {
        const { weekday, date, time, repeat } = WHEN[part] ?? {};
        if (repeat) return schedule?.repeat === repeat;
        if (time) return schedule?.time === time;
        if (date) return schedule?.date === date;
        return weekday !== undefined && (schedule?.weeklyDays?.includes(weekday) || (!!schedule?.date && weekdayOf(schedule.date) === weekday));
      };
      const hasDay = !schedule?.date || schedule.repeat !== 'none' || days.length === 0 ||
        days.some((named) => named === schedule.date || named === weekdayOf(schedule.date!));
      const isBegin = !schedule?.weeklyDays || !schedule.date || schedule.weeklyDays.includes(weekdayOf(schedule.date));
      const isRight = rest.trim() === '' && gone.every(isSaid) && hasDay && isBegin &&
        (!schedule?.time || times.length === 0 || times.includes(schedule.time)) &&
        // What was named has to be understood. Every day is also on a Wednesday.
        (days.length === 0 || !!schedule?.date || schedule?.repeat === 'daily') && (times.length === 0 || !!schedule?.time);
      if (!isRight) wrong.push(`${typed}  =>  ${title}  ${JSON.stringify(schedule)}`);
    }
    expect(wrong).toEqual([]);
  });
});

it('keeps every letter of a long sentence', () => {
  const long = 'Ask the landlord about the heating in the small room because it has been cold there since the first week of the month and the window does not close and the neighbours say that theirs is broken as well, so we could go together';
  expect(read(long).title).toBe(long);
  expect(read(`${long} tomorrow`)).toMatchObject({ title: long, schedule: once('2026-12-24') });
});

// A pasted column of a table. When each of them is compared with all others, the page stands still.
it.each(['Jan 5 ', '1/2 ', '8am, ', 'every mon ', 'tomorrow x '])('reads 20,000 times "%s" at once', (day) => {
  expect(read(day.repeat(20_000)).schedule).not.toBeNull();
}, 3_000);

// A key or a picture that was pasted as text, and a long divider. A pattern that tries every one of these
// letters as a beginning does not come to an end in time.
it.each(['a', '7', '-', '(', '"'])('reads 300,000 times "%s" at once', (letter) => {
  const long = letter.repeat(300_000);
  expect(read(`x ${long} x tomorrow`)).toEqual(expect.objectContaining({ title: `X ${long} x`, schedule: once('2026-12-24') }));
});
