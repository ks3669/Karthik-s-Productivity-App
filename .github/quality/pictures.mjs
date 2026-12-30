import { readFileSync } from 'node:fs';
import { DESKTOP, NOTES, REMINDERS, note, open } from './account.mjs';

// Pictures for the person who builds this, with made-up work only. They go into the log as text. Not for main.
const NOW = new Date('2026-12-30T08:40:00-06:00');
const SETTINGS = 'karthik_playground_settings_v1';
const one = (id, title, date, time) => ({ id, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: { date, time, repeat: 'none' } });
const work = {
  [REMINDERS]: [one('a', 'Grade homework', '2026-12-30', '10:00'), one('b', 'Send lab times', '2026-12-30', '11:30'), one('c', 'Dentist', '2026-12-30', '14:00'),
    one('d', 'Buy groceries', '2026-12-31', '17:30'), one('e', 'Print worksheets', '2026-12-31', '09:00')],
  [NOTES]: [note('rules', 'Grading rules'), note('lesson', 'Kyber lesson'), note('trip', 'Trip to the coast')]
};
const ZONE = { timezoneId: 'America/Chicago', locale: 'en-US' };
const touch = (width, height, scale = 1.5) => ({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: scale, ...ZONE });
const PHONE = touch(390, 844);
const TABLET = touch(820, 1180, 1);
const COMPUTER = { ...DESKTOP, viewport: { width: 1440, height: 900 }, ...ZONE };
const rest = (page, ms = 500) => page.waitForTimeout(ms);
const say = (name, picture) => {
  const text = picture.toString('base64');
  for (let i = 0; i * 6000 < text.length; i += 1) console.log(`PIC|${name}|${i}|${text.slice(i * 6000, (i + 1) * 6000)}`);
};
const shoot = async (page, name) => say(name, await page.screenshot({ type: 'jpeg', quality: 62 }));

async function walk(browser, origin, screen, signedIn, address, steps, { palette = 'velvet', homeMode = 'light', called = 'Karthik' } = {}) {
  const app = await open(browser, origin, { colorScheme: 'light', ...screen }, signedIn, address, { saved: { ...work, [SETTINGS]: { palette, homeMode, updatedAt: 1 } }, now: NOW, called });
  const { page } = app;
  await rest(page, 1200);
  for (const [name, act] of steps) {
    try {
      await act?.(page);
      await rest(page);
      await shoot(page, name);
    } catch (error) {
      console.log(`NOPIC|${name}|${String(error.message).split('\n').slice(0, 3).join(' / ')}`);
      await shoot(page, `${name}-stuck`).catch(() => {});
    }
  }
  await app.done().catch(error => console.log(`PAGEERROR|${address}|${String(error.message).slice(0, 900)}`));
}
const press = name => page => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
const tab = name => page => page.locator(`[data-place="${name}"]`).filter({ visible: true }).first().click();
const fill = (name, words) => async page => { await page.getByRole('textbox', { name }).fill(words); };

/** The way from one place to another in the menu, in small steps. */
async function film(browser, origin, name, mode, places, { ats = [20, 60, 100, 140, 180, 220, 260], css = '', patch } = {}) {
  const app = await open(browser, origin, { colorScheme: mode, ...touch(390, 844, 1) }, true, '/#home', { saved: work, now: NOW, called: 'Karthik' });
  const { page } = app;
  await rest(page, 1200);
  if (css) await page.addStyleTag({ content: css });
  if (patch) await page.evaluate(patch);
  for (const place of [...new Set(places)]) { await tab(place)(page); await rest(page, 900); }
  await tab('home')(page);
  await rest(page, 900);
  let count = 0;
  const shot = async ms => say(`film-${name}-${String(count++).padStart(3, '0')}-${ms}`, await page.screenshot({ type: 'jpeg', quality: 66 }));
  await shot(900);
  for (const place of places) {
    const end = await page.evaluate(place => new Promise(done => {
      document.querySelector(`.ws-mobile-dock [data-place="${place}"]`).click();
      let tries = 0;
      const look = () => {
        const all = document.getAnimations().filter(one => one.effect.getComputedTiming().endTime < 5000);
        const hasBegun = all.some(({ animationName }) => /^turn-from/.test(animationName ?? ''));
        if (!hasBegun && ++tries < 120) return requestAnimationFrame(look);
        for (const one of all) one.pause();
        window.held = all;
        done(hasBegun ? 300 : 0);
      };
      requestAnimationFrame(look);
    }), place);
    console.log(`FILM|${name}|${place}|${end}`);
    for (const at of end ? ats : []) {
      await page.evaluate(at => { for (const one of window.held) one.currentTime = Math.min(at, one.effect.getComputedTiming().endTime - 1); }, at);
      const where = await page.evaluate(() => {
        const of = part => { const style = getComputedStyle(document.documentElement, part); return `${part.slice(18)} ${style.transform} ${style.opacity} ${style.width}x${style.height} ${style.animationName}`; };
        return ['::view-transition-old(page)', '::view-transition-new(page)', '::view-transition-new(page-in)', '::view-transition-group(page)'].map(of).join(' ; ');
      });
      if (name.startsWith('w-')) console.log(`FILM|${name}|${place}|${at}|${where}`);
      await shot(40);
    }
    await page.evaluate(() => window.held.forEach(one => one.finish()));
    await rest(page, 600);
    await shot(900);
  }
  await app.done().catch(error => console.log(`PAGEERROR|film|${String(error.message).slice(0, 900)}`));
}

