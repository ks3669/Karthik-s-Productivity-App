import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer as createProxy } from 'node:http';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import * as playwright from 'playwright';
import { WebSocketServer } from 'ws';
import { signals } from './serverRows.mjs';

// The built app as visitors get it: over https, under a real name, with the headers and addresses of `vercel.json`.
// On "localhost" the app talks to a helper program on the Mac, and without the headers nobody would notice that the
// browser refuses something on the live site.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.wasm': 'application/wasm' };
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const NAME = 'productivity.example';
/** The walks answer what a page asks there. Only its open connection for signals really comes here, so that the browser checks the headers for it. */
const DATABASE = 'mock.supabase.co';

/** What the live site answers at this address: the file, or nothing, and the headers. */
export async function answerLikeVercel(path) {
  const headers = Object.fromEntries(vercel.headers.filter(({ source }) => new RegExp(`^${source}$`).test(path))
    .flatMap(({ headers: all }) => all.map(({ key, value }) => [key.toLowerCase(), value])));
  const file = path === '/' ? '/index.html' : vercel.rewrites.find(({ source }) => source === path)?.destination ?? path;
  const body = file.startsWith('/api/') ? null : await readFile(join('dist', decodeURIComponent(file))).catch(() => null);
  headers['content-type'] = body === null ? 'text/plain' : TYPES[extname(file)] ?? 'application/octet-stream';
  return { file, body, headers };
}

/**
 * Starts the site and a browser that finds it under its made-up name and trusts its made-up certificate.
 * `kind` is `chromium`, `firefox` or `webkit`, the engine of Safari.
 */
export async function openLiveSite(kind = 'chromium') {
  const folder = mkdtempSync(join(tmpdir(), 'live-site-'));
  const [key, cert] = ['key.pem', 'cert.pem'].map(name => join(folder, name));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${NAME}`, '-keyout', key, '-out', cert],
    { stdio: 'ignore' });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, async (request, response) => {
    const { body, headers } = await answerLikeVercel(new URL(request.url, 'https://site').pathname);
    response.writeHead(body === null ? 404 : 200, headers).end(body ?? 'NOT_FOUND');
  }).listen(0, '127.0.0.1');
  rmSync(folder, { recursive: true });
  new WebSocketServer({ server }).on('connection', socket => {
    const { hear, leave } = signals.open(text => socket.send(text));
    socket.on('message', data => hear(String(data)));
    for (const end of ['close', 'error']) socket.on(end, leave);
  });
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address();
  // Only Chromium can be told where a name is. The others get everything from here, whatever name they ask for.
  const way = createProxy((_, answer) => answer.writeHead(502).end());
  way.on('connect', (_, socket) => {
    const there = connect(port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      there.pipe(socket).pipe(there);
    });
    for (const [one, other] of [[there, socket], [socket, there]]) one.on('error', () => other.destroy());
  });
  if (kind !== 'chromium') await new Promise(resolve => way.listen(0, '127.0.0.1', resolve));
  const browser = await playwright[kind].launch(kind === 'chromium'
    ? { executablePath: process.env.CHROME_EXECUTABLE, args: [`--host-resolver-rules=${[NAME, DATABASE].map(name => `MAP ${name} 127.0.0.1:${port}`)}`, '--ignore-certificate-errors'] }
    : { proxy: { server: `http://127.0.0.1:${way.address().port}`, bypass: '127.0.0.1' } });
  const newContext = browser.newContext.bind(browser);
  browser.newContext = (options = {}) => {
    const { isMobile, ...others } = options;
    // Firefox has no phone to pretend. It still gets the small window and the finger.
    return newContext({ ignoreHTTPSErrors: true, ...others, ...(kind !== 'firefox' && isMobile !== undefined && { isMobile }) });
  };
  return {
    origin: `https://${NAME}`, browser,
    async close() {
      await browser.close();
      for (const one of [server, way]) {
        one.closeAllConnections();
        one.close();
      }
    }
  };
}
