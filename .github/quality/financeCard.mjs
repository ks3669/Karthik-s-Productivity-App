import assert from 'node:assert/strict';
import { until } from './account.mjs';
import { inEveryLook } from './financeLooks.mjs';
import { cents } from './financeStatements.mjs';
import { onTop, settled, stepsAreMade } from './leaves.mjs';

// The card with the five charts. What a chart says is counted again from the file of the bank, and what it leads to has
// to add up to what it said. `finance.mjs` calls this on its way, so every request is read here as well.

export const CHARTS = ['Where it went', 'In and out', 'Over time', 'Money flow', 'Day by day'];
/** What the switch says, what the page calls that time, and its first month. The statement ends in December. */
export const TIMES = [['Month', 'December 2026', '2026-12'], ['3 months', 'Oct to Dec 2026', '2026-10'], ['6 months', 'Jul to Dec 2026', '2026-07'], ['Year', 'Jan to Dec 2026', '2026-01']];

const amountsIn = words => (words.match(/-?\$[\d,]+(?:\.\d\d)?/g) ?? []).map(cents);

export const card = page => page.locator('.finance-card');
/** The line above the drawing. In two charts the longest it can become stands unseen behind it, so that nothing moves. */
const line = page => card(page).locator('.finance-reading:not([aria-hidden] *)');
export const reading = ({ page, words }) => words(line(page));
/** All parts of the drawing that can be pressed, without the list beside it, which says the same again. */
const parts = page => card(page).locator('button[aria-pressed]:not(.finance-beside *, .finance-card-head *)');