/** The same as it runs, not step by step. */
async function clip(browser, origin, name, mode, places) {
  const app = await open(browser, origin, { colorScheme: mode, ...touch(390, 844, 1), recordVideo: { dir: '/tmp/clips', size: { width: 390, height: 844 } } }, true, '/#home', { saved: work, now: NOW, called: 'Karthik' });
  const { page } = app;
  await rest(page, 1500);
  for (const place of places) { await tab(place)(page); await rest(page, 1100); }
  const video = page.video();
  await page.context().close();
  say(`clip-${name}`, readFileSync(await video.path()));
}
const APART = `[data-turns][data-turned] .ws-stage{view-transition-name:page-in}
::view-transition-new(page-in){animation:turn-from-right var(--slide) var(--soft) both;mix-blend-mode:normal}
[data-turns='before']::view-transition-new(page-in){animation-name:turn-from-left}`;
const apart = () => {
  const start = document.startViewTransition.bind(document);
  const root = document.documentElement;
  document.startViewTransition = change => { delete root.dataset.turned; return start(() => { const here = change(); root.dataset.turned = ''; return here; }); };
};
const FEW = [60, 150, 240];

const WALKS = {
  '1/3': [
    (b, o) => walk(b, o, PHONE, true, '/#home', [['p-home-light'], ['p-home-dark', press('Dark mode')], ['p-notes-dark', tab('notes')], ['p-settings-dark', async page => { await tab('home')(page); await press('Account settings')(page); }]]),
    (b, o) => walk(b, o, PHONE, false, '/#about', [['p-signup-light', press('Create a free account')], ['p-signup-filled', async page => { await fill(/^What should we call you/, 'Karthik')(page); await fill(/^Username/, 'karthik')(page); }]]),
    (b, o) => walk(b, o, PHONE, false, '/#about', [['p-signup-dark', press('Create a free account')]], { homeMode: 'dark' }),
    (b, o) => walk(b, o, touch(320, 568), false, '/#home', [['s-guest-light'], ['s-guest-dark', press('Dark mode')]]),
    (b, o) => film(b, o, 'light', 'light', ['reminder', 'notes', 'calendar', 'home']),
    (b, o) => clip(b, o, 'chrome', 'light', ['reminder', 'home', 'calendar', 'home', 'notes', 'reminder'])
  ],
  '2/3': [
    (b, o) => walk(b, o, TABLET, true, '/#home', [['t-home-light'], ['t-home-dark', press('Dark mode')], ['t-calendar-dark', tab('calendar')]]),
    (b, o) => walk(b, o, COMPUTER, true, '/#home', [['c-home-light', page => page.mouse.move(720, 4)], ['c-home-dark', async page => { await page.locator('.ws-sidebar [aria-label="Dark mode"]').click(); await page.mouse.move(720, 4); }],
      ['c-menu-dark', page => page.locator('.ws-sidebar').hover()], ['c-settings-dark', async page => { await press('Settings')(page); await page.mouse.move(720, 4); }]]),
    (b, o) => walk(b, o, COMPUTER, false, '/#about', [['c-signup-light', press('Create a free account')]]),
    (b, o) => walk(b, o, COMPUTER, false, '/#home', [['c-guest-light', page => page.mouse.move(720, 4)]])
  ],
  '3/3': [
    ...['velvet', 'monochrome', 'classic', 'matcha', 'sandstone', 'lavender'].map(palette => (b, o) =>
      walk(b, o, touch(390, 844, 1), true, '/#home', [[`look-${palette}-light`], [`look-${palette}-dark`, press('Dark mode')], [`look-${palette}-dark-reminders`, tab('reminder')]], { palette })),
    (b, o) => film(b, o, 'dark', 'dark', ['calendar', 'notes', 'home'])
  ],
  webkit: [
    (b, o) => walk(b, o, touch(390, 844, 1), true, '/#home', [['w-home-light'], ['w-home-dark', press('Dark mode')], ['w-calendar-dark', tab('calendar')]]),
    (b, o) => walk(b, o, touch(390, 844, 1), false, '/#about', [['w-signup', press('Create a free account')]]),
    (b, o) => film(b, o, 'w-plain', 'light', ['reminder', 'home', 'notes', 'reminder', 'calendar', 'home'], { ats: FEW }),
    (b, o) => film(b, o, 'w-clip', 'light', ['calendar', 'home'], { ats: FEW, css: '::view-transition-old(page),::view-transition-new(page){overflow:clip}' }),
    (b, o) => film(b, o, 'w-nosky', 'light', ['calendar', 'home'], { ats: FEW, css: '.sky{display:none}' }),
    (b, o) => film(b, o, 'w-still', 'light', ['calendar', 'home'], { ats: FEW, css: '.sky *{animation:none!important}' }),
    (b, o) => film(b, o, 'w-apart', 'light', ['calendar', 'home', 'reminder'], { ats: FEW, css: APART, patch: apart }),
    (b, o) => clip(b, o, 'safari', 'light', ['reminder', 'home', 'calendar', 'home', 'notes', 'reminder'])
  ]
};
export async function takePictures(browser, origin, part) {
  for (const walk of WALKS[part] ?? []) await walk(browser, origin).catch(error => console.log(`NOWALK|${String(error.message).slice(0, 400)}`));
}
