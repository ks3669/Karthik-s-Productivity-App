import assert from 'node:assert/strict';
import { DESKTOP, NOTES, NOTES_BIN, REMINDERS, REMINDERS_BIN, open } from './account.mjs';

// Somebody who presses and types whatever there is, in no order that a person would think of. Nobody wrote down
// what should happen, but some things may never happen: an error, an empty page, a page that says something went
// wrong, a key that lands behind an open window, or saved work that is not a list any more. Every run has a number and does nearly the same again with
// it. Only what the page shows a moment earlier or later can differ, so a failure names its last 25 steps.
// `RUNS` and `FIRST_RUN` take other ones, as every night does.

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const STEPS = 90;
const WORDS = ['Call the dentist tomorrow at 9', 'milk', '   ', '😀 party every monday', '<b>bold</b><script>1</script>', 'x'.repeat(300), 'חלב', '0', '#', 'in 3 hours'];
// These leave the app, or open a window of the system that no page can see.
const LEAVES = /privacy|creator|own ai|import|export|download|backup|print|picture|google|microphone|dictat|speak|smart search|model/i;

function dice(seed) {
  let state = seed * 7919;
  return most => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * most);
  };
}

/** Runs in the page: what can be pressed or written in right now, with a name for the report. */
function whatIsThere() {
  document.querySelectorAll('[data-random]').forEach(one => one.removeAttribute('data-random'));
  const all = [...document.querySelectorAll('button, a[href], input, textarea, select, summary, [role="button"], [role="switch"], [role="option"], [contenteditable="true"]')];
  return all.filter(one => {
    if (one.disabled || !one.checkVisibility({ visibilityProperty: true })) return false;
    const { left, top, width, height } = one.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return hit && (one.contains(hit) || hit.contains(one));
  }).map((one, i) => {
    one.setAttribute('data-random', i);
    const isText = one.matches('textarea, [contenteditable="true"], input:not([type]), input[type=text], input[type=search], input[type=email], input[type=password]');
    return { i, isText, kind: one.tagName.toLowerCase() + (one.type ? ` ${one.type}` : ''),
      name: (one.getAttribute('aria-label') || one.innerText || one.placeholder || one.title || '').trim().replace(/\s+/g, ' ').slice(0, 60) };
  });
}

/** Runs in the page: what has the keyboard although a window lies over it. The cards of reminders may lie over a window. */
function behindWindow() {
  const [windows, at] = [[...document.querySelectorAll('[aria-modal="true"], dialog[open]')], document.activeElement];
  if (!windows.length || at === document.body || at.closest('.alert-toast-stack') || windows.some(one => one.contains(at))) return null;
  const name = one => `${one.tagName.toLowerCase()} "${(one.getAttribute('aria-label') || one.querySelector('h2')?.textContent || one.textContent || '').trim().slice(0, 40)}"`;
  const around = [];
  for (let part = at.parentElement; part && around.length < 3; part = part.parentElement) around.push(part.className || part.tagName);
  return `${name(at)} in ${around.join(' in ')}${at.isConnected ? '' : ', which is gone'}, behind ${windows.map(name).join(' and ')}`;
}

/**
 * Safari's engine gives up on the way to a page when a download starts in the same moment, or never says that it has
 * arrived. A person would press again. A page that really hangs does so the second time too.
 */
const pressAgain = go => go().catch(async error => {
  if (!/Download is starting|canceled by policy check|Timeout/.test(error.message)) throw error;
  await new Promise(resolve => setTimeout(resolve, 400));
  return go();
});

async function use(browser, origin, seed) {
  const roll = dice(seed);
  const [screen, signedIn] = [[DESKTOP, PHONE][roll(2)], !roll(2)];
  const app = await open(browser, origin, { ...screen, reducedMotion: 'reduce' }, signedIn, `/#${['home', 'reminder', 'notes', 'pomodoro', 'settings', 'finance'][roll(6)]}`);
  const { page } = app;
  page.on('dialog', dialog => void (roll(2) ? dialog.accept() : dialog.dismiss()).catch(() => {}));
  page.on('popup', other => void other.close());
  const story = [`run ${seed}, ${signedIn ? 'signed in' : 'guest'}, ${screen.viewport.width} wide`];
  try {
    for (let step = 0; step < STEPS; step += 1) {
      const there = (await page.evaluate(whatIsThere)).filter(({ name }) => !LEAVES.test(name));
      const what = roll(20);
      if (what === 0) {
        story.push('reload');
        await pressAgain(() => page.reload());
      } else if (what === 1) {
        story.push('back');
        await pressAgain(() => page.goBack());
        // Before the first page there is the empty one of the test. Safari's engine does not always say when it came forward from it.
        if (page.url() === 'about:blank') await page.goto(origin);
      } else if (what < 5 || !there.length) {
        const key = ['Escape', 'Enter', 'Tab', 'ArrowDown', 'Backspace', 'ControlOrMeta+z', 'ControlOrMeta+k', 'ControlOrMeta+a', 'Space'][roll(9)];
        story.push(key);
        await page.keyboard.press(key);
      } else {
        const one = there[roll(there.length)];
        const part = page.locator(`[data-random="${one.i}"]`);
        story.push(`${one.isText ? 'type in' : 'press'} ${one.kind} "${one.name}"`);
        // It may be gone or covered a moment later. A person would press beside it then.
        await part.click({ timeout: 400, noWaitAfter: true }).catch(() => {});
        if (one.isText) await page.keyboard.insertText(WORDS[roll(WORDS.length)]);
        if (one.isText && roll(2)) await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(roll(4) ? 10 : 120);
      const seen = await page.evaluate(names => ({
        text: document.body.innerText.trim(), address: location.origin,
        broken: names.filter(name => { try { return !Array.isArray(JSON.parse(localStorage.getItem(name) ?? '[]')); } catch { return true; } })
      }), [NOTES, REMINDERS, NOTES_BIN, REMINDERS_BIN]).catch(() => null);
      if (!seen) continue;
      assert.equal(seen.address, origin, 'the page is still the app');
      assert(!/Something went wrong/.test(seen.text), 'nothing went wrong');
      assert.deepEqual(seen.broken, [], 'the saved work is a list');
      // A window needs a moment to take the keyboard, and one that has given it back needs a moment to fade away.
      let behind = await page.evaluate(behindWindow).catch(() => null);
      for (let i = 0; behind && i < 30; i += 1) {
        await page.waitForTimeout(100);
        behind = await page.evaluate(behindWindow).catch(() => null);
      }
      assert.equal(behind, null, 'the keyboard is in the window that is open');
    }
    // After all that, the app opens and shows something.
    await pressAgain(() => page.goto('about:blank'));
    await pressAgain(() => page.goto(`${origin}/#home`));
    await page.locator('.ws-shell, .gate').first().waitFor();
    await app.done();
  } catch (error) {
    error.message = `${error.message}\n${[story[0], ...story.slice(1).slice(-25)].join('\n')}`;
    throw error;
  }
}

export async function checkRandomUse(browser, origin) {
  const [first, count] = [Number(process.env.FIRST_RUN) || 1, Number(process.env.RUNS) || 6];
  const runs = Array.from({ length: count }, (_, i) => first + i);
  const wrong = [];
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (runs.length) await use(browser, origin, runs.shift()).catch(error => wrong.push(error));
  }));
  if (wrong.length) throw new Error(`${wrong.length} of ${count} runs went wrong:\n\n${wrong.map(({ message }) => message).join('\n\n')}`);
  console.log(`Somebody who presses and types whatever there is: ${count} runs from number ${first} passed`);
}