/** Amounts that end in "…" or behind the edge of their box. A long name may be cut off, an amount never. */
export const cutAmounts = page => card(page).evaluate(part => {
  const found = [];
  const text = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    if (!node.data.includes('$') || !node.parentElement.checkVisibility({ visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const { left, right } = range.getBoundingClientRect();
    for (let box = node.parentElement; box !== part.parentElement; box = box.parentElement) {
      const edge = box.getBoundingClientRect();
      if (getComputedStyle(box).overflowX !== 'visible' && (left < edge.left - 1 || right > edge.right + 1)) found.push(node.data.trim());
    }
  }
  return found;
});

/**
 * What is wrong with the names of the money flow: one that is cut off, one that leaves its own room or runs over a bar, a word
 * broken in two that is not wider than its whole side, or a band that runs behind its own words and is thinner than the letters. That looks like a line that crosses
 * them out. Only the name of a company may end in "…" or break. It can be pressed. This runs in the page and measures the drawn
 * letters. `scrollWidth` is no help: for a name that is a part of a text Firefox says how wide it is, and the other two say 0.
 */
export function wrongNames(part) {
  const px = number => Math.round(number * 10) / 10;
  const lettersOf = (node, from = 0, to = node.length) => {
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    return [...range.getClientRects()].filter(({ width }) => width > 0);
  };
  const around = all => ({ left: Math.min(...all.map(one => one.left)), right: Math.max(...all.map(one => one.right)), top: Math.min(...all.map(one => one.top)), bottom: Math.max(...all.map(one => one.bottom)) });
  /** The first box around these words that hides what stands outside of it, if some of them do. A part of a line never hides anything. */
  const hiddenBy = (node, { left, right, top, bottom }) => {
    for (let box = node.parentElement; box !== part.parentElement; box = box.parentElement) {
      const { display, overflowX, overflowY } = getComputedStyle(box);
      const edge = box.getBoundingClientRect();
      if (display === 'inline') continue;
      if (overflowX !== 'visible' && (left < edge.left - 1 || right > edge.right + 1)) return box;
      if (overflowY !== 'visible' && (top < edge.top - 4 || bottom > edge.bottom + 4)) return box;
    }
  };
  /** How wide these words would be in one line, in the strong letters of a pressed name. */
  const wideIn = (name, words) => {
    const pen = document.createElement('canvas').getContext('2d');
    pen.font = `600 ${getComputedStyle(name).fontSize} ${getComputedStyle(document.body).fontFamily}`;
    return pen.measureText(words).width;
  };
  /** As much as somebody needs who cannot open this browser. */
  const numbers = (row, name, letters) => {
    const { font, display } = getComputedStyle(name);
    const size = one => { const { width, height } = one.getBoundingClientRect(); return `${px(width)} x ${px(height)}`; };
    return `letters ${px(letters.right - letters.left)} x ${px(letters.bottom - letters.top)}, name ${size(name)}, row ${size(row)}, drawing ${size(row.closest('.finance-flow-drawing'))}, `
      + `scroll ${name.scrollWidth} x ${name.scrollHeight}, client ${name.clientWidth} x ${name.clientHeight}, ${display}, stacked ${row.dataset.stacked}, tall ${row.dataset.tall}, small ${row.dataset.small}, `
      + `text ${name.parentElement !== row}, in one line and strong ${px(wideIn(name, name.textContent))}, ${font.slice(0, 60)}`;
  };
  return [...part.querySelectorAll('.finance-flow-ends > ul')].flatMap(side => {
    const bands = [...part.querySelectorAll(`.finance-flow-bands[data-side="${side.dataset.side}"] > path`)];
    return [...side.children].flatMap(({ firstElementChild: row }, at) => {
      const isThin = row.querySelector('i').getBoundingClientRect().height < 11;
      // Only what is on the screen can be asked what lies there.
      if (isThin) row.scrollIntoView({ block: 'center' });
      const [name, sum] = ['name', 'sum'].map(one => row.querySelector(`.finance-flow-${one}`));
      const isCompany = side.dataset.side === 'from' && row.dataset.company === 'true';
      const [words, amount] = [name, sum].map(one => lettersOf(one.firstChild));
      const [ofName, all] = [around(words), around([...words, ...amount])];
      const [room, bar] = [row, row.querySelector('i')].map(one => one.getBoundingClientRect());
      const found = [];
      if (!isCompany) {
        if (hiddenBy(name.firstChild, ofName)) found.push('is cut off');
        if (side.dataset.side === 'to' ? all.left < room.left - 1 || all.right > bar.left + 1 : all.right > room.right + 1 || all.left < bar.right - 1) found.push('runs over a bar');
        if (all.top < room.top - 2 || all.bottom > room.bottom + 2) found.push('is higher than its room');
        const broken = [...name.textContent.matchAll(/\S+/g)].find(({ 0: word, index }) => {
          const pieces = lettersOf(name.firstChild, index, index + word.length);
          const wide = pieces.reduce((sum, { width }) => sum + width, 0);
          return wide < room.width - 15 && new Set(pieces.map(({ top }) => Math.round(top))).size > 1;
        });
        if (broken) found.push(`has "${broken[0]}" in two lines`);
      }
      // What "…" stands for is not drawn, so nothing can cross it out.
      const edge = name.getBoundingClientRect();
      const drawn = isCompany ? words.filter(({ bottom }) => bottom < edge.bottom + 4).map(({ left, right, top, bottom }) => ({ left, right: Math.min(right, edge.right), top, bottom })) : words;
      const isCrossed = isThin && [...drawn, ...amount].some(({ left, right, top, bottom }) => [0.02, 0.25, 0.5, 0.75, 0.98].some(across => [0.3, 0.5, 0.7].some(down =>
        document.elementsFromPoint(left + (right - left) * across, top + (bottom - top) * down).includes(bands[at]))));
      if (isCrossed) found.push('is crossed out by its band');
      return found.map(one => `"${name.textContent}" ${one} (${numbers(row, name, ofName)})`);
    });
  });
}
export const flowFaults = page => card(page).evaluate(wrongNames);

/**
 * The names of the money flow at every width from the smallest phone to a large one, in steps of four pixels, with letters up to
 * 130 %. A name that is cut only at a few widths hides from a walk that looks at one or two of them, and each browser draws the
 * same words a little wider or narrower. Gives everything that is wrong, each name once, with how often that was so.
 */
export async function wrongAtAnyWidth({ page }, where) {
  const began = Date.now();
  const before = page.viewportSize();
  const flow = card(page).locator('.finance-flow');
  const wide = [];
  for (const width of [320, 440]) {
    await page.setViewportSize({ ...before, width });
    wide.push(Math.floor(await flow.evaluate(one => one.getBoundingClientRect().width)));
  }
  /** The page hears of a new width with one picture and draws it with the next. */
  const draw = (width, letters) => flow.evaluate(async (one, [width, letters]) => {
    one.style.width = `${width}px`;
    document.documentElement.style.fontSize = letters;
    for (let i = 0; i < 3; i += 1) await new Promise(requestAnimationFrame);
  }, [width, letters]);
  const found = new Map();
  let many = 0;
  for (const letters of ['100%', '110%', '120%', '130%']) {
    await draw(wide[0] - 20, letters);
    for (let width = wide[0]; width <= wide[1]; width += 4) {
      await draw(width, letters);
      many += 1;
      if (!(await flowFaults(page)).length) continue;
      // On a busy machine a picture can be late. What is really wrong is still wrong a moment later.
      await page.waitForTimeout(150);
      for (const one of await flowFaults(page)) {
        const what = one.slice(0, one.indexOf(' ('));
        const { times = 0, first = `${width} px, letters ${letters}: ${one}` } = found.get(what) ?? {};
        found.set(what, { times: times + 1, first });
      }
    }
  }
  await flow.evaluate(one => { one.style.width = ''; document.documentElement.style.fontSize = ''; });
  await page.setViewportSize(before);
  console.log(`${where}: the names of the money flow at ${wide.join(' to ')} px, ${many} times in ${((Date.now() - began) / 1000).toFixed(1)} s`);
  return [...found.values()].map(({ times, first }) => `${where}, ${times} of ${many} times, first at ${first}`);
}

/** Says everything that was found at once, so that one round on a machine that nobody can look into shows all of it. */
export const nothingWrong = (wrong, words) => assert.equal(wrong.length, 0, `${words}. This is not so:\n  ${wrong.join('\n  ')}`);

/** A little more went out than came in. The money flow says so in whole words, also where the gap and the phone are small. */
export async function gapInWords(app) {
  const { page, name, screen } = app;
  await show(app, TIMES[0]);
  await choose(app, 'Money flow');
  for (const width of [screen.viewport.width, 320]) {
    await page.setViewportSize({ ...screen.viewport, width });
    await settled(page);
    assert.equal(await card(page).locator('[data-side="from"] > li > span').count(), 1, `${name}, ${width} wide: the money flow has the gap`);
    assert.deepEqual(await flowFaults(page), [], `${name}, ${width} wide: every name of a small gap can be read`);
    assert.deepEqual(await cutAmounts(page), [], `${name}, ${width} wide: no amount beside a small gap is cut off`);
  }
  await page.setViewportSize(screen.viewport);
  nothingWrong(await wrongAtAnyWidth(app, 'with a small gap'), `${name}: every name of the money flow can be read at any width`);
}

/** What came in and went out in the time that begins with this month. What a shop gives back was not spent, so it is no money in. */
function countedFrom(statement, month) {
  const lines = statement.filter(({ date, isOwn }) => date >= month && !isOwn);
  const total = some => some.reduce((sum, { amount }) => sum + amount, 0);
  const isIn = ({ amount, isReturn }) => amount > 0 && !isReturn;
  return { in: total(lines.filter(isIn)), out: -total(lines.filter(line => !isIn(line))) };
}

export async function choose({ page, press, name }, chart) {
  const button = card(page).getByRole('button', { name: /^Chart: / });
  if (await button.getAttribute('aria-label') === `Chart: ${chart}`) return;
  await press(button);
  await press(card(page).getByRole('option', { name: chart, exact: true }));
  await card(page).getByRole('button', { name: `Chart: ${chart}`, exact: true }).waitFor();
  assert.equal(await card(page).getByRole('listbox').count(), 0, `${name}: the list of charts is closed again`);
}

export async function show({ page, press, name, words }, [time, title]) {
  const button = page.getByRole('group', { name: 'How much time' }).getByRole('button', { name: time, exact: true });
  await press(button);
  await until(async () => await button.getAttribute('aria-pressed') === 'true', `${name}: the page shows ${time}`);
  const month = page.getByRole('combobox', { name: 'Month' });
  assert.equal(await month.evaluate(one => one.selectedOptions[0].textContent), title, `${name}: ${time} is ${title}`);
  assert.equal(await words(page.locator('.finance-count').last()), String(await linesOf(page)), `${name}: all lines of ${title} are below`);
}
/** How many lines the list has, also those that wait behind "Show all". */
export async function linesOf(page) {
  const more = page.locator('.finance-rest');
  return (await more.count()) ? Number((await more.innerText()).match(/[\d,]+/)[0].replaceAll(',', '')) : page.locator('.finance-day .finance-line').count();
}

const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
/**
 * How many pixels the three numbers on top leave over when all of them have cents. Less than nothing is how many are missing.
 * A copy of their row is measured, in the letters that this browser really draws. What the page itself measured is not asked.
 */
const spareWithCents = (page, amounts) => page.locator('.finance-sum > div:not(.finance-sum-room)').evaluate((row, words) => {
  const copy = row.cloneNode(true);
  copy.querySelectorAll('.finance-number').forEach((number, at) => { number.textContent = words[at]; });
  Object.assign(copy.style, { position: 'absolute', visibility: 'hidden', width: 'max-content', maxWidth: 'none', gridTemplateColumns: 'repeat(3, max-content)' });
  row.after(copy);
  const needed = copy.getBoundingClientRect().width;
  copy.remove();
  return row.getBoundingClientRect().width - needed;
}, amounts);

/**
 * In, out and left on top of the page. On a computer they always have cents. On a phone they have them wherever there is
 * room for all three, and where there is none, no one has them. Within one pixel either is right.
 */
export async function sumsAre({ page, name, screen }, { in: into, out }, title) {
  const where = `${name}, ${page.viewportSize().width} wide: in, out and left of ${title}`;
  const amounts = [into, out, into - out].map(amount => amount / 100);
  const [withCents, without] = [exact, whole].map(money => amounts.map(amount => money.format(amount)));
  const spare = await spareWithCents(page, withCents);
  const shown = (await page.locator('.finance-sum .finance-number').allInnerTexts()).map(one => one.trim());
  const room = `${Math.abs(spare).toFixed(1)} px ${spare < 0 ? 'missing' : 'to spare'}`;
  console.log(`${where}: ${shown.join(', ')}. With cents: ${room}`);
  if (screen.name === 'desktop' || spare > 1) assert.deepEqual(shown, withCents, `${where} have cents (${room})`);
  else if (spare < -1) assert.deepEqual(shown, without, `${where} have no cents (${room})`);
  else assert([withCents, without].some(one => one.join() === shown.join()), `${where} say ${shown.join(', ')}`);
}

/**
 * Every chart in every stretch of time: it can be read and pressed, and what it leads to is what it said. A press that
 * leads away goes down to the lines, so the way back to all of them is taken each time.
 */
export async function everyChart(app, statement, canUse) {
  const { page, press, name, words } = app;
  for (const time of TIMES) {
    await show(app, time);
    const counted = countedFrom(statement, time[2]);
    await sumsAre(app, counted, time[1]);
    for (const chart of CHARTS) {
      const where = `${name}, ${chart}, ${time[0]}`;
      await choose(app, chart);
      await settled(page);
      assert.match(await reading(app), /\$[\d,]+/, `${where}: the line above the drawing says an amount`);
      assert.deepEqual(await canUse(app, '.finance-card'), [], `${where}: everything can be read and pressed`);
      assert.deepEqual(await cutAmounts(page), [], `${where}: no amount is cut off`);
      await leads[chart](app, where, counted);
      const all = page.getByRole('button', { name: 'Show all lines', exact: true });
      await press(all);
      await all.waitFor({ state: 'detached' });
    }
  }
}

/** Presses what leads on. The heading of the list then has the keyboard, and its words say what the lines add up to. */
export async function follow({ page, press, name, words }, button, where) {
  await press(button);
  await until(() => page.evaluate(() => document.activeElement?.id === 'finance-lines'), `${where}: the way goes down to the lines`);
  const said = await words(page.locator('.finance-count').last());
  const lines = (await page.locator('.finance-day .finance-line .finance-number').allInnerTexts()).map(one => (one.startsWith('+') ? 1 : -1) * cents(one));
  if (!await page.locator('.finance-rest').count()) {
    const net = Math.abs(lines.reduce((sum, amount) => sum + amount, 0));
    const [one = 0, other = 0] = amountsIn(said);
    assert.equal(net, Math.abs(one - other), `${where}: the words of the list and its lines say the same`);
  }
  assert(name && lines.length > 0, `${where}: there are lines`);
  const [one = 0, other = 0] = amountsIn(said);
  return { all: amountsIn(said), net: Math.abs(one - other) };
}
export const way = (page, words) => line(page).getByRole('button', { name: words });

/**
 * A chart with one place after the other. Goes through all of them with an arrow key and gives what each says. A year has
 * 365 days, so the keys are sent from inside the page. `onlyKeys` presses the real ones.
 */
const along = (page, next = 'ArrowRight') => card(page).getByRole('slider').evaluate(async (plot, arrow) => {
  const press = async key => {
    plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await null;
  };
  const said = [];
  await press('Home');
  for (let left = Number(plot.ariaValueMax); left; left -= 1) {
    if (Number(plot.ariaValueNow) !== said.length + 1) throw new Error(`The key ${arrow} came to ${plot.ariaValueNow} and not to ${said.length + 1}`);
    said.push(plot.ariaValueText);
    await press(arrow);
  }
  return said;
}, next);
/** The place of the second highest amount. The highest is often on the very first day, and a mistake by one place would not show there. */
const secondOf = amounts => amounts.indexOf([...amounts].sort((a, b) => b - a)[1]);
/** So many pixels a press can be heard beside the finger: a whole one, and a bit for rounding. */
const BESIDE = 1.1;
/**
 * A press of the finger or the mouse on one of so many places, and the place that the chart has then. `isEnd` is true when
 * the first and the last stand at the very ends.
 *
 * Only Chromium hands on parts of a pixel. In Firefox and in Safari's engine the page hears of a whole one, and a day of a
 * year is narrower than that on a phone. So the page is asked where it heard the press. That has to be at most one pixel
 * away from the finger, and the chart has to have exactly the place that is there. Where the places are wide enough for a
 * finger to choose between them, it has to be the one that was meant.
 */
async function pressPlace({ page, screen }, at, many, isEnd, where) {
  const plot = card(page).getByRole('slider');
  await plot.scrollIntoViewIfNeeded();
  const { width, height } = await plot.boundingBox();
  // `part` is how far to the right it is, from 0 to 1.
  const placeAt = part => (isEnd ? Math.round(part * (many - 1)) : Math.min(many - 1, Math.floor(part * many)));
  const x = isEnd ? Math.min(width - 1, Math.max(1, (width * at) / (many - 1))) : (width * (at + 0.5)) / many;
  await plot.evaluate(part => {
    part.onpointerdown = part.onpointermove = ({ clientX }) => {
      const box = part.getBoundingClientRect();
      part.heardAt = (clientX - box.left) / box.width;
    };
  });
  await (screen.hasTouch ? plot.tap({ position: { x, y: height / 2 } }) : plot.click({ position: { x, y: height / 2 } }));
  const { heard, now } = await plot.evaluate(part => ({ heard: part.heardAt, now: Number(part.ariaValueNow) - 1 }));
  const said = `${where}: pressed at ${x.toFixed(2)} of ${width.toFixed(1)} px, heard at ${(heard * width).toFixed(2)}, meant place ${at} and got ${now} of ${many}`;
  assert(Math.abs(heard * width - x) <= BESIDE, `${said}: the press is heard where it was`);
  assert.equal(now, placeAt(heard), `${said}: the chart has the place below the finger`);
  if ([x - BESIDE, x + BESIDE].every(beside => placeAt(beside / width) === at)) assert.equal(now, at, `${said}: a place this wide is always met`);
  if (now !== at) console.log(`${said}. That is beside it, because a place is only ${(width / many).toFixed(2)} px wide`);
  return now;
}
/** Goes on to a place with the arrow keys. A mouse that still rests on the chart could be read out instead, so it leaves first. */
async function keysTo({ page, screen }, at, where) {
  const plot = card(page).getByRole('slider');
  const now = () => plot.evaluate(part => Number(part.ariaValueNow) - 1);
  if (!screen.hasTouch) await page.mouse.move(0, 0);
  for (let left = at - await now(); left; left -= Math.sign(left)) await plot.press(left > 0 ? 'ArrowRight' : 'ArrowLeft');
  assert.equal(await now(), at, `${where}: the arrow keys go to the place beside`);
}

/** Each side of "In and out" can be left out, but never both: the chart would be empty. */
async function switches({ page, press }, where) {
  const sides = ['Money in', 'Money out'].map(name => card(page).getByRole('button', { name, exact: true }));
  for (const [side, expected] of [[1, 'true false'], [0, 'false true'], [0, 'true true']]) {
    await press(sides[side]);
    const now = await Promise.all(sides.map(one => one.getAttribute('aria-pressed')));
    assert.equal(now.join(' '), expected, `${where}: money in and money out are there or not`);
  }
}

/** "Where it went" can be drawn as boxes or as a ring. */
async function drawnAs({ page, press, name }, shape) {
  const button = card(page).getByRole('group', { name: 'How it is drawn' }).getByRole('button', { name: shape, exact: true });
  await press(button);
  assert.equal(await button.getAttribute('aria-pressed'), 'true', `${name}: it is drawn as ${shape}`);
  await settled(page);
}

/**
 * The ring. Its biggest slice begins at the top and the others follow, each as long as its amount. So the amounts say where
 * every slice has to be, and a press there has to say that name and lead to lines that add up to it. `isWhole` presses them all.
 */
async function ring(app, where, out, isWhole) {
  const { page, press, words, screen } = app;
  await drawnAs(app, 'Pie');
  const drawing = card(page).locator('.finance-pie');
  assert.equal(amountsIn(await words(drawing))[0], out, `${where}: the sum in the middle is what went out`);
  const rows = (await card(page).locator('.finance-beside button').evaluateAll(all => all.map(one => [one.firstElementChild.textContent.trim(), one.children[1].textContent]))).map(([label, amount]) => ({ label, amount: cents(amount) }));
  assert.equal(rows.reduce((sum, { amount }) => sum + amount, 0), out, `${where}: all rows beside the ring together are what went out`);
  const svg = drawing.locator('svg');
  const { width } = await svg.boundingBox();
  // A second press on the chosen slice would go into it.
  const isChosen = async label => (await reading(app)).startsWith(`${label} `);
  let before = 0;
  const middles = rows.map(({ label, amount }) => {
    const turn = ((before + amount / 2) / out) * 2 * Math.PI;
    before += amount;
    return { label, amount, x: width / 2 + width * 0.4 * Math.sin(turn), y: width / 2 - width * 0.4 * Math.cos(turn), wide: (amount / out) * width * 0.8 * Math.PI };
  });
  for (const { label, amount, x, y } of middles.filter(({ wide }, at) => wide > 12 && (isWhole || at === 1))) {
    await settled(page);
    if (await isChosen(label)) continue;
    await (screen.hasTouch ? svg.tap({ position: { x, y } }) : svg.click({ position: { x, y } }));
    const said = await reading(app);
    assert(said.startsWith(`${label} `) && amountsIn(said)[0] === amount, `${where}: the slice of ${label} says so, and not "${said}"`);
  }
  // A slice that is thinner than a finger can be pressed in the list beside it.
  for (const at of [rows.length - 1, 1]) {
    const { label, amount } = rows[at];
    if (!await isChosen(label)) await press(card(page).locator('.finance-beside button').nth(at));
    assert.equal(amountsIn(await reading(app))[0], amount, `${where}: the row of ${label} says what its slice has`);
  }
  assert.equal((await follow(app, way(page, 'Show these lines'), where)).net, rows[1].amount, `${where}: the lines of the second slice add up to it`);
}

/** The kinds have their colours in all looks, in the boxes, in the ring and in the money flow, and every word can be read. */
export async function coloursAre(app) {
  const { page, name, screen } = app;
  const wrong = [];
  const add = one => wrong.push(one);
  await show(app, TIMES[0]);
  await choose(app, 'Where it went');
  await drawnAs(app, 'Boxes');
  await inEveryLook(app, 'The boxes', screen.hasTouch ? ['boxes'] : ['boxes', 'dots'], add);
  await drawnAs(app, 'Pie');
  await inEveryLook(app, 'The ring', ['slices', 'dots'], add);
  await drawnAs(app, 'Boxes');
  await choose(app, 'Money flow');
  await inEveryLook(app, 'The money flow', ['bands', 'bars'], add);
  nothingWrong(wrong, `${name}: every kind has its colour, and every word on it can be read`);
}

/** One press in each chart that leads to its lines. */
const leads = {
  async 'Where it went'(app, where, { out }) {
    const { page, press } = app;
    const labels = await parts(page).evaluateAll(all => all.map(one => one.ariaLabel));
    const amounts = labels.map(label => amountsIn(label)[0]);
    assert.equal(amounts.reduce((sum, amount) => sum + amount, 0), out, `${where}: all boxes together are what went out`);
    await press(parts(page).nth(1));
    assert.equal(amountsIn(await reading(app))[0], amounts[1], `${where}: the line says what the box says`);
    assert.equal((await follow(app, way(page, 'Show these lines'), where)).net, amounts[1], `${where}: the lines of the second box add up to it`);
    await ring(app, where, out, where.endsWith('Month'));
    await drawnAs(app, 'Boxes');
  },
  async 'In and out'(app, where, counted) {
    const { page } = app;
    const steps = (await along(page)).map(amountsIn);
    for (const [at, side] of ['in', 'out'].entries())
      assert.equal(steps.reduce((sum, step) => sum + (step[at] ?? 0), 0), counted[side], `${where}: money ${side} of all columns together`);
    await switches(app, where);
    // The week or month in which most went out.
    const most = steps.reduce((best, [, out = 0], at) => (out > (steps[best][1] ?? 0) ? at : best), 0);
    assert.equal(await pressPlace(app, most, steps.length, false, where), most, `${where}: the press meets its columns`);
    assert.deepEqual(amountsIn(await reading(app)), steps[most], `${where}: the line says what the pressed columns say`);
    assert.equal((await follow(app, way(page, /^Show this (week|month)$/), where)).net, Math.abs(steps[most][2]), `${where}: its lines add up to it`);
  },
  async 'Over time'(app, where, counted) {
    const { page, press } = app;
    for (const [name, sum] of [['Money in', counted.in], ['What is left', counted.in - counted.out], ['Money out', counted.out]]) {
      await press(card(page).getByRole('button', { name: /^What the line follows: / }));
      await press(card(page).getByRole('option', { name, exact: true }));
      await settled(page);
      const days = await along(page);
      assert.equal(amountsIn(days.at(-1))[0], sum, `${where}: the line of "${name}" ends at the number on top of the page`);
      if (name !== 'Money out') continue;
      const up = days.map((words, at) => amountsIn(words)[0] - (at ? amountsIn(days[at - 1])[0] : 0));
      const most = secondOf(up);
      const pressed = await pressPlace(app, most, days.length, true, where);
      const dayAndSum = words => [words.match(/^Up to (\w+, \w+ \d+)/)[1], amountsIn(words)[0]];
      assert.deepEqual(dayAndSum(await reading(app)), dayAndSum(days[pressed]), `${where}: the line says what the pressed day says`);
      // No finger can choose between two days on the same pixel. So the arrow keys go on to the one whose lines are looked at.
      if (pressed !== most) await keysTo(app, most, where);
      assert.deepEqual(dayAndSum(await reading(app)), dayAndSum(days[most]), `${where}: the line says what the day of the second highest amount says`);
      assert.equal((await follow(app, way(page, /^Show this day, /), where)).net, up[most], `${where}: the lines of that day add up to what it changed`);
    }
  },
  async 'Money flow'(app, where, counted) {
    const { page } = app;
    assert.deepEqual(await flowFaults(page), [], `${where}: every name can be read`);
    const labels = await parts(page).evaluateAll(all => all.map(one => [one.closest('ul').ariaLabel, one.ariaLabel]));
    for (const [side, whole] of [['Came from', counted.in], ['Went to', counted.out]])
      assert.equal(labels.filter(([at]) => at === side).reduce((sum, [, label]) => sum + amountsIn(label)[0], 0), whole, `${where}: "${side}" adds up`);
    // The biggest source and the biggest use.
    for (const at of [0, labels.findIndex(([side]) => side === 'Went to')]) {
      const amount = amountsIn(labels[at][1])[0];
      assert.equal((await follow(app, parts(page).nth(at), where)).net, amount, `${where}: "${labels[at][1]}" leads to its lines`);
    }
  },
  async 'Day by day'(app, where, { out }) {
    const { page, press } = app;
    const days = await along(page, where.endsWith('Month') ? 'ArrowRight' : 'ArrowDown');
    const amounts = days.map(words => (/more came back/.test(words) ? -1 : 1) * (amountsIn(words)[0] ?? 0));
    assert.equal(amounts.reduce((sum, amount) => sum + amount, 0), out, `${where}: all days together are what went out`);
    const squares = card(page).locator('[data-day]');
    assert.equal(await squares.count(), days.length, `${where}: every day has a square`);
    // All of the time can be seen at once, and no square is only a dot.
    const { least, isOut } = await squares.evaluateAll(all => {
      const room = all[0].closest('.finance-card').getBoundingClientRect();
      const boxes = all.map(one => one.getBoundingClientRect());
      return { least: Math.min(...boxes.map(({ width }) => width)), isOut: boxes.some(({ left, right }) => left < room.left || right > room.right) };
    });
    assert(least >= 9.5 && !isOut, `${where}: every square is in the card, and the smallest is ${least} wide`);
    const most = secondOf(amounts);
    await press(squares.nth(most));
    assert.equal(amountsIn(await reading(app))[0], amounts[most], `${where}: the line says what was spent on that day`);
    assert.equal((await follow(app, way(page, 'Show this day'), where)).net, amounts[most], `${where}: its lines add up to it`);
  }
};

/** What a chart says about each kind of spending, by its name. */
const kinds = page => parts(page).evaluateAll(all => Object.fromEntries(all.filter(one => one.closest('ul')?.ariaLabel !== 'Came from')
  .map(one => one.ariaLabel.match(/^(.+?),? (\$[\d,.]+\d)/).slice(1))));

/** Somebody says what a line is. The charts are right at once, without a new start, and as it was counted from the file. */
export async function chartFollows(app, chart, correct, exportedLines) {
  const { page, name } = app;
  await choose(app, chart);
  const before = await kinds(page);
  await correct();
  const after = await kinds(page);
  assert.notDeepEqual(after, before, `${name}: the chart changes with the category, at once`);
  const sums = {};
  for (const { date, description, category, amount } of await exportedLines()) {
    if (!date.startsWith('2026-12')) continue;
    // The statement of that card is not here. So its payment has a name of its own in the charts, and is no category of a line.
    const kind = description.startsWith('Payment to Chase card') ? 'Credit card' : category || 'No category';
    sums[kind] = (sums[kind] ?? 0) - amount;
  }
  for (const [label, amount] of Object.entries(after)) if (!['Everything else', 'Left'].includes(label)) assert.equal(cents(amount), sums[label], `${name}: "${label}" is what its lines add up to`);
}

/** On the calendar with that day, and back. The page has the same chart and the same time as before, also after a new start. */
export async function dayInCalendar(app) {
  const { page, press, go, name } = app;
  await show(app, TIMES[1]);
  await choose(app, 'Day by day');
  await press(card(page).locator('[data-day="2026-12-09"]'));
  await press(way(page, 'Open in calendar'));
  // That day also stands on the card, so the card has to be gone, and the calendar has to have this day open.
  await card(page).waitFor({ state: 'detached' });
  // On a phone it is a page of its own that lies on top.
  await page.locator('.cal-day.is-open[data-day="2026-12-09"]').or(onTop(page).getByText(/\bDec(ember)? 9\b/)).first().waitFor();
  if (await onTop(page).count()) {
    await press(onTop(page).locator('.leaf-back'));
    await page.locator('.leaf-place').first().waitFor({ state: 'detached' });
  }
  // Safari's engine makes the step back a moment later, and it would lead away from Finance again.
  await stepsAreMade(page);
  await go('Finance', card(page));
  assert.equal(await card(page).getByRole('button', { name: 'Chart: Day by day', exact: true }).count(), 1, `${name}: the chart is still the same`);
  await page.reload();
  await card(page).getByRole('button', { name: 'Chart: Day by day', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '3 months', exact: true }).getAttribute('aria-pressed'), 'true', `${name}: and so is the time`);
}

/** Somebody who has asked this device for less motion gets each chart at once: nothing fades, grows or slides in. */
export async function withLessMotion({ page, name }) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const chart of CHARTS) {
    await card(page).getByRole('button', { name: /^Chart: / }).click();
    await card(page).getByRole('option', { name: chart, exact: true }).click();
    const moving = await card(page).evaluate(part => part.getAnimations({ subtree: true }).filter(({ effect }) => effect.getComputedTiming().endTime > 20).length);
    assert.equal(moving, 0, `${name}: nothing moves when ${chart} comes`);
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // A phone has no mouse. The one that pressed here would rest on the charts that come next, and they read out what it points at.
  await page.mouse.move(0, 0);
}

