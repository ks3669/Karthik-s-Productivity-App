import { DESKTOP, NOTES, REMINDERS, open } from './account.mjs';

// Pictures of the pages for the person who builds them, with made-up work only. They go into the log as text.
const NOW = new Date('2026-12-30T08:40:00-06:00');
const SETTINGS = 'karthik_playground_settings_v1';
const one = (id, title, date, time, category, more = {}) => ({ id, title, tag: 'General', completed: false, createdAt: 1, updatedAt: 1,
  subReminders: [], category, schedule: date && { date, time, repeat: 'none' }, ...more });
const step = (title, completed = false) => ({ id: title, title, completed });
const rules = { sourceNoteId: 'rules', sourceNoteTitle: 'Grading rules' };
const lesson = { sourceNoteId: 'lesson', sourceNoteTitle: 'Kyber lesson' };
const done = { completed: true, completedAt: NOW.getTime() - 9e6 };
const reminders = [
  one('grade', 'Grade homework', '2026-12-30', '10:00', 'work', { ...rules, subReminders: [step('Open the first paper', true), step('Grade question 1'), step('Enter the points')] }),
  one('lab', 'Send lab times', '2026-12-30', '11:30', 'work'),
  one('dentist', 'Dentist', '2026-12-30', '14:00', 'health'),
  one('quiz', 'Write three quiz questions', '2026-12-30', null, 'study', lesson),
  one('food', 'Buy groceries', '2026-12-30', '17:30', 'errands'),
  one('walk', 'Walk for 20 minutes', '2026-12-30', '19:00', 'health'),
  one('print', 'Print worksheets', '2026-12-31', '09:00', 'work', { ...lesson, subReminders: [step('Check the last page'), step('Print 24 copies')] }),
  one('bill', 'Pay the electricity bill', '2026-12-31', '11:00', 'personal'),
  one('cake', 'Pick up cake', '2026-12-31', '16:00', 'errands'),
  one('dinner', 'New Year’s Eve dinner', '2026-12-31', '19:30', 'personal'),
  one('rest', 'Rest', '2027-01-01', null, 'personal'),
  one('plan', 'Plan next term', '2027-01-04', '09:00', 'work'),
  one('gym', 'Gym', '2026-12-08', '18:00', 'health', { schedule: { date: '2026-12-08', time: '18:00', repeat: 'weekly', weeklyDays: [2] } }),
  one('pass', 'Renew my passport', null, null, 'personal'), one('shelf', 'Fix the shelf', null, null, 'personal'),
  one('book', 'Read the paper on lattices', null, null, 'study'),
  ...[['Lab prep', 7, 'work'], ['Kyber slides', 7, 'study'], ['Post the scores', 11, 'work'], ['Pharmacy', 13, 'errands'], ['Final exam', 15, 'work'],
    ['Lattice notes', 17, 'study'], ['Grade finals', 18, 'work'], ['Clean the desk', 20, 'personal'], ['Gift wrap', 22, 'errands'], ['Bake cookies', 23, 'personal'],
    ['Call family', 24, 'personal'], ['Family lunch', 25, 'personal'], ['Return parcel', 27, 'errands'], ['New syllabus', 29, 'work']]
    .map(([title, day, category]) => one(title, title, `2026-12-${String(day).padStart(2, '0')}`, null, category, done))
];
const p = words => `<p>${words}</p>`;
const box = (words, checked = false) => `<li data-type="taskItem" data-checked="${checked}">${p(words)}</li>`;
const note = (id, title, html, ago) => ({ id, title, html, createdAt: NOW.getTime() - 9e8, updatedAt: NOW.getTime() - ago });
const notes = [
  note('rules', 'Grading rules', p('Read the whole answer before you give points. A wrong result with the right idea still earns most of them.') +
    p('Mark the same question on every paper, then move to the next one.') + `<ul data-type="taskList">${box('Agree on part marks', true)}${box('Grade question 1 first')}${box('Write one kind comment each')}</ul>`, 9e7),
  note('lesson', 'Kyber lesson', p('Start with two people who want one shared secret.') + p('Then show why a small error keeps the message safe.'), 2e8),
  note('trip', 'Trip to the coast', p('Leave early and take the slow road.'), 5e8)
];
const saved = { [REMINDERS]: reminders, [NOTES]: notes };
const ZONE = { timezoneId: 'America/Chicago', locale: 'en-US' };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1.5, ...ZONE };
const COMPUTER = { ...DESKTOP, viewport: { width: 1440, height: 900 }, ...ZONE };

const LOOKS = ['velvet', 'monochrome', 'classic', 'matcha', 'sandstone', 'lavender'];
const looks = (palette, mode) => ({ [SETTINGS]: { palette, homeMode: mode } });

