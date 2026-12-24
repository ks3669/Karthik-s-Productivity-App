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
