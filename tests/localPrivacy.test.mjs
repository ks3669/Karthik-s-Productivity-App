import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const retired = ['briefing', 'diagram', 'gmail-extract', 'prettify', 'smart-schedule'];

it.each(retired)('keeps the %s cloud route retired in both servers', name => {
  for (const extension of ['js', 'mjs', 'ts']) {
    expect(existsSync(`api/${name}.${extension}`)).toBe(false);
  }
  expect(readFileSync('local-notifier/server.mjs', 'utf8')).not.toContain('/api/' + name);
});

it('lets the search server keep no text and call nothing but our own database', () => {
  const server = ['api/search-model.js', 'local-notifier/search/reader.mjs']
    .map(file => readFileSync(file, 'utf8')).join('\n');
  expect(server.match(/fetch\(.*/g)).toEqual(['fetch(`${supabaseUrl}/rest/v1/rpc/smart_search_spend`, {']);
  expect(server).not.toMatch(/console\.|writeFile|https?:\/\//);
});

it('lets the price check ask only public web pages, know no person, and write nothing down', () => {
  const folder = 'local-notifier/prices';
  // `try.mjs` is started by hand on a computer and is no part of the server.
  const files = readdirSync(folder).filter(file => file.endsWith('.mjs') && !file.includes('.test.') && file !== 'try.mjs');
  const code = Object.fromEntries(['api/price-check.js', ...files.map(file => join(folder, file))]
    .map(file => [file, readFileSync(file, 'utf8')]));
  const all = Object.values(code).join('\n');
  // `ceiling.mjs` counts the looks of a day in our own database, and the test after this one is about it.
  const rest = Object.keys(code).filter(file => file !== join(folder, 'ceiling.mjs')).map(file => code[file]).join('\n');
  // One place opens connections, and that one has the check for addresses inside a network.
  expect(all.match(/https?\.(?:request|get)\(.*/g)).toEqual(['https.request(url, { method: \'GET\', headers: HEADERS, signal, createConnection, port: 443, defaultPort: 443 });']);
  const network = /from '(?:node:)?(?:https?|http2|net|tls|dns|dgram|dns\/promises)'/;
  const reaching = Object.keys(code).filter(file => network.test(code[file]));
  // `limits.mjs` only asks `net` whether the sender's address is one.
  expect(reaching.sort()).toEqual([join(folder, 'fetching.mjs'), join(folder, 'limits.mjs')]);
  expect(rest).not.toMatch(/\bfetch\(|process\.|supabase/i);
  expect(all).not.toMatch(/WebSocket|console\.|writeFile|appendFile|createWriteStream/i);
  expect(rest).not.toMatch(/headers[^\n]*(?:cookie|authorization)/i);
});

it('tells our database that one look more happened, and nothing else', async () => {
  const folder = 'local-notifier/prices';
  const ceiling = readFileSync(join(folder, 'ceiling.mjs'), 'utf8');
  // Nothing of a look can reach it: it takes nothing, and it knows no other file of the price check.
  expect(ceiling.match(/^export.*/gm)).toEqual(['export async function takeOneLook() {']);
  expect(ceiling).not.toMatch(/\barguments\b|globalThis|cookie|https?:\/\//i);
  expect(ceiling.match(/\bfrom\b.*|\bimport\b.*|\brequire\b.*/g)).toEqual(["import { normalizeSupabaseUrl } from '../ttlCache.mjs';"]);
  expect(ceiling.match(/\bfetch\(.*/g)).toEqual(['fetch(`${address}/rest/v1/rpc/price_check_take`, {']);
  expect(ceiling.match(/process\.[\w.]+/g)).toEqual(['process.env.VITE_SUPABASE_URL', 'process.env.VITE_SUPABASE_ANON_KEY']);
  // Only the function on the server calls it, and hands it nothing.
  const callers = ['api/price-check.js', ...readdirSync(folder).filter(file => !file.startsWith('ceiling.') && /\.[cm]?js$/.test(file)).map(file => join(folder, file))]
    .filter(file => /takeOneLook|ceiling\.mjs'/.test(readFileSync(file, 'utf8')));
  expect(callers).toEqual(['api/price-check.js']);
  expect(readFileSync('api/price-check.js', 'utf8').match(/takeOneLook.*/g)).toEqual(["takeOneLook } from '../local-notifier/prices/ceiling.mjs';", 'takeOneLook();']);

  // And this is all that leaves, letter by letter.
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co/rest/v1/');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
  const { signal } = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(signal);
  const database = vi.fn(async () => new Response('"on"'));
  vi.stubGlobal('fetch', database);
  const { takeOneLook } = await import('../local-notifier/prices/ceiling.mjs');
  expect(takeOneLook).toHaveLength(0);
  expect(await takeOneLook('Tunehaven')).toBe('on');
  expect(timeout.mock.calls).toEqual([[3000]]);
  expect(database.mock.calls).toStrictEqual([['https://project.supabase.co/rest/v1/rpc/price_check_take', {
    method: 'POST',
    headers: { apikey: 'public-key', Authorization: 'Bearer public-key', 'Content-Type': 'application/json' },
    body: '{}',
    redirect: 'error',
    signal
  }]]);
});

it('keeps previous provider clients and external diagram links out of runtime code', () => {
  const providers = /GEMINI_API_KEY|OPENAI_API_KEY|OLLAMA_URL|generativelanguage\.googleapis|api\.openai\.com|mermaid\.live|app\.diagrams\.net/;
  for (const dir of ['src', 'api', 'local-notifier']) {
    for (const file of readdirSync(dir, { recursive: true })) {
      if (!/\.[cm]?[jt]sx?$/.test(file) || file.includes('.test.')) continue;
      const path = join(dir, file);
      expect(readFileSync(path, 'utf8'), path).not.toMatch(providers);
    }
  }
});