/**
 * Whatever is read out above a drawing, the card keeps its height. So nothing moves away under a finger. Also on the smallest
 * phones, and with larger letters, where the words need one line more. Every size, time and chart is looked at before it fails.
 */
export async function staysPut(app, statement) {
  const { page, name } = app;
  const { width, height } = page.viewportSize();
  const wrong = [];
  for (const [size, letters] of [[{ width, height }, ''], [{ width: 320, height: 640 }, '130%']]) {
    await page.setViewportSize(size);
    await page.evaluate(letters => { document.documentElement.style.fontSize = letters; }, letters);
    for (const time of [TIMES[0], TIMES[3]]) {
      await show(app, time);
      await sumsAre(app, countedFrom(statement, time[2]), time[1]).catch(error => {
        if (error.code !== 'ERR_ASSERTION') throw error;
        wrong.push(error.message);
      });
      for (const chart of CHARTS) {
        await choose(app, chart);
        await settled(page);
        const where = `${name}, ${size.width} wide, letters ${letters || '100%'}, ${chart}, ${time[0]}`;
        if (chart === 'Money flow') wrong.push(...(await flowFaults(page)).map(one => `${where}: ${one}`));
        if (chart === 'Money flow' && !letters) wrong.push(...await wrongAtAnyWidth(app, `${name}, ${time[0]}`));
        const high = () => card(page).evaluate(part => Math.round(part.getBoundingClientRect().height));
        const all = [await high()];
        await card(page).getByRole('slider').or(card(page).locator('button[aria-pressed][tabindex="0"]:not(.finance-beside *)')).first().focus();
        for (const key of ['End', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'Home', 'ArrowRight', 'ArrowDown']) {
          await page.keyboard.press(key);
          all.push(await high());
        }
        if (new Set(all).size > 1) wrong.push(`${where}: the card does not keep its height: ${all.join(', ')}`);
      }
    }
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await page.setViewportSize({ width, height });
  nothingWrong(wrong, `${name}: every chart keeps its height, and every name and number has room`);
}

/** Without a mouse: the switch, the name of the chart, and each chart with one stop, the arrow keys and Enter. */
export async function onlyKeys({ page, name, words }) {
  const key = (...keys) => keys.reduce((before, one) => before.then(() => page.keyboard.press(one)), Promise.resolve());
  const focused = () => page.evaluate(() => ({ label: document.activeElement?.ariaLabel, text: document.activeElement?.textContent?.trim(), isOption: document.activeElement?.role === 'option' }));
  const button = card(page).getByRole('button', { name: /^Chart: / });

  /** From the line above a drawing into it, along its parts, and with Enter on to the lines of the last one. */
  const through = async chart => {
    await settled(page);
    const first = await reading({ page, words });
    await intoDrawing(page, key);
    const [stop, said] = [(await focused()).label, []];
    // To the other side first, and there both up and down: the first box can be as high as the drawing, and the next one lie at an end.
    for (const arrow of ['ArrowRight', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowLeft']) {
      await key(arrow);
      said.push(await reading({ page, words }));
    }
    assert(new Set([first, ...said]).size > 2, `${name}: the arrow keys go through ${chart}, which began at ${stop} and said ${said.join(' | ')}`);
    // A day on which nothing went out leads nowhere, so the keyboard goes on to one that does.
    for (let i = 0; i < 9 && ['Over time', 'Day by day'].includes(chart) && !await way(page, /^Show this day/).count(); i += 1) await key('ArrowLeft');
    await key('Enter');
    await until(() => page.evaluate(() => document.activeElement?.id === 'finance-lines'), `${name}: Enter leads from ${chart} to its lines`);
    await page.getByRole('button', { name: 'Show all lines', exact: true }).focus();
    await key('Enter');
  };

  // A mouse that only rests on a chart is read out before the keyboard. Here there is none, so it goes out of the way.
  await page.mouse.move(0, 0);
  await page.getByRole('group', { name: 'How much time' }).getByRole('button', { name: 'Month', exact: true }).focus();
  await key('Tab', 'Enter');
  assert.equal(await page.getByRole('button', { name: '3 months', exact: true }).getAttribute('aria-pressed'), 'true', `${name}: the Enter key switches the time`);
  assert.equal((await focused()).text, '3 months', `${name}: and the keyboard stays there`);

  await button.focus();
  for (const chart of CHARTS) {
    await key('ArrowDown');
    assert.equal((await focused()).isOption, true, `${name}: an arrow key opens the list of charts`);
    await key('Home', ...Array(CHARTS.indexOf(chart)).fill('ArrowDown'), 'Enter');
    assert.equal((await focused()).label, `Chart: ${chart}`, `${name}: Enter takes ${chart}, and the keyboard is back on its name`);
    await through(chart);
    if (chart === 'Where it went') {
      const [boxes, pie] = ['Boxes', 'Pie'].map(shape => card(page).getByRole('button', { name: shape, exact: true }));
      await pie.focus();
      await key('Enter');
      assert.equal(await pie.getAttribute('aria-pressed'), 'true', `${name}: Enter draws it as a ring`);
      await through('the ring');
      await boxes.focus();
      await key('Enter');
    }
    await button.focus();
  }
  await key('ArrowDown', 'ArrowUp', 'Escape');
  assert.equal((await focused()).label, `Chart: ${CHARTS.at(-1)}`, `${name}: Escape closes the list and changes nothing`);
  assert.equal(await card(page).getByRole('listbox').count(), 0, `${name}: the list is closed`);
}
/** The Tab key goes from the name over the buttons of the line into the drawing. That has one stop. */
async function intoDrawing(page, key) {
  const isInside = () => page.evaluate(() => Boolean(document.activeElement?.closest('.finance-card') && !document.activeElement.closest('.finance-card-head, .finance-reading')));
  for (let i = 0; i < 5 && !await isInside(); i += 1) await key('Tab');
  assert(await isInside(), 'the Tab key comes into the drawing');
}

/**
 * Notes from now on where everything of the page stands, picture by picture. After an import the model names companies and
 * categories one moment later, and a finger may already be on its way to something.
 */
export async function watchPlaces(page) {
  await page.evaluate(() => {
    const seen = window.placesSeen = [];
    const look = () => {
      const top = document.querySelector('.finance').getBoundingClientRect().top;
      const all = [...document.querySelectorAll('.finance :is(h1, h2, h3, .seg, .finance-month, .finance-sum > *, .finance-card, .drawer, .finance-tools, .finance-line)')]
        .filter(one => one.checkVisibility()).map(one => {
          const box = one.getBoundingClientRect();
          return `${one.id || one.className.split(' ').at(-1) || one.tagName} at ${Math.round(box.top - top)}, ${Math.round(box.height)} high`;
        });
      if (JSON.stringify(all) !== JSON.stringify(seen.at(-1))) seen.push(all);
      if (window.placesSeen === seen) requestAnimationFrame(look);
    };
    look();
  });
}
export async function nothingMoved({ page, name }) {
  const seen = await page.evaluate(() => {
    const all = window.placesSeen;
    window.placesSeen = null;
    return all;
  });
  const [first, ...others] = seen;
  const moved = others.flatMap(all => first.flatMap((one, at) => (one === all[at] ? [] : [`${one}, then ${all[at]}`])).slice(0, 3));
  assert.deepEqual(moved, [], `${name}: nothing moves when the model answers`);
  assert(first.length > 10 && others.every(all => all.length === first.length), `${name}: and nothing comes or goes`);
}
