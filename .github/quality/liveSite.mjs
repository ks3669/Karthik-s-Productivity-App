import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

// The built app as visitors get it: over https, under a real name, with the headers and addresses of `vercel.json`.
// On "localhost" the app talks to a helper program on the Mac, and without the headers nobody would notice that the
// browser refuses something on the live site.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.wasm': 'application/wasm' };
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const NAME = 'productivity.example';

/** What the live site answers at this address: the file, or nothing, and the headers. */
export async function answerLikeVercel(path) {
  const headers = Object.fromEntries(vercel.headers.filter(({ source }) => new RegExp(`^${source}$`).test(path))
    .flatMap(({ headers: all }) => all.map(({ key, value }) => [key.toLowerCase(), value])));
  const file = path === '/' ? '/index.html' : vercel.rewrites.find(({ source }) => source === path)?.destination ?? path;
  const body = file.startsWith('/api/') ? null : await readFile(join('dist', decodeURIComponent(file))).catch(() => null);
  headers['content-type'] = body === null ? 'text/plain' : TYPES[extname(file)] ?? 'application/octet-stream';
  return { file, body, headers };
}

/** Starts it. The browser needs `args` to find a name that only exists here, and to trust the made-up certificate. */
export async function openLiveSite() {
  const folder = mkdtempSync(join(tmpdir(), 'live-site-'));
  const [key, cert] = ['key.pem', 'cert.pem'].map(name => join(folder, name));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', `/CN=${NAME}`, '-keyout', key, '-out', cert],
    { stdio: 'ignore' });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, async (request, response) => {
    const { body, headers } = await answerLikeVercel(new URL(request.url, 'https://site').pathname);
    response.writeHead(body === null ? 404 : 200, headers).end(body ?? 'NOT_FOUND');
  }).listen(0, '127.0.0.1');
  rmSync(folder, { recursive: true });
  await new Promise(resolve => server.once('listening', resolve));
  return {
    origin: `https://${NAME}`,
    args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1:${server.address().port}`, '--ignore-certificate-errors'],
    close: () => { server.closeAllConnections(); server.close(); }
  };
}
