import assert from 'node:assert/strict';
import { settled } from './leaves.mjs';

// The colours of the kinds of spending, as the browser really paints them: in the boxes, in the ring, in the money flow and
// on the dots. By day, at night, and in the grey look. `tints.test.tsx` works the same out from the style files. Here every
// browser has to understand those files as well.

/** Which kinds have the same colour: the one that it has in Reminders and in the Calendar. */
const FAMILIES = {
  green: ['Housing', 'Bills & Utilities', 'Home'],
  orange: ['Groceries', 'Shopping', 'Restaurants'],
  teal: ['Transport', 'Travel'],
  pink: ['Health', 'Personal Care & Fitness', 'Pets', 'Charity & Gifts'],
  purple: ['Entertainment', 'Education', 'Subscriptions'],
  yellow: ['Insurance', 'Loans & Debt', 'Fees & Interest', 'Government & Taxes'],
  blue: ['Services', 'Left'],
  red: ['Immigration']
};
const familyOf = name => Object.keys(FAMILIES).find(hue => FAMILIES[hue].includes(name)) ?? 'gray';
const LOOKS = [['velvet', 'light'], ['velvet', 'dark'], ['monochrome', 'light'], ['monochrome', 'dark']];
const card = page => page.locator('.finance-card');

/** Runs in the page. Gives every tinted part with its name and its colour, and the words that stand on it. */
function painted(part) {
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  /** Red, green and blue as they are seen, whatever way the browser has to write a colour down. */
  const seen = (...colours) => {
    pen.clearRect(0, 0, 1, 1);
    for (const colour of colours) {
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
    }
    return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const paper = getComputedStyle(part).backgroundColor;
  const look = (one, name, by, words = []) => ({ name, colour: seen(paper, getComputedStyle(one)[by]), words: words.map(word => [word.textContent, seen(paper, getComputedStyle(one)[by], getComputedStyle(word).color)]) });
  const named = one => one.ariaLabel.match(/^(.+?),? \$/)[1];
  const token = name => seen(getComputedStyle(document.body).getPropertyValue(name));
  const hues = ['green', 'orange', 'teal', 'pink', 'purple', 'yellow', 'blue', 'red', 'gray'];
  const [tints, strong] = ['hue', 'dot'].map(kind => Object.fromEntries(hues.map(hue => [hue, token(`--${kind}-${hue}`)])));
  // Immigration stands out on purpose, so its areas have the strong red of the dot.
  tints.red = strong.red;
  const found = { paper: seen(paper), tints, strong, boxes: [], slices: [], bands: [], bars: [], dots: [] };
  for (const box of part.querySelectorAll('.finance-boxes > button')) found.boxes.push(look(box, named(box), 'backgroundColor', [...box.querySelectorAll('span')]));
  for (const row of part.querySelectorAll('.finance-beside button')) {
    const dot = row.querySelector('.dot');
    if (dot?.checkVisibility()) found.dots.push(look(dot, row.firstElementChild.textContent, 'backgroundColor'));
  }
  for (const side of part.querySelectorAll('.finance-flow-ends > ul')) {
    const bands = part.querySelectorAll(`.finance-flow-bands[data-side="${side.dataset.side}"] > path`);
    [...side.children].forEach((row, at) => {
      // What came in is blue, like what is left. Only what was there before is no button, and grey.
      const name = side.dataset.side === 'to' ? row.querySelector('.finance-flow-name').textContent : row.querySelector('button') ? 'Left' : '';
      found.bands.push(look(bands[at], name, 'fill', [...row.querySelectorAll('.finance-flow-name, .finance-flow-sum')]));
      found.bars.push(look(row.querySelector('i'), name, 'backgroundColor'));
    });
  }
  // The line around the chosen slice is drawn as well, and has no name.
  for (const slice of part.querySelectorAll('.finance-pie path[aria-label]')) found.slices.push(look(slice, named(slice), 'fill'));
  return found;
}

const light = part => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4);
const brightness = colour => colour.map(light).reduce((sum, part, at) => sum + part * [0.2126, 0.7152, 0.0722][at], 0);
function contrast(one, other) {
  const [high, low] = [brightness(one), brightness(other)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}
/** How far a colour is from grey: 0 is grey, and a strong colour has 100 and more. */
const strength = colour => Math.max(...colour) - Math.min(...colour);
/**
 * Which of these colours was mixed into the paper, and how much of it. Every tint lies on the straight way from the paper to
 * its colour, so the one whose way passes nearest is the right one.
 */
function mixedFrom(colour, paper, hues) {
  const away = colour.map((part, at) => part - paper[at]);
  return Object.entries(hues).map(([name, hue]) => {
    const way = hue.map((part, at) => part - paper[at]);
    const much = way.reduce((sum, part, at) => sum + part * away[at], 0) / way.reduce((sum, part) => sum + part * part, 0);
    return { name, much, beside: Math.hypot(...way.map((part, at) => part * much - away[at])) };
  }).sort((a, b) => a.beside - b.beside)[0];
}

/** The dot in this part has the colour of this name, at its full strength, as it is seen. */
export const dotIs = (part, hue) => part.locator('.dot').evaluate((dot, hue) => {
  const pen = Object.assign(document.createElement('canvas'), { width: 2, height: 1 }).getContext('2d', { willReadFrequently: true });
  [getComputedStyle(dot).backgroundColor, getComputedStyle(document.body).getPropertyValue(`--dot-${hue}`)].forEach((colour, at) => {
    pen.fillStyle = colour;
    pen.fillRect(at, 0, 1, 1);
  });
  const all = [...pen.getImageData(0, 0, 2, 1).data];
  return dot.checkVisibility() && all.slice(0, 4).every((part, at) => Math.abs(part - all[at + 4]) <= 1);
}, hue);

/** The colours of one chart in all looks: these `kinds` of parts. `add` writes down what is wrong. */
export async function inEveryLook({ page }, chart, kinds, add) {
  const body = page.locator('body');
  const before = await body.evaluate(one => [one.dataset.themePalette, one.dataset.activeMode]);
  const wear = ([palette, mode]) => body.evaluate((one, [palette, mode]) => Object.assign(one.dataset, { themePalette: palette, activeMode: mode }), [palette, mode]);
  for (const look of LOOKS) {
    await wear(look);
    await settled(page);
    const found = await card(page).evaluate(painted);
    const isGrey = look[0] === 'monochrome';
    for (const kind of kinds) {
      // In the grey look a dot says nothing, and may be left out.
      assert(found[kind].length > 2 || isGrey && kind === 'dots', `${chart}, ${look.join(' ')}: there are ${kind}`);
      for (const { name, colour, words } of found[kind]) {
        const where = `${chart}, ${look.join(' ')}: "${name}" of the ${kind}`;
        if (isGrey && strength(colour) > strength(found.paper) + 4) add(`${where} is not grey: ${colour}`);
        const mixed = mixedFrom(colour, found.paper, kind === 'dots' ? found.strong : found.tints);
        if (!isGrey && name && mixed.name !== familyOf(name)) add(`${where} is ${mixed.name} and not ${familyOf(name)}: ${colour}`);
        if (contrast(colour, found.paper) < 1.04) add(`${where} cannot be told from the card: ${colour}`);
        for (const [word, ink] of words) if (contrast(ink, colour) < 4.5) add(`${where}: "${word}" cannot be read, ${contrast(ink, colour).toFixed(2)}`);
      }
    }
  }
  await wear(before);
}
