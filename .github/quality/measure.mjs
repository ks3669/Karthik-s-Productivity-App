import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

// How long the app takes to come up on a slow phone and how much work it is there: as it is on main, and as it is here.
// Both are built and served in the same way, with made-up work.
const TYPES = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png', json: 'application/json' };
const SLOW = { offline: false, latency: 150, downloadThroughput: 1_600_000 / 8, uploadThroughput: 750_000 / 8 };

function buildMain() {
  const to = '/tmp/app-on-main';
  if (!existsSync(to)) {
    execFileSync('git', ['fetch', '--depth=1', 'origin', 'main'], { stdio: 'inherit' });
    execFileSync('git', ['worktree', 'add', '--detach', to, 'FETCH_HEAD'], { stdio: 'inherit' });
    symlinkSync(join(process.cwd(), 'node_modules'), join(to, 'node_modules'));
    execFileSync('npx', ['vite', 'build', '--logLevel', 'warn'], { cwd: to, stdio: 'inherit' });
  }
  return join(to, 'dist');
}
async function serve(dist) {
  const packed = new Map();
  const server = createServer((request, answer) => {
    const path = new URL(request.url, 'http://x').pathname;
    if (path.startsWith('/api/')) return answer.writeHead(401, { 'content-type': 'application/json' }).end('{}');
    const file = path !== '/' && existsSync(join(dist, path)) ? join(dist, path) : join(dist, 'index.html');
    if (!packed.has(file)) packed.set(file, gzipSync(readFileSync(file)));
    const type = TYPES[file.split('.').at(-1)] ?? 'application/octet-stream';
    answer.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip', 'cache-control': 'no-store' }).end(packed.get(file));
  });
  await new Promise(done => server.listen(0, done));
  return { origin: `http://localhost:${server.address().port}`, stop: () => server.close() };
}
const middle = numbers => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

/** Watches every frame and says how long the longest took and how many came late. */
const WATCH = () => {
  const own = window.watched = { frames: [], last: performance.now(), on: true };
  const step = now => {
    own.frames.push(now - own.last);
    own.last = now;
    if (own.on) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};
const READ = () => {
  window.watched.on = false;
  const frames = window.watched.frames.slice(1);
  return { count: frames.length, longest: Math.round(Math.max(...frames)), late: frames.filter(ms => ms > 50).length };
};

async function openPhone(browser, origin, saved, now, slowness, isSlowNet) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
    serviceWorkers: 'block', timezoneId: 'America/Chicago', locale: 'en-US' });
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  await page.clock.setFixedTime(now).catch(() => {});
  await page.addInitScript(all => { for (const [key, value] of Object.entries(all)) localStorage.setItem(key, JSON.stringify(value)); }, saved);
  await page.addInitScript(() => {
    window.long = 0;
    new PerformanceObserver(list => { for (const one of list.getEntries()) window.long += Math.max(0, one.duration - 50); }).observe({ type: 'longtask', buffered: true });
    new PerformanceObserver(list => { for (const one of list.getEntries()) if (one.name === 'first-contentful-paint') window.paint = one.startTime; }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver(list => { const one = list.getEntries().at(-1); window.largest = one.startTime; (window.which ??= []).push(`${one.element?.tagName}.${one.element?.className} ${Math.round(one.startTime)} ${one.size}`); }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  if (isSlowNet) await cdp.send('Network.emulateNetworkConditions', SLOW);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slowness });
  let bytes = 0;
  cdp.on('Network.loadingFinished', ({ encodedDataLength }) => { bytes += encodedDataLength; });
  const work = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]));
  return { context, page, cdp, work, bytes: () => bytes, origin };
}

