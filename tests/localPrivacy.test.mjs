import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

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
  // One place opens connections, and that one has the check for addresses inside a network.
  expect(all.match(/https?\.(?:request|get)\(.*/g)).toEqual(['https.request(url, { method: \'GET\', headers: HEADERS, signal, createConnection, port: 443, defaultPort: 443 });']);
  const network = /from '(?:node:)?(?:https?|http2|net|tls|dns|dgram|dns\/promises)'/;
  const reaching = Object.keys(code).filter(file => network.test(code[file]));
  // `limits.mjs` only asks `net` whether the sender's address is one.
  expect(reaching.sort()).toEqual([join(folder, 'fetching.mjs'), join(folder, 'limits.mjs')]);
  expect(all).not.toMatch(/\bfetch\(|WebSocket|console\.|process\.|writeFile|appendFile|createWriteStream|supabase/i);
  expect(all).not.toMatch(/headers[^\n]*(?:cookie|authorization)/i);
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
