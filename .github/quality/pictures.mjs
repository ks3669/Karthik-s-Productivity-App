import { open } from './account.mjs';

// Only for looking. Not for main.
const dump = () => {
  const light = document.querySelector('.ws-dock-light');
  const box = part => { const { left, top, width, height } = part.getBoundingClientRect(); return [left, top, width, height].map(Math.round).join(); };
  const style = getComputedStyle(light);
  return JSON.stringify({ view: document.body.dataset.view, turns: document.documentElement.dataset.turns, reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
    light: box(light), at: light.getAttribute('style'), off: light.dataset.off, transform: style.transform, opacity: style.opacity, transition: `${style.transitionProperty} ${style.transitionDuration}`,
    pad: style.paddingTop, before: getComputedStyle(light, '::before').height, icons: [...document.querySelectorAll('.ws-mobile-tab-icon')].map(box).join(' | '),
    current: document.querySelector('.ws-mobile-dock [aria-current]')?.dataset.place, moving: document.querySelector('.ws-mobile-dock').getAnimations({ subtree: true }).map(one => `${one.transitionProperty ?? one.animationName} ${one.playState} ${one.currentTime} ${one.pending}`) });
};
export async function takePictures(browser, origin, part) {
  if (part !== 'webkit') return;
  for (const [name, reducedMotion, how] of [['calm tap', 'reduce', 'tap'], ['calm click', 'reduce', 'click'], ['tap', 'no-preference', 'tap']]) {
    const app = await open(browser, origin, { colorScheme: 'light', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion }, false, '/#home', { saved: {} });
    const { page } = app;
    await page.locator('body[data-view="home"] .ws-stage-body > .page').waitFor();
    const say = async when => console.log(`FILM|${name}|${when}|${await page.evaluate(dump)}`);
    await say('start');
    for (const place of ['notes', 'home', 'notes', 'calendar']) {
      const button = page.locator(`.ws-mobile-dock [data-place="${place}"]`);
      await (how === 'tap' ? button.tap() : button.evaluate(part => part.click()));
      await say(`${place} at once`);
      await page.waitForTimeout(1200);
      await say(`${place} later`);
      await page.evaluate(() => { const light = document.querySelector('.ws-dock-light'); light.style.display = 'none'; void light.offsetHeight; light.style.display = ''; });
      await say(`${place} drawn anew`);
    }
    await app.done().catch(error => console.log(`PAGEERROR|${name}|${String(error.message).slice(0, 600)}`));
  }
}
