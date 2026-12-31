import { NOTES, REMINDERS, open } from './account.mjs';
import { settled } from './leaves.mjs';

// Temporary: real pictures of the black and white look, before and after. Goes out again before this is merged.
const OLD = `body[data-theme-palette='monochrome'] {
  --pal-bg: #ffffff;
  --pal-sidebar: #f7f7f7;
  --pal-card: #f4f4f4;
  --pal-card-alt: #ececec;
  --pal-text: #111111;
  --pal-text-muted: #636363;
  --pal-border: #e4e4e4;
  --pal-accent: #111111;
  --pal-accent-soft: #e6e6e6;
  --pal-danger: #b3261e;
  --pal-danger-soft: #f9e8e6;
  --above: #ffffff;
  --late: var(--pal-text);
  --area-1: #111111;
  --area-2: #111111;
  --area-3: #111111;
  --area-4: #111111;
  --tile-1: #e6e6e6;
  --tile-2: #e6e6e6;
  --tile-3: #e6e6e6;
  --tile-4: #e6e6e6;
  --sun-top: #e0e0e0;
  --sun-mid: #f0f0f0;
  --sun-low: #fcfcfc;
  --sun-hill: #a4a4a4;
  --moon-top: #cfcfcf;
  --moon-mid: #e2e2e2;
  --moon-low: #f3f3f3;
  --moon-hill: #949494;
  /* The picture in greys, each as light as its colour is. A filter over all of it would be slow to paint. */
  --air-orb: #fcfcfc;
  --air-glow: #f5f5f5;
  --sea-lamp: #e3e3e3;
  --sea-stone: #a7a7a7;
  --sea-stone-dark: #848484;
  --sea-stone-deep: #696969;
  --sea-hull: #383838;
  --sea-sail: #fafafa;
  --sea-sail-shade: #d8d8d8;
  --sea-leaf: #8b8b8b;
  --sea-leaf-dark: #6c6c6c;
  --sea-leaf-deep: #6e6e6e;
  --sea-sand: #c4c4c4;
  --sea-tower: #f5f5f5;
  --sea-brick: #757575;
  --sea-clay: #929292;
  --sea-ochre: #b1b1b1;
  --sea-blue: #888888;
  --sea-rose: #929292;
  --sea-roof: #515151;
  --sea-shade: rgb(30 30 30 / 0.16);
}

body[data-theme-palette='monochrome'][data-active-mode='dark'] {
  --pal-bg: #000000;
  --pal-sidebar: #0b0b0b;
  --pal-card: #171717;
  --pal-card-alt: #202020;
  --pal-text: #f1f1f1;
  --pal-text-muted: #a3a3a3;
  --pal-border: #2b2b2b;
  --pal-accent: #ffffff;
  --pal-accent-contrast: #000000;
  --pal-accent-soft: #333333;
  --pal-danger: #ff9a93;
  --pal-danger-soft: #3a201e;
  --above: var(--pal-card);
  --area-1: #f1f1f1;
  --area-2: #f1f1f1;
  --area-3: #f1f1f1;
  --area-4: #f1f1f1;
  --tile-1: #2b2b2b;
  --tile-2: #2b2b2b;
  --tile-3: #2b2b2b;
  --tile-4: #2b2b2b;
  --sun-top: #0a0a0a;
  --sun-mid: #3f3f3f;
  --sun-low: #b9b9b9;
  --sun-hill: #1c1c1c;
  --moon-top: #000000;
  --moon-mid: #1d1d1d;
  --moon-low: #525252;
  --moon-hill: #101010;
  --air-orb: #ececec;
  --air-glow: color-mix(in srgb, var(--air-low) 55%, var(--air-orb));
  --sea-lamp: #e1e1e1;
  --sea-beam: #e2e2e2;
  --sea-stone: #5c5c5c;
  --sea-stone-dark: #404040;
  --sea-stone-deep: #2c2c2c;
  --sea-hull: #0c0c0c;
  --sea-sail: #e5e5e5;
  --sea-sail-shade: #b7b7b7;
  --sea-leaf: #6b6b6b;
  --sea-leaf-dark: #545454;
  --sea-leaf-deep: #414141;
  --sea-sand: #939393;
  --sea-tower: #dddddd;
  --sea-brick: #6b6b6b;
  --sea-clay: #808080;
  --sea-ochre: #a2a2a2;
  --sea-blue: #787878;
  --sea-rose: #7e7e7e;
  --sea-roof: #3a3a3a;
  --sea-shade: rgb(11 11 11 / 0.3);
}

`;
const EVENING = Date.UTC(2026, 11, 30, 19, 4);
const one = (id, title, date = null, time = null, tag = 'General') => ({ id, title, tag, completed: false, createdAt: EVENING - 60_000, subReminders: [], schedule: { date, time, repeat: 'none' } });
const reminders = [one('r', 'Send the invoice', '2026-12-30', null, 'Urgent'), one('l', 'Family lunch', '2027-01-01', '12:30'), one('p', 'Pay the rent', '2027-01-04', '09:00'), one('b', 'Book the train to Austin')];
const screen = (width, height) => ({ viewport: { width, height }, timezoneId: 'UTC', ...(width < 960 && { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }) });

export async function takePictures(browser, origin) {
  const say = (name, buffer) => {
    const text = buffer.toString('base64');
    for (let at = 0; at * 6000 < text.length; at += 1) console.log(`PIC|${name}|${at}|${text.slice(at * 6000, (at + 1) * 6000)}`);
  };
  const jobs = [];
  for (const [device, width, height] of [['computer', 1440, 900], ['phone', 390, 844]]) for (const mode of ['light', 'dark']) jobs.push(async () => {
    const app = await open(browser, origin, screen(width, height), true, '/#home', { now: EVENING, called: 'Karthik', saved: { [REMINDERS]: reminders, [NOTES]: [], karthik_playground_settings_v1: { palette: 'monochrome', backdrop: 'picture', homeMode: mode } } });
    const { page } = app;
    const both = async name => {
      await page.waitForTimeout(500);
      say(`${device}-${mode}-${name}-new`, await page.screenshot({ type: 'jpeg', quality: 82 }));
      const old = await page.addStyleTag({ content: OLD });
      await page.waitForTimeout(500);
      say(`${device}-${mode}-${name}-old`, await page.screenshot({ type: 'jpeg', quality: 82 }));
      await old.evaluate(tag => tag.remove());
    };
    await page.locator('.home-start').waitFor();
    await page.locator('.sea-hills').waitFor();
    await settled(page);
    await both('home');
    if (device === 'computer') {
      await page.keyboard.press('Control+k');
      await page.locator('.cmd-card').waitFor();
      await both('search');
      await page.keyboard.press('Escape');
      await page.locator('.cmd-card').waitFor({ state: 'detached' });
    }
    for (const view of ['calendar', 'reminders', 'pomodoro']) {
      await page.evaluate(view => { location.hash = `#${view}`; }, view);
      await page.waitForTimeout(1200);
      await both(view);
    }
    await app.done?.().catch(() => {});
  });
  await Promise.all(jobs.map(job => job().catch(error => console.log('PICTURE FAILED', String(error).slice(0, 400)))));
}
