// An experiment, not for main. In Safari's engine on Linux the new Home sometimes gives no new frame for ten seconds.
// Which part of the picture does it? Every version of the page is opened many times, and asked how long it takes until
// something on it could be pressed.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import playwright from 'playwright';

const name = process.env.BROWSER ?? 'chromium';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const no = what => ({ css: `${what} { display: none !important }` });
const LINES = `.sea-stars { opacity: 1 !important }
  .sea-stars > path, .sea-glints > path, .sea-light > path { opacity: 1 !important }
  .sea-stars > path { stroke-opacity: calc(var(--air-stars) * 0.28) } .sea-stars > :nth-child(2) { stroke-opacity: calc(var(--air-stars) * 0.5) } .sea-stars > :nth-child(3) { stroke-opacity: calc(var(--air-stars) * 0.6) }
  .sea-glints > path { stroke-opacity: 0.17 } .sea-glints > :nth-child(2) { stroke-opacity: 0.11 } .sea-glints > :nth-child(3) { stroke-opacity: 0.05 }
  .sea-light > path { stroke-opacity: 0.5 } .sea-light > :nth-child(2) { stroke-opacity: 0.24 } .sea-light > :nth-child(3) { stroke-opacity: 0.08 }`;
const ISLE = '.sea-far-isle { filter: none !important }';
const BOAT = '.sea-boat > svg + svg { mask-image: none !important; opacity: 1 !important; fill-opacity: 0.17 }';
const VERSIONS = {
  colours: { backdrop: 'colors' },
  picture: {},
  'no sea': no('.sea'),
  'no stars': no('.sea-stars'),
  'no glints': no('.sea-glints'),
  'no light': no('.sea-light'),
  'no orb': no('.sea-orb'),
  'no hills': no('.sea-hills'),
  'no start isle': no('.sea-isle.is-start'),
  'no far isle': no('.sea-isle.is-far'),
  'no boat': no('.sea-way'),
  'no text shadow': { css: '.home *, .ws-bar * { text-shadow: none !important }' },
  'fix lines': { css: LINES },
  'fix lines+isle': { css: LINES + ISLE },
  'fix all three': { css: LINES + ISLE + BOAT }
};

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
/** In the page: paints the whole picture anew, again and again, and says how long one time takes. */
const again = async times => {
  const area = document.querySelector('.sky') ?? document.querySelector('.home');
  const frame = () => new Promise(requestAnimationFrame);
  const all = [];
  for (let i = 0; i < times; i += 1) {
    await frame();
    const from = performance.now();
    area.style.backgroundColor = i % 2 ? 'rgb(1 2 3)' : 'rgb(3 2 1)';
    await frame();
    await frame();
    all.push(performance.now() - from);
  }
  return all;
};
const middle = all => Math.round([...all].sort((one, other) => one - other)[all.length >> 1]);

async function once(version, mode) {
  const { backdrop = 'picture' } = VERSIONS[version];
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.addInitScript(([chosen, homeMode]) => {
    window.requestIdleCallback = () => 0;
    try {
      localStorage.setItem('karthik_playground_seed10_v1', 'done');
      localStorage.setItem('karthik_playground_settings_v1', JSON.stringify({ palette: 'velvet', homeMode, backdrop: chosen, updatedAt: 1 }));
    } catch { /* No storage yet. */ }
  }, [backdrop, mode]);
  const page = await context.newPage();
  await page.goto(`${origin}/${encodeURIComponent(version)}/#home`);
  await page.locator('.ws-shell').waitFor();
  const start = Date.now();
  await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).first().click({ trial: true, timeout: 20000 });
  const ready = Date.now() - start;
  await page.waitForTimeout(1200);
  const paint = await page.evaluate(again, 9);
  await context.close();
  return [ready, middle(paint)];
}

if (name !== 'firefox') for (const mode of ['light', 'dark']) {
  const seen = Object.fromEntries(Object.keys(VERSIONS).map(version => [version, []]));
  for (let round = 0; round < (name === 'chromium' ? 1 : 5); round += 1) for (const version of Object.keys(VERSIONS)) seen[version].push(await once(version, mode));
  for (const [version, all] of Object.entries(seen)) console.log(`RESULT ${mode.padEnd(5)} ${version.padEnd(15)} ready after ${middle(all.map(([ready]) => ready))} ms, one time painting ${middle(all.map(([, paint]) => paint))} ms`);
}
await browser.close();
server.close();
