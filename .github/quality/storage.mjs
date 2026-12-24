import assert from 'node:assert/strict';

// Checks what an account really leaves in a browser, including IndexedDB and a crashed tab.
const NOTES = 'karthik_playground_notes_v1';
const REMINDERS = 'karthik_playground_reminders_v1';
const note = (id, title, updatedAt) => ({ id, title, html: `<p>${title}</p>`, createdAt: 1, updatedAt });

/** Everything this site stored, as text. Binary data is decoded too, so readable bytes would show. */
export function readDevice() {
  return (async () => {
    const seen = [];
    const add = value => JSON.stringify(value, (_, item) =>
      ArrayBuffer.isView(item) ? new TextDecoder().decode(new Uint8Array(item.buffer)) : item);
    for (const area of [localStorage, sessionStorage])
      for (let i = 0; i < area.length; i++) seen.push(area.key(i) + '=' + area.getItem(area.key(i)));
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      for (const store of db.objectStoreNames) {
        const all = method => new Promise(resolve => {
          const get = db.transaction(store).objectStore(store)[method]();
          get.onsuccess = () => resolve(get.result);
        });
        (await all('getAllKeys')).forEach(key => seen.push(name + ':' + key));
        (await all('getAll')).forEach(value => seen.push(add(value)));
      }
      db.close();
    }
    return seen.join('\n');
  })();
}