async function rest(page, ms = 500) {
  await page.waitForTimeout(ms);
}
async function shoot(page, name) {
  const picture = (await page.screenshot({ type: 'jpeg', quality: 62, animations: 'disabled' })).toString('base64');
  for (let i = 0; i * 6000 < picture.length; i += 1) console.log(`PIC|${name}|${i}|${picture.slice(i * 6000, (i + 1) * 6000)}`);
}
/** One look after the other. A step that cannot be done is said, and the next ones go on. */
async function walk(browser, origin, screen, address, steps, more = {}) {
  const app = await open(browser, origin, screen, false, address, { saved: { ...saved, ...more }, now: NOW });
  const { page } = app;
  await rest(page, 900);
  for (const [name, act] of steps) {
    try {
      await act?.(page);
      if (!screen.isMobile) await page.mouse.move(720, 4);
      await rest(page);
      await shoot(page, name);
    } catch (error) {
      const chain = await page.locator('.leaf-place.is-top').ariaSnapshot({ timeout: 1000 }).catch(() => 'no leaf');
      const count = await page.getByRole('button', { name: /Grading rules/, includeHidden: true }).count();
      const way = await page.evaluate(() => {
        const ways = [];
        for (let at = document.querySelector('.leaf-place.is-top .opened-note'); at; at = at.parentElement) {
          ways.push(`${at.tagName}.${at.className}${at.inert ? '[INERT]' : ''}${at.getAttribute('aria-hidden') ? '[HIDDEN]' : ''}${getComputedStyle(at).visibility}`);
        }
        return ways.join(' < ');
      });
      console.log(`NOPIC-CHAIN|${name}|${count}|${way}|${chain.replaceAll('\n', ' / ')}`);
      console.log(`NOPIC|${name}|${String(error.message).split('\n').slice(0, 3).join(' / ')}`);
      await shoot(page, `${name}-stuck`).catch(() => {});
    }
  }
  await app.done().catch(error => console.log(`PAGEERROR|${address}|${String(error.message).slice(0, 900)}`));
}
/** Every transition in small steps, and a moment to look in between. */
async function film(browser, origin, screen, address, name, steps) {
  const app = await open(browser, origin, screen, false, address, { saved, now: NOW });
  const { page } = app;
  await rest(page, 1200);
  // Once before, so that every part has been loaded.
  for (const [act] of steps) {
    await act(page);
    await rest(page, 1100);
  }
  let count = 0;
  const shot = async (ms, isHeld) => {
    const picture = (await page.screenshot({ type: 'jpeg', quality: 66 })).toString('base64');
    const id = `film-${name}-${String(count++).padStart(3, '0')}-${isHeld ? 900 : ms}`;
    for (let i = 0; i * 6000 < picture.length; i += 1) console.log(`PIC|${id}|${i}|${picture.slice(i * 6000, (i + 1) * 6000)}`);
  };
  const hold = at => page.evaluate(at => {
    const all = document.getAnimations().filter(one => one.effect.getComputedTiming().endTime < 5000);
    for (const one of all) {
      one.pause();
      one.currentTime = Math.min(at, one.effect.getComputedTiming().endTime - 1);
    }
    return Math.max(0, ...all.map(one => one.effect.getComputedTiming().endTime));
  }, at);
  await shot(0, true);
  for (const [act, isBack] of steps) {
    await act(page);
    const end = Math.min(400, await hold(0));
    for (let at = isBack ? 30 : 0; at < end; at += 40) {
      await hold(at);
      await shot(40);
    }
    await page.evaluate(() => document.getAnimations().forEach(one => one.effect.getComputedTiming().endTime < 5000 && one.finish()));
    await rest(page, 600);
    await shot(0, true);
  }
  await app.done().catch(() => {});
}
const named = (page, name) => page.getByRole('button', { name }).filter({ visible: true }).first();
const go = name => page => named(page, name).click();
const tab = name => page => page.locator(`[data-place="${name}"]`).filter({ visible: true }).first().click();
const inTop = name => page => page.locator('.leaf-place.is-top').getByRole('button', { name }).first().click();
const back = page => page.locator('.leaf-place.is-top .leaf-back').click();

const inCal = page => page.locator('.leaf-place.is-top').getByRole('button', { name: 'Show in Calendar' }).click();
const SMALL = { ...PHONE, viewport: { width: 320, height: 568 } };
const LATE = { [REMINDERS]: [one('old', 'Send the invoice for the lattice workshop to the office', '2026-12-28', '15:00', 'work', { ...rules, tag: 'Urgent' }), ...reminders] };
const WALKS = {
  phone: async (browser, origin) => {
    await walk(browser, origin, PHONE, '/', [
      ['q-p-today', page => page.locator('.home-count').click()],
      ['q-p-reminder', go(/^Grade homework/)], ['q-p-calendar', inCal]
    ]);
    await walk(browser, origin, PHONE, '/#calendar', [
      ['q-p-day', page => page.locator('[data-day="2026-12-31"]').click()],
      ['q-p-day-reminder', page => page.locator('.leaf-place.is-top .row-title').first().click()],
      ['q-p-day-lit', inCal]
    ]);
    await walk(browser, origin, SMALL, '/', [
      ['q-s-today', page => page.locator('.home-count').click()], ['q-s-late', go(/^Send the invoice/)], ['q-s-calendar', inCal]
    ], LATE);
  },
  computer: async (browser, origin) => {
    await walk(browser, origin, COMPUTER, '/', [
      ['q-c-today', page => page.locator('.home-count').click()], ['q-c-reminder', go(/^Grade homework/)], ['q-c-calendar', inCal]
    ]);
    await walk(browser, origin, COMPUTER, '/', [
      ['q-d-today', page => page.locator('.home-count').click()], ['q-d-reminder', go(/^Send the invoice/)], ['q-d-calendar', inCal]
    ], { ...LATE, ...looks('velvet', 'dark') });
  },
  rest: async (browser, origin) => {
    for (const look of LOOKS) await walk(browser, origin, PHONE, '/#calendar', [
      [`q-l-${look}`, async page => { await page.locator('[data-day="2026-12-31"]').click(); await page.locator('.leaf-place.is-top .row-title').first().click(); }],
      [`q-l-${look}-lit`, inCal]
    ], looks(look, 'dark'));
  }
};

export async function takePictures(browser, origin, part) {
  const names = Object.keys(WALKS);
  const begin = Date.now();
  const name = names[(Number(String(part ?? '1').split('/')[0]) - 1) % names.length];
  await WALKS[name](browser, origin);
  console.log(`Pictures took ${Math.round((Date.now() - begin) / 1000)} s`);
}
