// What the walks need for everything that opens on top of a page: the list of today behind the number on Home, one
// day, one reminder and one note. Each lies on the one it was opened from (`src/core/ui/leaves.ts`).

/** The one on top. The page below it is covered, and another one may still shrink away. */
export const onTop = page => page.locator('.leaf-place.is-top');

/** Waits until nothing grows, shrinks or comes up any more. What goes on for ever, like the waves, does not count. */
export const settled = page => page.evaluate(async () => {
  const moving = () => document.getAnimations().filter(({ effect, playState }) =>
    playState === 'running' && effect?.getComputedTiming().endTime < 5000);
  for (let all = moving(); all.length; all = moving()) await Promise.all(all.map(one => one.finished.catch(() => {})));
});

/**
 * Waits until the browser has made the steps back that belong to what was closed. Safari's engine makes them a moment
 * later, and an address that is typed in between would be left again by them.
 */
export const stepsAreMade = page => page.waitForFunction(() =>
  (history.state?.leaves?.length ?? 0) === document.querySelectorAll('.leaf-place, .start-page').length);

/** From Home to the list of today, with the line to find or add anything and the next days. Also when it is open already. */
export async function openToday(page) {
  const count = page.locator('.home-count');
  await count.waitFor();
  const today = onTop(page).locator('.today');
  const isThere = await today.count() > 0;
  if (!isThere) await count.click();
  await today.locator('.days').waitFor();
  // What is pressed next can lie right where the number was. A press that comes this soon reads as the second one of a
  // double tap and does nothing (`pressed.ts`), and no person is that quick.
  if (!isThere) await page.waitForTimeout(400);
  return today;
}
