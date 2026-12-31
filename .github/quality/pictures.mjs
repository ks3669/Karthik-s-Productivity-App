import { NOTES, REMINDERS, open } from './account.mjs';
import { settled } from './leaves.mjs';

// Temporary: real pictures of Home, written into the log. Goes out again before this is merged.
const EVENING = Date.UTC(2026, 11, 30, 19, 4);
const one = (id, title, date = null, time = null, tag = 'General') => ({ id, title, tag, completed: false, createdAt: EVENING - 60_000, subReminders: [], schedule: { date, time, repeat: 'none' } });
const reminders = [one('r', 'Send the invoice', '2026-12-30', null, 'Urgent'), one('l', 'Family lunch', '2027-01-01', '12:30')];
const screen = (width, height) => ({ viewport: { width, height }, timezoneId: 'UTC', ...(width < 960 && { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }) });

export async function takePictures(browser, origin) {
  const say = (name, buffer) => {
    const text = buffer.toString('base64');
    for (let at = 0; at * 6000 < text.length; at += 1) console.log(`PIC|${name}|${at}|${text.slice(at * 6000, (at + 1) * 6000)}`);
  };
  const jobs = [];
  for (const [width, height, signedIn, called] of [
    [390, 844, true, 'Karthik'], [390, 844, false], [390, 664, true, 'Karthik'], [360, 640, false], [320, 568, false], [430, 932, true, 'Karthik'], [768, 1024, true, 'Karthik'],
    [1440, 900, true, 'Karthik'], [1366, 768, true, 'Karthik'], [1366, 650, true, 'Karthik'], [1920, 1080, false]
  ]) for (const [look, backdrop, homeMode] of [['light', 'picture', 'light'], ['dark', 'picture', 'dark'], ['plain', 'plain', 'light']]) jobs.push(async () => {
    const name = `${width}x${height}-${signedIn ? 'in' : 'guest'}-${look}`;
    const app = await open(browser, origin, screen(width, height), signedIn, '/#home', { now: EVENING, called, saved: { [REMINDERS]: reminders, [NOTES]: [], karthik_playground_settings_v1: { palette: 'velvet', backdrop, homeMode } } });
    const { page } = app;
    await page.locator('.home-start').waitFor();
    if (backdrop === 'picture') await page.locator('.sea-hills').waitFor();
    await settled(page);
    await page.waitForTimeout(300);
    const places = await page.evaluate(() => ['.home-date', '.home-greeting', '.home-count', '.home-start', '.home .pill', '.sea-orb', '.ws-bar'].map(part => {
      const box = document.querySelector(part)?.getBoundingClientRect();
      return `${part} ${box ? [box.left, box.top, box.right, box.bottom].map(Math.round) : 'none'}`;
    }).join(' | '));
    console.log(`PLACES ${name}: ${places}`);
    say(name, await page.screenshot({ type: 'jpeg', quality: 72 }));
    // What falls open below it, where the page is most like his.
    if (called && [844, 900].includes(height)) for (const [kind, words] of [['add', 'dentist friday 3pm'], ['day', 'dentist jan 38 3pm']]) {
      const line = page.locator('.home .universal-search-input');
      await line.click();
      await line.fill(words);
      await page.locator('.home .universal-search-results').locator('.found-group, .found-question').first().waitFor();
      await settled(page);
      await page.waitForTimeout(400);
      say(`${name}-${kind}`, await page.screenshot({ type: 'jpeg', quality: 72 }));
    }
    await app.done().catch(() => {});
  });
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) await jobs.shift()().catch(error => console.log('PICTURE FAILED', String(error).slice(0, 300)));
  }));
}
