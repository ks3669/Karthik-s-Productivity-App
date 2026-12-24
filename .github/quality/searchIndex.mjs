import assert from 'node:assert/strict';

/** A signed-in account's search index is reused after a reload, and nothing in it is readable. */
export async function checkSearchIndex(browser, origin) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(12000);
  try {
    const note = (id, title, words) => ({ id, title, html: `<p>private ${words} words</p>`, createdAt: 1, updatedAt: 2 });
    const rows = [{ key: 'karthik_playground_notes_v1', updated_at: new Date().toISOString(),
      value: [note('n-rocket', 'Rocket plans', 'rocket'), note('n-garden', 'Garden', 'garden')] }];
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth') return route.fulfill({ json: { ok: true, access_token: 't', expires_at: Date.now() / 1000 + 3600,
        user: { id: 'ann', email: 'ann@example.invalid', user_metadata: { username: 'ann' } } } });
      if (url.pathname.endsWith('/rpc/account_device_key')) return route.fulfill({ json: Buffer.alloc(32, 1).toString('base64') });
      // Ann said no to our server, so the model on this device does the work.
      if (url.pathname.endsWith('/rpc/smart_search_state')) return route.fulfill({ json: 'off' });
      if (url.pathname.endsWith('/playground_kv'))
        return request.method() === 'GET' ? route.fulfill({ json: rows }) : route.fulfill({ status: 201 });
      return url.hostname === 'mock.supabase.co' ? route.fulfill({ json: { items: [], avatars: {} } }) : route.abort();
    });
    // Stands in for the language model and records which texts it was asked to read.
    await context.addInitScript(() => {
      window.modelRead = [];
      window.Worker = class extends EventTarget {
        postMessage({ id, type, text }) {
          if (type !== 'warmup') window.modelRead.push(text);
          const embedding = Array(384).fill(0);
          embedding[/rocket|space/i.test(text ?? '') ? 0 : 1] = 1;
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
            data: { id, type: type === 'warmup' ? 'ready' : 'embedding', embedding } })));
        }
        terminate() {}
      };
    });
    const page = await context.newPage();
    const readIndex = () => page.evaluate(async () => {
      const db = await new Promise(resolve => {
        const open = indexedDB.open('karthik_pg_dejavu_v1');
        open.onsuccess = () => resolve(open.result);
      });
      const all = await new Promise(resolve => {
        const get = db.transaction('vectors').objectStore('vectors').getAll();
        get.onsuccess = () => resolve(get.result);
      });
      db.close();
      return { keys: all.map(row => row.key).sort(), fields: [...new Set(all.flatMap(Object.keys))].sort(),
        text: JSON.stringify(all, (_, item) => ArrayBuffer.isView(item)
          ? new TextDecoder().decode(new Uint8Array(item.buffer, item.byteOffset, item.byteLength)) : item) };
    });
    const search = async () => {
      await page.locator('.ws-shell').waitFor();
      await page.locator('.universal-search-hint').click();
      await page.waitForFunction(() => localStorage.getItem('karthik_pg_smart_categories_enabled_v1') === '1');
      await page.locator('.universal-search-input').fill('space travel');
      // The words differ, so only the index can find this note.
      await page.locator('.universal-search-results').getByText('Rocket plans', { exact: true }).first().waitFor();
      for (let i = 0; i < 60 && (await readIndex()).keys.length < 2; i++) await page.waitForTimeout(100);
      return page.evaluate(() => window.modelRead.filter(text => text !== 'space travel').length);
    };
    await page.goto(origin + '/#home');
    assert(await search() > 0, 'nothing was indexed, so this proves nothing');
    const first = await readIndex();
    assert(first.keys.length >= 2);
    assert.deepEqual(first.fields, ['box', 'key', 'scopeId']);
    assert(!/rocket|garden|private|textHash/i.test(first.text), 'the search index is readable');
    await page.reload();
    assert.equal(await search(), 0, 'the model read the notes again instead of using the saved index');
    assert.deepEqual((await readIndex()).keys, first.keys);
    console.log('The search index of an account is encrypted and reused after a reload');
  } finally {
    await context.close();
  }
}
