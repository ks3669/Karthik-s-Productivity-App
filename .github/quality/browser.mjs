// An experiment, not for main. In Safari's engine on Linux the new Home sometimes gives no new frame for ten seconds.
// Which part of the picture does it? Every version of the page is opened many times, and asked how long it takes until
// something on it could be pressed.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import playwright from 'playwright';

const name = process.env.BROWSER ?? 'chromium';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const OFF = '{ filter: none !important; mask: none !important; mask-image: none !important; -webkit-mask-image: none !important }';
const VERSIONS = {
  reminders: { view: 'reminder' },
  colours: { backdrop: 'colors' },
  picture: {},
  'sky only': { css: '.sea { display: none !important }' },
  'no filters': { css: `.sea, .sea * ${OFF}` },
  'no fade': { css: '.sea, .sea *, .home, .home * { animation: none !important; transition: none !important }' },
  'no stars': { css: '.sea-stars { display: none !important }' },
  'no hills': { css: '.sea-hills { display: none !important }' },
  'no shadows': { css: '.home *, .ws-bar * { text-shadow: none !important; box-shadow: none !important }' }
};
const TIMES = name === 'chromium' ? 2 : 36;

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://site');
  const [, version, ...rest] = url.pathname.split('/');
  const asked = VERSIONS[decodeURIComponent(version)] ? '/' + rest.join('/') : url.pathname;
  const file = asked === '/' ? '/index.html' : asked;
  let body = await readFile(join('dist', file)).catch(() => null);
  if (body === null) return response.writeHead(404).end();
  if (file === '/index.html') body = String(body).replace('</head>', `<style>${VERSIONS[decodeURIComponent(version)]?.css ?? ''}</style></head>`);
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
}).listen(0, '127.0.0.1');
await new Promise(done => server.once('listening', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright[name].launch();
const seen = Object.fromEntries(Object.keys(VERSIONS).map(version => [version, []]));
const stuck = [];

/** In the page: how long until three frames came, and how often a timer rang meanwhile. */
const frames = most => new Promise(done => {
  const from = performance.now();
  let ticks = 0;
  let count = 0;
  const timer = setInterval(() => { ticks += 1; }, 20);
  const end = ms => { clearInterval(timer); done({ ms: Math.round(ms), ticks, count, hidden: document.hidden, running: document.getAnimations().map(one => one.animationName ?? one.transitionProperty ?? '?').slice(0, 6) }); };
  const next = () => { count += 1; if (count === 3) end(performance.now() - from); else requestAnimationFrame(next); };
  requestAnimationFrame(next);
  setTimeout(() => end(-1), most);
});

async function once(version) {
  const { view = 'home', backdrop = 'picture' } = VERSIONS[version];
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.addInitScript(chosen => {
    window.requestIdleCallback = () => 0;
    try {
      localStorage.setItem('karthik_playground_seed10_v1', 'done');
      localStorage.setItem('karthik_playground_settings_v1', JSON.stringify({ backdrop: chosen, updatedAt: 1 }));
    } catch { /* No storage yet. */ }
  }, backdrop);
  const page = await context.newPage();
  await page.goto(`${origin}/${encodeURIComponent(version)}/#${view}`);
  await page.locator('.ws-shell').waitFor();
  const start = Date.now();
  const error = await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).first().click({ trial: true, timeout: 7000 }).then(() => null, one => one);
  seen[version].push(error ? 99_999 : Date.now() - start);
  if (error) {
    const after = await Promise.race([page.evaluate(frames, 3000), new Promise(done => setTimeout(done, 9000, 'no answer at all'))]);
    await page.screenshot({ timeout: 5000 }).catch(() => {});
    const later = await Promise.race([page.evaluate(frames, 3000), new Promise(done => setTimeout(done, 9000, 'no answer at all'))]);
    stuck.push(`${version}: after it ${JSON.stringify(after)}, after a picture ${JSON.stringify(later)}, sea ${await page.locator('.sea').count().catch(() => '?')}`);
  }
  await context.close();
}

if (name !== 'firefox') {
  const jobs = Array.from({ length: TIMES }, () => Object.keys(VERSIONS)).flat();
  await Promise.all(Array.from({ length: 7 }, async () => {
    while (jobs.length) { const version = jobs.shift(); await once(version).catch(error => { stuck.push(`${version}: ${error.message.slice(0, 200)}`); }); }
  }));
  for (const [version, all] of Object.entries(seen)) {
    const good = all.filter(ms => ms < 99_999).sort((one, other) => one - other);
    console.log(`RESULT ${version.padEnd(12)} opened ${all.length}, stood still ${all.length - good.length}, middle ${good[good.length >> 1]} ms, slowest ${good.at(-1)} ms`);
  }
  for (const line of stuck) console.log('STUCK', line);
}
await browser.close();
server.close();
