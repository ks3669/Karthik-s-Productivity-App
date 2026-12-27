import assert from 'node:assert/strict';

// The sea below a short list is the biggest thing on the page. Whatever the mouse does above it, it has to stay
// as it is: neither fade in again, which everybody sees, nor be painted again, which costs a small computer a lot.

/** In Chromium also counts how often the sheet with the picture is painted. The other browsers do not tell. */
async function countPaints(page) {
  if (page.context().browser().browserType().name() !== 'chromium') return async () => 0;
  const { width, height } = await page.locator('.shore > .sky').boundingBox();
  const device = await page.context().newCDPSession(page);
  const pictures = new Map();
  let first;
  // The browser names its sheets, and how often it has painted each, whenever something on them changes.
  device.on('LayerTree.layerTreeDidChange', ({ layers }) => layers?.forEach(({ layerId, paintCount, ...sheet }) => {
    if (Math.abs(sheet.width - width) > 2 || Math.abs(sheet.height - height) > 2) return;
    first ??= paintCount;
    pictures.set(layerId, paintCount);
  }));
  await device.send('DOM.enable');
  await device.send('LayerTree.enable');
  return async () => {
    await device.detach();
    assert(pictures.size, 'The picture has a sheet of its own, so its paints can be counted');
    return [...pictures.values()].reduce((sum, times) => sum + times, 0) - first;
  };
}

/** The names of buttons that can be read right now. Above the picture the others are there too, but see-through. */
const namesInSight = page => page.locator('.row-actions > .icon-btn').evaluateAll(signs => signs
  .map(sign => getComputedStyle(sign, '::after'))
  .filter(({ content, color }) => content !== 'none' && color !== 'rgba(0, 0, 0, 0)')
  .map(({ content }) => JSON.parse(content)));

/** Goes with the mouse from row to row, over the words and over every button that comes. */
export async function pictureStaysStill(page) {
  await page.locator('.shore .sea').waitFor();
  await page.mouse.move(5, 5);
  await page.waitForFunction(() => document.getAnimations().every(({ playState }) => playState !== 'running'));
  await page.evaluate(() => {
    window.fadedAgain = 0;
    document.addEventListener('animationstart', ({ target }) => { if (target.closest('.sky')) window.fadedAgain++; }, true);
  });
  const paints = await countPaints(page);
  const rows = page.locator('.rows > .row > .hover-row');
  const count = await rows.count();
  assert(count > 1, 'There are rows to go over');
  for (let at = 0; at < count; at++) {
    const row = rows.nth(at);
    await row.hover({ position: { x: 60, y: 12 } });
    await page.waitForTimeout(120);
    assert.deepEqual(await namesInSight(page), [], 'No button says its name before the mouse is on it');
    for (const sign of await row.locator('.row-actions > .icon-btn').all()) {
      await sign.hover();
      // Firefox tells the page a moment later that the mouse has gone on to the next button.
      const name = await sign.getAttribute('data-name');
      let inSight;
      for (let tries = 0; tries < 30 && inSight?.join() !== name; tries++) {
        await page.waitForTimeout(60);
        inSight = await namesInSight(page);
      }
      assert.deepEqual(inSight, [name], 'Only the button under the mouse says its name');
    }
  }
  const { width, height } = page.viewportSize();
  await page.mouse.move(width / 2, height - 20);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.fadedAgain), 0, 'The picture does not fade in again with a row under the mouse');
  assert.equal(await paints(), 0, 'The picture is not painted again with a row under the mouse');
}
