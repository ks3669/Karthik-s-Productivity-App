import assert from 'node:assert/strict';

// The "Next" button on a finished repeating reminder. A reminder that fell behind must catch up
// in one press instead of coming back overdue for a day long gone, and a monthly reminder for
// the 31st must come through a shorter month still being "the 31st". The workspace is a guest
// with made-up reminders and its own clock.

/** A moment on Wednesday December 23, 2026, or on another day of that month. The device is set to UTC. */
const at = (hour, minute, day = 23) => new Date(Date.UTC(2026, 11, day, hour, minute));
const REMINDERS = 'karthik_playground_reminders_v1';

/** A finished repeating reminder, written just before the page opens so it rings no catch-up alert. */
const finished = (id, title, schedule, completedAt) => ({
  id, title, tag: 'General', completed: true, completedAt: completedAt.getTime(),
  createdAt: at(10, 10).getTime(), subReminders: [], schedule
});

const saved = () => [
  // Daily since December 1 and last ticked three days ago: today's turn is still owed.
  finished('next-vitamins', 'Vitamins', { date: '2026-12-01', time: '08:00', repeat: 'daily' }, at(8, 30, 20)),
  // Daily, saved for today and ticked today: today's turn is done.
  finished('next-stretch', 'Stretch', { date: '2026-12-23', time: '09:00', repeat: 'daily' }, at(9, 5)),
  // Every evening at 9. Last night's turn was ticked this morning at 8, so tonight's is still to come.
  finished('next-walk', 'Evening walk', { date: '2026-12-22', time: '21:00', repeat: 'daily' }, at(8, 0)),
  // Every Monday since November 2, ticked today. Today is a Wednesday.
  finished('next-review', 'Weekly review', { date: '2026-11-02', time: null, repeat: 'weekly' }, at(9, 10)),
  // The 31st of every month, done early for January.
  finished('next-rent', 'Rent', { date: '2027-01-31', time: null, repeat: 'monthly' }, at(9, 15))
];

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('next-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('next-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

export async function checkNextButton(browser, origin) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, saved()]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      left.push(url.href);
      return route.abort();
    }
    return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
  });
  const page = await context.newPage();
  await page.clock.install({ time: at(10, 15) });
  await page.goto(origin + '/#reminder');
  await page.locator('.ws-shell').waitFor();
  await page.getByLabel('New primary reminder').waitFor();
  await page.getByRole('button', { name: /^Completed/ }).click();

  const card = id => page.locator(`[data-reminder-id="${id}"]`);
  const nextButton = id => card(id).getByRole('button', { name: 'Next', exact: true });

  /** Presses Next, then waits for the card to show its new day and to be open again. */
  const pressNext = async (id, shows) => {
    await nextButton(id).click();
    await card(id).getByText(shows, { exact: true }).waitFor();
    // Only a finished reminder has a Next button.
    await nextButton(id).waitFor({ state: 'detached' });
  };

  /**
   * Waits until what is really saved for the reminder has this date and this kept day (or none),
   * and gives back when it was saved. With `savedAfter`, only a later save than that one counts.
   */
  const isSavedAs = async (id, date, keptDay, savedAfter = 0) => {
    const handle = await page.waitForFunction(([key, wantedId, wantedDate, wantedDay, after]) => {
      const found = JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wantedId);
      if (!found || found.completed || !found.schedule || found.schedule.date !== wantedDate) return false;
      if (!(found.updatedAt > after)) return false;
      const kept = found.schedule.monthDay;
      const right = wantedDay === null ? !('monthDay' in found.schedule) : Boolean(kept) && kept.day === wantedDay && kept.date === wantedDate;
      return right ? found.updatedAt : false;
    }, [REMINDERS, id, date, keptDay, savedAfter]);
    return handle.jsonValue();
  };

  // Three weeks behind: one press brings it to today's turn, which has not been done.
  await pressNext('next-vitamins', 'since 8:00 AM, daily');
  await isSavedAs('next-vitamins', '2026-12-23', null);

  // Ticked today: it moves on to tomorrow and is not shown as late.
  await pressNext('next-stretch', 'tomorrow, 9:00 AM, daily');
  await isSavedAs('next-stretch', '2026-12-24', null);

  // Last night's turn ticked this morning: one press brings tonight's turn, not tomorrow's.
  await pressNext('next-walk', '9:00 PM, daily');
  await isSavedAs('next-walk', '2026-12-23', null);

  // Seven Mondays behind: one press lands on the Monday to come, not on November 9.
  await pressNext('next-review', 'Monday, weekly');
  await isSavedAs('next-review', '2026-12-28', null);

  // The 31st lands on February's last day and the day it is meant for is kept with it.
  await pressNext('next-rent', 'Feb 28, monthly');
  const rentSavedAt = await isSavedAs('next-rent', '2027-02-28', 31);

  // Typing the same reminder again merges it into the one in the list. The merged schedule is
  // built afresh, and the kept 31st has to come through that.
  await page.waitForTimeout(20);
  const composer = page.getByLabel('New primary reminder');
  await composer.fill('Rent');
  await composer.press('Enter');
  await page.getByText(/Kept existing .Rent. \(Feb 28, 2027 · Monthly\)\./).waitFor();
  await isSavedAs('next-rent', '2027-02-28', 31, rentSavedAt);
  assert.equal(await page.getByLabel('Toggle reminder: Rent', { exact: true }).count(), 1, 'Typing Rent again adds no second card');

  // Tick February's turn and press Next again: it is back on the 31st, with nothing kept.
  // The card is drawn afresh in the finished list, so this is a click and a wait, not a check().
  await page.getByLabel('Toggle reminder: Rent', { exact: true }).click();
  await nextButton('next-rent').waitFor();
  await pressNext('next-rent', 'Mar 31, monthly');
  await isSavedAs('next-rent', '2027-03-31', null);

  assert.deepEqual(errors, [], 'Pressing Next raised no errors');
  assert.deepEqual(left, [], 'Pressing Next sent nothing off the device');
  await context.close();
  console.log('Next button: catches up in one press and keeps the 31st through a shorter month and a merge passed');
}
