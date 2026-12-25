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
  'Sat with Mia',
  'Register for the SAT',
  'Buy a wed dress',
  'Mon ami: lettre',
  'Watch The Morning Show',
  'Morning run',
  'Say good morning',
  'Family evening',
  'Movie night',
  'Ask about the morning after pill',
  'Midnight snack',
  'Daily mail',
  'Buy a weekly planner for Mia',
  'Read chapter 3/4',
  'Read chapter 3/4 of the book',
  'Add 1/2 cup of sugar',
  'Book Friday the 13th tickets',
  'Watch Friday the 13th',
  "Print today's list",
  "Do Friday's homework",
  'Gym Monday-Friday',
  'Trip Jan 10-14',
  'Update the monday.com board',
  'Buy a gift for Black Friday',
  'Easter Monday brunch',
  'Ship it to 12/14 Main Street',
  'Send photos from last Friday'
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
    ['Call Ana Friday about the trip', once('2026-12-25')],
    ['Prepare the Friday report', once('2026-12-25')],
    ['Book 3pm train to Rome', once('2026-12-23', '15:00')],
    ['Take the 3pm train', once('2026-12-23', '15:00')],
    ['Buy tickets for Friday', once('2026-12-25')],
    ['Buy food for tomorrow', once('2026-12-24')],
    ['Rent is due Friday', once('2026-12-25')],
    ['Put cream on sun burns', once('2026-12-27')],
    // The day belongs to the question.
    ['Is it due today?', once('2026-12-23')],
    ['What time does the shop open on Friday?', once('2026-12-25')],
    // Only one day and one time can be kept, so the words have to say the rest.
    ['Meet Ana tomorrow 3pm to 5', once('2026-12-24', '15:00')],
    ['Swim Tuesday and Thursday', once('2026-12-29')],
    ['Meeting 5pm-6pm', once('2026-12-23', '17:00')],
    ['Meeting from 5pm to 6pm', once('2026-12-23', '17:00')]
  ])('%s', (words, schedule) => {
    expect(read(words)).toMatchObject({ title: words, schedule });
  });
});

it('keeps every letter of a long sentence', () => {
  const long = 'Ask the landlord about the heating in the small room because it has been cold there since the first week of the month and the window does not close and the neighbours say that theirs is broken as well, so we could go together';
  expect(read(long).title).toBe(long);
  expect(read(`${long} tomorrow`)).toMatchObject({ title: long, schedule: once('2026-12-24') });
});

// A key or a picture that was pasted as text, and a long divider. A pattern that tries every one of these
// letters as a beginning does not come to an end in time.
it.each(['a', '7', '-', '(', '"'])('reads 300,000 times "%s" at once', (letter) => {
  const long = letter.repeat(300_000);
  expect(read(`x ${long} x tomorrow`)).toEqual(expect.objectContaining({ title: `X ${long} x`, schedule: once('2026-12-24') }));
});