export async function checkStorage(browser, origin) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(8000);
  const accounts = { ann: { rows: new Map(), key: Buffer.alloc(32, 1) }, ben: { rows: new Map(), key: Buffer.alloc(32, 2) } };
  let session = null;
  let online = true;
  let uploads = true;
  let slowUpload = null;
  const stamp = () => new Date().toISOString();
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (!online) return route.abort();
    if (url.pathname === '/api/auth') {
      const { action } = request.postDataJSON();
      if (action === 'signout') { session = null; return route.fulfill({ json: { ok: true, confirmed: true } }); }
      if (!session) return route.fulfill({ status: 401, json: {} });
      return route.fulfill({ json: { ok: true, access_token: session, expires_at: Date.now() / 1000 + 3600,
        user: { id: session, email: session + '@example.invalid', user_metadata: { username: session } } } });
    }
    const account = accounts[(request.headers().authorization ?? '').slice(7)];
    if (url.pathname.endsWith('/rpc/account_device_key')) {
      return account?.key ? route.fulfill({ json: account.key.toString('base64') })
        : route.fulfill({ status: 400, json: { message: 'account_unavailable' } });
    }
    if (url.pathname.endsWith('/playground_kv')) {
      if (request.method() === 'GET') {
        const since = url.searchParams.get('updated_at')?.slice(3);
        return route.fulfill({ json: [...account.rows].filter(([, row]) => !since || row.at > since)
          .map(([key, row]) => ({ key, value: row.value, updated_at: row.at })) });
      }
      if (!uploads) return route.abort();
      await slowUpload;
      for (const { key, value } of request.postDataJSON()) account.rows.set(key, { value, at: stamp() });
      return route.fulfill({ status: 201 });
    }
    if (url.hostname === 'mock.supabase.co') return route.fulfill({ json: { items: [], avatars: {} } });
    return route.fulfill({ json: { available: false } });
  });
  const cloudText = name => JSON.stringify([...accounts[name].rows]);
  const until = async (check, what) => {
    for (let i = 0; i < 80; i++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('Timed out: ' + what);
  };
  const openNotes = async page => {
    await page.goto('about:blank');
    await page.goto(origin + '/#notes');
    await page.locator('.ws-shell').waitFor();
  };

  try {
    // A browser used with the previous version: readable copies for two accounts and a guest.
    let page = await context.newPage();
    await page.goto(origin + '/icon.svg');
    await page.evaluate(async ([NOTES, REMINDERS, note]) => {
      const make = Function('return ' + note)();
      const save = (name, version, store, setup, rows) => new Promise(resolve => {
        const open = indexedDB.open(name, version);
        open.onupgradeneeded = () => setup(open.result);
        open.onsuccess = () => {
          const tx = open.result.transaction(store, 'readwrite');
          rows.forEach(([value, key]) => key ? tx.objectStore(store).put(value, key) : tx.objectStore(store).put(value));
          tx.oncomplete = () => { open.result.close(); resolve(); };
        };
      });
      await save('karthik-playground-db', 1, 'kv', db => db.createObjectStore('kv'), [
        [[make('old', 'Readable unsent words', 50)], 'u_ann::' + NOTES],
        [[{ id: 'r', title: 'Readable synced words', tag: 'Today', completed: false, subReminders: [], updatedAt: 1 }], 'u_ann::' + REMINDERS],
        [[make('b', 'Readable words of Ben', 1)], 'u_ben::' + NOTES],
        [[make('g', 'Guest words stay', 1)], NOTES]
      ]);
      await save('karthik_pg_dejavu_v1', 1, 'vectors', db =>
        db.createObjectStore('vectors', { keyPath: 'key' }).createIndex('by_scope', 'scopeId'),
      [[{ key: 'x', scopeId: 'ann', textHash: 'readable-hash', vector: new Float32Array(4) }],
        [{ key: 'y', scopeId: 'guest', textHash: 'guest-hash', vector: new Float32Array(4) }]]);
      localStorage.setItem('u_ann::' + NOTES, JSON.stringify([make('old', 'Readable unsent words', 50)]));
      localStorage.setItem('karthik_playground_seed10_v1', 'done');
      localStorage.setItem('karthik_pg_dirty_keys_v1', JSON.stringify({ ann: { [NOTES]: 1 } }));
    }, [NOTES, REMINDERS, note.toString()]);
    accounts.ann.rows.set(REMINDERS, { value: [], at: stamp() });
    session = 'ann';
    await openNotes(page);
    await page.getByText('Readable unsent words').first().waitFor();
    await until(() => cloudText('ann').includes('Readable unsent words'), 'old unsent work uploads');
    await until(async () => !/readable/i.test(await page.evaluate(readDevice)), 'old readable copies are removed');
    let device = await page.evaluate(readDevice);
    assert.match(device, /Guest words stay/);
    assert.match(device, /guest-hash/);
    console.log('Old readable account copies moved and removed, guest work untouched');

    // Type while uploads fail, then kill the tab at once. Nothing is given time to finish.
    const editor = target => target.locator('.ProseMirror[contenteditable=true]');
    const openOnly = async target => {
      if (!await editor(target).isVisible().catch(() => false))
        await target.getByText('Readable unsent words').first().click();
      const edit = target.getByRole('button', { name: 'Edit Note' }).first();
      await editor(target).or(edit).first().waitFor();
      if (await edit.isVisible()) await edit.click();
      await editor(target).waitFor();
    };
    uploads = false;
    for (const [ending, words] of [['close', 'lastwordsclose'], ['crash', 'lastwordscrash']]) {
      await openOnly(page);
      await editor(page).click();
      await page.keyboard.type(' ' + words);
      if (ending === 'crash') {
        const cdp = await context.newCDPSession(page);
        const crashed = page.waitForEvent('crash');
        // A crashed tab never answers, so do not wait for a reply.
        cdp.send('Page.crash').catch(() => {});
        await crashed;
        page.close().catch(() => {});
      } else await page.close();
      page = await context.newPage();
      await openNotes(page);
      assert(!cloudText('ann').includes(words));
      await openOnly(page);
      await editor(page).getByText(words).waitFor();
      device = await page.evaluate(readDevice);
      assert(!device.includes(words));
      assert.match(device, /karthik_pg_sealed_v1::ann::/);
    }
    uploads = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => cloudText('ann').includes('lastwordscrash') && cloudText('ann').includes('lastwordsclose'), 'saved work uploads');
    await until(async () => !(await page.evaluate(readDevice)).includes('karthik_pg_sealed_v1::ann::' + NOTES), 'uploaded copy is removed');
    console.log('The last typed words survive closing and crashing a tab, encrypted');

    // Two open tabs stay in step without the cloud and without readable shared storage.
    uploads = false;
    const second = await context.newPage();
    await openNotes(second);
    await openOnly(second);
    await openOnly(page);
    await editor(page).click();
    await page.keyboard.type(' fromfirsttab');
    await editor(second).getByText('fromfirsttab').waitFor();
    await editor(second).click();
    await second.keyboard.type(' fromsecondtab');
    await editor(page).getByText('fromsecondtab').waitFor();
    uploads = true;
    await second.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => /fromfirsttab/.test(cloudText('ann')) && /fromsecondtab/.test(cloudText('ann')), 'both tabs upload');

    // Both write in this note at the same moment. One text stays in it, the other becomes a note of its own.
    const onServer = key => accounts.ann.rows.get(key).value;
    const before = onServer(NOTES).length;
    await page.waitForTimeout(2200);
    await Promise.all([page.keyboard.type(' leftwords', { delay: 40 }), second.keyboard.type(' rightwords', { delay: 40 })]);
    const kept = words => onServer(NOTES).some(({ html }) => html.includes(words));
    await until(() => kept('leftwords') && kept('rightwords') && onServer(NOTES).length === before + 1, 'both texts are kept, with one extra note');

    // A third tab opens while the first one is still uploading. The server cannot tell it of the new reminder yet.
    const openReminders = async tab => {
      await tab.goto('about:blank');
      await tab.goto(origin + '/#reminder');
      await tab.getByLabel('New primary reminder').waitFor();
    };
    const add = async (tab, title) => {
      await tab.getByLabel('New primary reminder').fill(title);
      await tab.getByLabel('New primary reminder').press('Enter');
    };
    const box = (tab, title) => tab.getByLabel('Toggle reminder: ' + title, { exact: true });
    await openReminders(page);
    await openReminders(second);
    await Promise.all([add(page, 'Added on the left'), add(second, 'Added on the right')]);
    for (const tab of [page, second]) for (const side of ['left', 'right']) await box(tab, 'Added on the ' + side).waitFor();
    let arrives;
    slowUpload = new Promise(resolve => { arrives = resolve; });
    await add(page, 'Still on its way');
    const third = await context.newPage();
    await openReminders(third);
    await box(third, 'Still on its way').waitFor();
    slowUpload = null;
    arrives();
    await box(third, 'Added on the left').click();
    await until(() => onServer(REMINDERS).some(({ completed }) => completed), 'the tick uploads');
    assert.deepEqual(onServer(REMINDERS).map(({ title }) => title).sort(), ['Added on the left', 'Added on the right', 'Still on its way']);
    await third.close();
    await second.close();
    await openNotes(page);
    await openOnly(page);
    console.log('Two tabs of one account keep both edits');

    // With localStorage full, the same edit goes to IndexedDB, still encrypted.
    uploads = false;
    await page.evaluate(() => {
      let size = 1 << 20;
      for (let i = 0; size > 16; i++) try { localStorage.setItem('fill' + i, 'x'.repeat(size)); } catch { size >>= 1; }
    });
    await editor(page).click();
    await page.keyboard.type(' whenfull');
    await until(() => page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return !event.defaultPrevented;
    }), 'a large edit is stored');
    await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('fill')).forEach(key => localStorage.removeItem(key)));
    await openNotes(page);
    await openOnly(page);
    await editor(page).getByText('whenfull').waitFor();
    assert(!(await page.evaluate(readDevice)).includes('whenfull'));
    console.log('A full browser still saves encrypted');

    // Offline: say that the work exists. Afterwards it comes back.
    online = false;
    await context.setOffline(false);
    await openNotes(page);
    await page.getByText('Changes from an account are saved on this device').waitFor();
    assert.equal(await page.getByText('whenfull').count(), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/waiting.png` });
    await page.setViewportSize({ width: 390, height: 850 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1280, height: 850 });
    online = true;

    // Another person signs in here. Then Ann's account is deleted, and its key with it.
    session = 'ben';
    await openNotes(page);
    assert.equal(await page.getByText('Readable unsent words').count(), 0);
    assert(!cloudText('ben').includes('Readable'));
    session = 'ann';
    accounts.ann.key = null;
    accounts.ann.rows.clear();
    await openNotes(page);
    assert.equal(await page.getByText('Readable unsent words').count(), 0);
    assert(!/whenfull|lastwords|Readable/.test(await page.evaluate(readDevice)));

    // A failed download must never look like an empty workspace.
    session = 'ben';
    await context.route('**/playground_kv?*', route => route.fulfill({ status: 503 }));
    await page.goto('about:blank');
    await page.goto(origin + '/#notes');
    await page.getByText('Your workspace could not be loaded').waitFor();
    assert.equal(await page.locator('.ws-shell').count(), 0);
    await context.unroute('**/playground_kv?*');
    await page.getByRole('button', { name: 'Retry sync' }).click();
    await page.locator('.ws-shell').waitFor();
    console.log('Offline, shared browser, deleted account and failed download passed');
  } catch (error) {
    const pages = context.pages();
    console.error((await pages.at(-1)?.locator('body').innerText().catch(() => ''))?.slice(0, 600));
    throw error;
  } finally {
    await context.close();
  }
}
