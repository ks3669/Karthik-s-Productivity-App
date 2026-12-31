import assert from 'node:assert/strict';
import { contrast } from './style.mjs';

// `style.mjs` measures words on plain colours. On the picture of Home and of the focus timer nobody knows the colour behind a word
// beforehand, so here the words are taken away and what is left on the screen is measured.
const LOOKS = ['velvet', 'monochrome', 'classic', 'matcha', 'sandstone', 'lavender'];

/** In the page: every piece of words above the end of the picture, with its colour and its place. */
const wordsOnIt = () => {
  const found = [];
  const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const plain = colour => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = colour;
    pen.fillRect(0, 0, 1, 1);
    return '#' + [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map(part => part.toString(16).padStart(2, '0')).join('');
  };
  for (const area of document.querySelectorAll('.home, .timer, .ws-bar')) {
    const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    for (let text = walk.nextNode(); text; text = walk.nextNode()) {
      const part = text.parentElement;
      if (!text.data.trim() || !part.checkVisibility({ visibilityProperty: true }) || part.closest('.sr-only, .sky')) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const { color, fontSize } = getComputedStyle(part);
      for (const { x, y, width, height, bottom } of range.getClientRects()) if (width > 2 && bottom < innerHeight)
        found.push({ words: text.data.trim(), colour: plain(color), enough: parseFloat(fontSize) >= 24 ? 3 : 4.5, x, y, width, height });
    }
    // What stands in a field is no text of the page.
    for (const field of area.querySelectorAll('input, textarea')) {
      const { x, y, width, height } = field.getBoundingClientRect();
      const { color } = getComputedStyle(field, field.value ? undefined : '::placeholder');
      found.push({ words: field.value || field.placeholder, colour: plain(color), enough: 4.5, x, y, width, height });
    }
  }
  return found;
};

/** In an empty page: the colour behind each piece of words that is nearest to its own. A few single dots, like stars, do not count. */
const coloursBehind = async ([shot, parts]) => {
  const picture = new Image();
  picture.src = 'data:image/png;base64,' + shot;
  await picture.decode();
  const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true });
  canvas.drawImage(picture, 0, 0);
  const light = ([red, green, blue]) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return parts.map(({ colour, x, y, width, height }) => {
    const own = light([1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16)));
    const { data } = canvas.getImageData(Math.round(x), Math.round(y), Math.ceil(width), Math.ceil(height));
    const dots = [];
    for (let at = 0; at < data.length; at += 4) dots.push([...data.slice(at, at + 3)]);
    dots.sort((one, other) => Math.abs(light(one) - own) - Math.abs(light(other) - own));
    return '#' + dots[Math.floor(dots.length * 0.05)].map(part => part.toString(16).padStart(2, '0')).join('');
  });
};

/** Every word on the picture can be read: in all six looks, light and dark, with the sun and with the moon. */
export async function readableOnThePicture(page, sizes) {
  const eyes = await page.context().newPage();
  let count = 0;
  const faint = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.locator(`.ws-shell[data-sidebar=full], ${width < 960 ? '.ws-mobile-dock' : '.ws-sidebar'}`).first().waitFor();
    for (const look of LOOKS) for (const mode of ['light', 'dark']) for (const sky of ['sun', 'moon']) {
      await page.evaluate(([look, mode, sky]) => Object.assign(document.body.dataset, { themePalette: look, activeMode: mode, sky }), [look, mode, sky]);
      const hidden = await page.addStyleTag({ content: '* { transition: none !important }' });
      const parts = await page.evaluate(wordsOnIt);
      const alone = await page.addStyleTag({ content: ':is(.home, .timer) :not(.sky, .sky *), .ws-bar *, ::placeholder { color: transparent !important }' });
      const shot = await page.screenshot({ animations: 'disabled' });
      for (const style of [hidden, alone]) await style.evaluate(one => one.remove());
      const behind = await eyes.evaluate(coloursBehind, [shot.toString('base64'), parts]);
      parts.forEach(({ words, colour, enough }, at) => {
        const found = contrast(colour, behind[at]);
        count += 1;
        if (found < enough) faint.push(`${look} ${mode} ${sky} at ${width}: "${words}" ${found.toFixed(2)}, needs ${enough}`);
      });
    }
  }
  await eyes.close();
  assert(count > 24 * 6 * sizes.length, `Words were measured: ${count}`);
  assert.deepEqual(faint, [], 'Every word on the picture can be read');
}