let whichLargest;
async function load(browser, origin, saved, now) {
  const { context, page, bytes, work } = await openPhone(browser, origin, saved, now, 6, true);
  const begin = Date.now();
  await page.goto(origin, { waitUntil: 'commit' });
  await page.locator('h1').first().waitFor();
  const seen = Date.now() - begin;
  const first = bytes();
  // Ready: the button that somebody presses first does something.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1500);
  const { first: paint, largest, long, which } = await page.evaluate(() => ({
    first: window.paint ?? 0, largest: window.largest ?? 0, long: window.long, which: window.which
  }));
  whichLargest = which;
  const { JSHeapUsedSize, TaskDuration, ScriptDuration } = await work();
  await context.close();
  return { seen, first, all: bytes(), paint, largest, long, memory: JSHeapUsedSize, task: TaskDuration * 1000, script: ScriptDuration * 1000 };
}

async function move(browser, origin, saved, now, steps) {
  const { context, page, work } = await openPhone(browser, origin, saved, now, 4, false);
  await page.goto(origin);
  await page.locator('h1').first().waitFor();
  await page.waitForTimeout(2500);
  const said = {};
  for (const [name, act, ms = 700] of steps) {
    try {
      const before = await work();
      await page.evaluate(WATCH);
      await act(page);
      await page.waitForTimeout(ms);
      const frames = await page.evaluate(READ);
      const after = await work();
      const took = key => Math.round((after[key] - before[key]) * 1000);
      said[name] = { ...frames, work: took('TaskDuration'), script: took('ScriptDuration'), layout: took('LayoutDuration') + took('RecalcStyleDuration'), layouts: after.LayoutCount - before.LayoutCount };
    } catch (error) {
      said[name] = { failed: String(error.message).split('\n')[0] };
    }
  }
  await context.close();
  return said;
}

const tab = name => page => page.locator(`.ws-mobile-tab`).filter({ hasText: name }).first().tap();
const named = name => page => page.getByRole('button', { name }).filter({ visible: true }).first().tap();
const back = page => page.locator('.leaf-place.is-top .leaf-back').tap();
const STEPS = {
  main: [
    ['rest on Home', async () => {}, 3000], ['Home to Reminders', tab('Reminders')], ['to the calendar', named(/calendar/i)], ['next month', named(/^Next (week|month)/)],
    ['back to Home', tab('Home')], ['Home to Notes', tab('Notes')], ['open a note', page => page.getByText('Grading rules').first().tap()]
  ],
  here: [
    ['rest on Home', async () => {}, 3000], ['Home to Reminders', tab('Reminders')], ['to the calendar', tab('Calendar')], ['next month', named(/^Next month/)],
    ['back to Home', tab('Home')], ['Home to Notes', tab('Notes')], ['open a note', page => page.getByText('Grading rules').first().tap()], ['Home again', tab('Home')],
    ['today opens', page => page.locator('.home-count').tap()], ['a reminder opens on it', page => page.locator('.leaf-place.is-top .row-title').nth(1).tap()],
    ['its note opens on it', page => page.locator('.leaf-place.is-top .opened-note').tap()], ['back', back], ['back', back], ['back to Home by the arrow', back],
    ['Start now', page => page.locator('.home-start').tap()]
  ]
};

export async function measure(browser, saved, now) {
  const sites = { main: await serve(buildMain()), here: await serve('dist') };
  const loads = { main: [], here: [] };
  const largest = {};
  // One after the other, so a busy moment of the machine hits both.
  for (let round = 0; round < 5; round += 1) {
    for (const name of ['main', 'here']) { loads[name].push(await load(browser, sites[name].origin, saved, now)); largest[name] = whichLargest; }
  }
  for (const name of ['main', 'here']) {
    const all = Object.fromEntries(Object.keys(loads[name][0]).map(key => [key, Math.round(middle(loads[name].map(one => one[key])))]));
    console.log(`MEASURE|load|${name}|${JSON.stringify(all)}`);
    console.log(`MEASURE|largest|${name}|${JSON.stringify(largest[name])}`);
  }
  for (const name of ['main', 'here', 'main', 'here']) {
    const said = await move(browser, sites[name].origin, saved, now, STEPS[name]);
    for (const [step, what] of Object.entries(said)) console.log(`MEASURE|move|${name}|${step}|${JSON.stringify(what)}`);
  }
  Object.values(sites).forEach(site => site.stop());
}
