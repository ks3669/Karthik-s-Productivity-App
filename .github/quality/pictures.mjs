import { NOTES, REMINDERS, open } from './account.mjs';
import { settled } from './leaves.mjs';

// Temporary: real pictures of the new line, written into the log. Goes out again before this is merged.
const NOW = Date.UTC(2026, 11, 30, 19, 4);
const COMPUTER = { viewport: { width: 1440, height: 900 }, timezoneId: 'UTC' };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'UTC', deviceScaleFactor: 2 };
const one = (id, title, date = null, time = null, tag = 'General') => ({ id, title, tag, completed: false, createdAt: NOW - 60_000, subReminders: [], schedule: { date, time, repeat: 'none' } });
const reminders = [one('r', 'Send the invoice', '2026-12-30', null, 'Urgent'), one('l', 'Family lunch', '2027-01-01', '12:30'), one('d', 'Dentist check-up', '2027-01-01', '15:00'),
  one('g', 'Gym', '2026-12-31', '18:00'), one('b', 'Buy a birthday present', '2026-12-31'), one('p', 'Pay the electricity bill', '2027-01-04'), one('c', 'Dentist insurance card')];
const LONG = 'Think about taking the context outside of the window, and what that means for the chapter on memory, the drawing on page four and the talk with Anna on Thursday';

export async function takePictures(browser, origin) {
  const say = (name, buffer) => {
    const text = buffer.toString('base64');
    for (let at = 0; at * 6000 < text.length; at += 1) console.log(`PIC|${name}|${at}|${text.slice(at * 6000, (at + 1) * 6000)}`);
  };
  const jobs = [];
  for (const [device, screen] of [['computer', COMPUTER], ['phone', PHONE]]) for (const [look, palette, backdrop, homeMode] of [
    ['picture-light', 'velvet', 'picture', 'light'], ['picture-dark', 'velvet', 'picture', 'dark'], ['plain-light', 'velvet', 'plain', 'light'], ['plain-dark', 'velvet', 'plain', 'dark']
  ]) jobs.push(async () => {
    const app = await open(browser, origin, screen, false, '/#home', { now: NOW, saved: { [REMINDERS]: reminders, [NOTES]: [], karthik_playground_settings_v1: { palette, backdrop, homeMode } } });
    const { page } = app;
    const shot = async name => {
      await settled(page);
      await page.waitForTimeout(250);
      say(`${device}-${look}-${name}`, await page.screenshot({ type: 'jpeg', quality: 72 }));
    };
    const line = page.locator('.home .universal-search-input');
    const type = async words => {
      await line.click();
      await line.fill(words);
      await page.locator('.home .found-group, .home .found-question').first().waitFor();
    };
    await page.locator('.home-start').waitFor();
    if (backdrop === 'picture') await page.locator('.sea-hills').waitFor();
    if (device === 'computer') await page.locator('.home .universal-search-hint').waitFor();
    await shot('home');
    if (!look.endsWith('light') && backdrop === 'plain') return app.done();
    await type('dentist friday 3pm');
    await shot('add');
    await type('dentist jan 38 3pm');
    await shot('day');
    await type('call the bank friday 3:80');
    await shot('time');
    if (look === 'plain-light' || look === 'picture-dark') {
      await type('friday');
      await shot('friday');
      await type('insurance');
      await shot('found');
      await line.fill('');
      await line.evaluate(field => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', 'Chapter 1: Lattices\n' + Array.from({ length: 4999 }, (_, at) => `Line ${at + 2}`).join('\n'));
        field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      });
      await page.locator('.home .universal-result-btn').first().waitFor();
      await shot('lines');
      await page.getByRole('button', { name: 'Make 5,000 reminders' }).click();
      await shot('sure');
    }
    await app.done();
    // The focus page with a long reminder.
    const focus = await open(browser, origin, screen, false, '/#home', { now: NOW, saved: { [REMINDERS]: [one('x', LONG, '2026-12-30')], [NOTES]: [], karthik_playground_settings_v1: { palette, backdrop, homeMode } } });
    await focus.page.locator('.home-start').click();
    await focus.page.locator('.start-page').waitFor();
    const shoot = async name => {
      await settled(focus.page);
      await focus.page.waitForTimeout(250);
      say(`${device}-${look}-${name}`, await focus.page.screenshot({ type: 'jpeg', quality: 72 }));
    };
    await shoot('focus');
    await focus.page.getByRole('button', { name: 'Add time', exact: true }).click();
    await shoot('focus-time');
    await focus.done();
  });
  jobs.push(async () => {
    const app = await open(browser, origin, COMPUTER, false, '/#home', { now: NOW, saved: { [REMINDERS]: reminders, [NOTES]: [], karthik_playground_settings_v1: { palette: 'velvet', backdrop: 'plain', homeMode: 'light' } } });
    await app.page.locator('.ws-sidebar').hover();
    await settled(app.page);
    await app.page.waitForTimeout(600);
    say('computer-menu', await app.page.screenshot({ type: 'jpeg', quality: 80, clip: { x: 0, y: 0, width: 520, height: 420 } }));
    await app.done();
  });
  for (const [device, screen] of [['computer', COMPUTER], ['phone', PHONE], ['short', { ...PHONE, viewport: { width: 390, height: 664 } }]]) for (const homeMode of ['light', 'dark']) jobs.push(async () => {
    const app = await open(browser, origin, screen, true, '/#home', { now: NOW, called: 'Karthik', saved: { [REMINDERS]: reminders, [NOTES]: [], karthik_playground_settings_v1: { palette: 'velvet', backdrop: 'picture', homeMode } } });
    await app.page.emulateMedia({ colorScheme: homeMode });
    await app.page.getByText('Good evening, Karthik').waitFor();
    await app.page.locator('.home-start').waitFor();
    await settled(app.page);
    await app.page.waitForTimeout(400);
    say(`mine-${device}-${homeMode}`, await app.page.screenshot({ type: 'jpeg', quality: 78 }));
    await app.done();
  });
  const waiting = [...jobs];
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (waiting.length) await waiting.shift()().catch(error => console.error('PICTURE FAILED', error.message));
  }));
}
