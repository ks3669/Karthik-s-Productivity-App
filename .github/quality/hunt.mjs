// Only for finding two rare stops. Not part of the tests.
import { openToday } from './leaves.mjs';

const REMINDERS = 'karthik_playground_reminders_v1';
const one = (id, title, date, time) => ({ id, title, tag: 'General', completed: false, createdAt: Date.UTC(2026, 11, 23, 9, 20), subReminders: [],
  schedule: date && { date, time, repeat: 'none' } });

function watchPage([key, reminders]) {
  try {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
  } catch { return; }
  const log = window.huntLog = [];
  const real = Date.now.bind(Date);
  const begin = real();
  const say = words => log.push(`${real() - begin} ${words} [state ${JSON.stringify(history.state)} ${location.hash} leaves ${document.querySelectorAll('.leaf-place').length}]`);
  for (const name of ['pushState', 'replaceState', 'go', 'back']) {
    const own = history[name].bind(history);
    history[name] = (...all) => { own(...all); say(`${name} ${JSON.stringify(all[0])}`); };
  }
  for (const kind of ['popstate', 'hashchange', 'click', 'pointerdown', 'pageshow']) {
    window.addEventListener(kind, ({ target, defaultPrevented, detail, clientX, clientY }) => say(`${kind} ${target?.className ?? ''} ${defaultPrevented} ${detail ?? ''} ${clientX ?? ''},${clientY ?? ''}`), true);
  }
  const Own = window.ResizeObserver;
  window.ResizeObserver = class extends Own {
    constructor(then) {
      super((entries, me) => {
        const what = entries.map(({ target, contentRect: { width, height } }) => `${target.className || target.tagName} ${Math.round(width * 10) / 10}x${Math.round(height * 10) / 10}`).join('; ');
        const before = document.documentElement.outerHTML.length;
        then(entries, me);
        log.push(`${real() - begin} size ${what} (${document.documentElement.outerHTML.length - before})`);
      });
    }
  };
  window.addEventListener('error', ({ message }) => say(`ERROR ${message}`));
  new MutationObserver(all => {
    for (const { addedNodes, removedNodes } of all) {
      for (const part of addedNodes) if (part.matches?.('.leaf-place, .home, .today, .page')) say(`+ ${part.className}`);
      for (const part of removedNodes) if (part.matches?.('.leaf-place, .home, .today, .page')) say(`- ${part.className}`);
    }
  }).observe(document, { childList: true, subtree: true });
}

async function openPage(browser, origin, reminders, address, how = {}) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', viewport: { width: 1440, height: 900 }, ...how });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(watchPage, [REMINDERS, reminders]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-12-23T09:25:00Z') });
  await page.goto(origin + address);
  const tell = async (name, error) => {
    const log = await page.evaluate(() => window.huntLog.slice(-70).join('\n')).catch(() => 'no log');
    const html = await page.evaluate(() => `${document.body.dataset.view} ${document.activeElement?.outerHTML.slice(0, 200)} ${document.querySelector('.leaves')?.outerHTML.slice(0, 400)}`).catch(() => '');
    console.log(`HUNT ${name}: ${String(error?.message ?? error).split('\n')[0]}\n${log}\n${html}\nHUNT END`);
  };
  return { context, page, errors, tell };
}

async function typed(browser, origin, until) {
  let runs = 0;
  let bad = 0;
  while (Date.now() < until && bad < 2) {
    runs += 1;
    const { context, page, tell } = await openPage(browser, origin, [one('a', 'Write to the family', '2026-12-22', '17:00'), one('b', 'Call mom', '2026-12-23', '15:00')], '/#home');
    try {
      await openToday(page);
      const field = page.getByRole('searchbox', { name: 'Search notes and reminders, or add one', exact: true });
      for (let i = 0; i < 6; i++) {
        await field.fill('7 eggs');
        await page.getByRole('button', { name: 'Remind me: 7 eggs' }).waitFor();
        await field.press('Enter');
        await page.waitForFunction(() => document.querySelector('.universal-search-input').value === '');
        await page.locator('.said').getByRole('button', { name: 'Undo', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('.universal-search-input').value === '7 eggs');
        await field.fill('Call the den');
        await page.goto(origin + '/#notes');
        await field.waitFor({ state: 'detached' });
        await page.goto(origin + '/#home');
        await openToday(page);
        await field.fill('');
      }
    } catch (error) {
      bad += 1;
      await tell('typed', error);
    }
    await context.close();
  }
  return `typed ${runs} runs, ${bad} bad`;
}

async function sizes(browser, origin, until) {
  let runs = 0;
  let bad = 0;
  const few = [one('a', 'Finish the slides', '2026-12-23', '11:00'), one('b', 'Call mom', '2026-12-23', '15:00'), one('c', 'Buy bread', null, null)];
  while (Date.now() < until && bad < 2) {
    runs += 1;
    const { context, page, errors, tell } = await openPage(browser, origin, few, '/#reminder', { viewport: { width: 1280, height: 720 }, reducedMotion: runs % 2 ? 'reduce' : 'no-preference' });
    const button = name => page.getByRole('button', { name, exact: true });
    try {
      const category = button('Choose a category for: Finish the slides');
      await category.press('Enter');
      await page.getByRole('group', { name: 'Category for: Finish the slides' }).waitFor();
      await page.waitForTimeout(150);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      await button('Schedule reminder: Finish the slides').press('Enter');
      await button('Choose a date').press('Enter');
      await page.locator('.reminder-card [data-date][tabindex="0"]').waitFor();
      await page.waitForTimeout(100);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      if (errors.length) throw new Error(errors.join(' | '));
    } catch (error) {
      bad += 1;
      await tell(`sizes ${runs % 2 ? 'reduce' : 'moving'}`, error);
    }
    await context.close();
  }
  return `sizes ${runs} runs, ${bad} bad`;
}

export async function hunt(browser, origin) {
  const until = Date.now() + 150_000;
  const kind = process.env.BROWSER ?? 'chromium';
  const all = kind === 'webkit' ? [sizes, sizes, sizes, typed, typed] : kind === 'firefox' ? [typed, typed, typed] : [typed, typed, typed, typed, typed, typed];
  console.log((await Promise.all(all.map(one => one(browser, origin, until)))).join('\n'));
}
