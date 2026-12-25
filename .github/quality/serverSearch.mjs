import assert from 'node:assert/strict';

const CODES = 'karthik_pg_search_codes_v1';
const note = (id, title, html) => ({ id, title, html, createdAt: 1, updatedAt: 2 });
const reminder = (id, title) => ({ id, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: null });

/** Smart search on our own server: nothing is read before a yes, each text once, and never after a no or with a vault. */
export async function checkServerSearch(browser, origin) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(12000);
  try {
    let rows = [
      { key: 'karthik_playground_notes_v1', value: [note('rocket', 'Rocket plans', '<p>private rocket words</p>'),
        note('list', 'Long list', Array.from({ length: 30 }, (_, i) => `<p>Line ${i} of a long private list</p>`).join(''))] },
      { key: 'karthik_playground_reminders_v1', value: [reminder('dentist', 'Dentist appointment'), reminder('tyres', 'Check tyres')] }
    ].map(row => ({ ...row, updated_at: new Date().toISOString() }));
    const foreign = { id: 's1', title: 'Check the boiler', owner: false, name: 'sam', access: 'read', state: 'accepted', unread: false };
    // Stands in for the database and for the model.
    let state = 'ask';
    let saved = [];
    // What happens on another device while this one asks.
    let meanwhile = () => {};
    const read = [];
    const asked = [];
    // The tabs that have asked since their last text and since the last answer of the person. A tab sends one text
    // request at a time. What else is asked meanwhile, there or in the other tab, does not count.
    const hasAsked = new Set();
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/search-model') {
        assert.equal(state, 'on', 'our server was asked to read without a yes');
        assert.equal(request.headers().authorization, 'Bearer t');
        const { texts } = request.postDataJSON();
        assert(!texts.length || hasAsked.delete(request.frame().page()), 'the database was not asked right before a text');
        read.push(...texts);
        const codes = Buffer.alloc(texts.length * 768);
        texts.forEach((text, i) => codes.writeInt8(127, i * 768 + (/teeth|dentist/i.test(text) ? 0 : 1)));
        return route.fulfill({ json: { state, model: 'gte-base-1', codes: codes.toString('base64') } });
      }
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/auth') return route.fulfill({ json: { ok: true, access_token: 't', expires_at: Date.now() / 1000 + 3600,
        user: { id: 'ann', email: 'ann@example.invalid', user_metadata: { username: 'ann' } } } });
      if (url.pathname.endsWith('/rpc/account_device_key')) return route.fulfill({ json: Buffer.alloc(32, 1).toString('base64') });
      if (url.pathname.endsWith('/playground_kv'))
        return request.method() === 'GET' ? route.fulfill({ json: rows }) : route.fulfill({ status: 201 });
      if (url.pathname.endsWith('/rpc/enable_workspace_vault')) {
        const { ring, payloads } = request.postDataJSON();
        state = 'vault';
        rows = Object.entries({ e2ee_keyring_v1: ring, ...payloads })
          .map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() }));
        return route.fulfill({ status: 204 });
      }
      const smart = url.pathname.match(/\/rpc\/smart_search_(\w+)$/)?.[1];
      if (smart) {
        const body = request.postDataJSON();
        asked.push(smart);
        if (smart === 'choose') {
          state = body.allow ? 'on' : 'off';
          hasAsked.clear();
        }
        if (smart === 'save') saved = [...saved, ...body.items];
        if (smart === 'state') {
          hasAsked.add(request.frame().page());
          meanwhile();
        }
        return route.fulfill({ json: smart === 'codes' ? [] : state });
      }
      if (url.pathname.includes('/rpc/contribution')) return route.fulfill({ json: { items: [foreign], avatars: {} } });
      return url.hostname === 'mock.supabase.co' ? route.fulfill({ json: [] }) : route.abort();
    });
    const page = await context.newPage();
    const results = page.locator('.universal-search-results');
    const status = page.locator('.universal-search-results .smart-search-status');
    // The switch shows an answer at once, and the database hears it a moment later.
    const untilSaved = async (right) => {
      for (let i = 0; i < 80 && state !== right; i++) await page.waitForTimeout(100);
      assert.equal(state, right);
    };
    const search = async () => {
      await page.locator('.ws-shell').waitFor();
      await page.locator('.universal-search-input').fill('check teeth');
      await results.waitFor();
    };
    const onDevice = () => page.evaluate(async (name) => {
      if (!(await indexedDB.databases()).some(db => db.name === name)) return [];
      const db = await new Promise(resolve => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
      });
      const all = await new Promise(resolve => {
        const get = db.transaction('codes').objectStore('codes').getAll();
        get.onsuccess = () => resolve(get.result);
      });
      db.close();
      return all.map(row => ({ fields: Object.keys(row).sort().join(), text: JSON.stringify(row, (_, item) =>
        ArrayBuffer.isView(item) ? new TextDecoder().decode(item) : item) }));
    }, CODES);
    const untilOnDevice = async (count) => {
      for (let i = 0; i < 80 && (await onDevice()).length !== count; i++) await page.waitForTimeout(100);
      return onDevice();
    };

    // Before an answer, search works by words, and our server reads nothing.
    await page.goto(origin + '/#home');
    await search();
    await status.getByText('our own server reads your notes').waitFor();
    await results.getByText('Check tyres').waitFor();
    assert.equal(await results.getByText('Dentist appointment').count(), 0);
    assert.deepEqual([read, asked], [[], ['state']]);

    await status.getByRole('button', { name: 'Turn on' }).click();
    await results.getByText('Dentist appointment').waitFor();
    await status.waitFor({ state: 'detached' });
    // The model has read this one and it does not fit, but it never saw the note from someone else.
    assert.equal(await results.getByText('Check tyres').count(), 0);
    await results.getByText('Check the boiler').waitFor();
    assert(read.includes('Dentist appointment') && read.includes('Rocket plans. private rocket words'));
    assert(!read.some(text => /boiler/i.test(text)), 'a note from someone else was sent to our server');
    assert.equal(new Set(read).size, read.length, 'a text was read twice');
    assert.deepEqual(saved.map(([kind, id]) => kind + id).sort(), ['notelist', 'noterocket', 'reminderdentist', 'remindertyres']);
    const stored = await untilOnDevice(4);
    assert.equal(stored.length, 4);
    for (const { fields, text } of stored) {
      assert.equal(fields, 'box,key,scopeId');
      assert(!/rocket|dentist|prints|gte-base/.test(text), 'the codes on this device can be read');
    }

    // The next visit reads nothing again except the search itself.
    read.length = 0;
    await page.reload();
    await search();
    await results.getByText('Dentist appointment').waitFor();
    assert.deepEqual(read, ['check teeth']);

    // A no in Settings deletes the codes, and from then on nothing is read.
    await page.goto(origin + '/#settings');
    const setting = page.getByRole('switch', { name: 'Smart Search' });
    assert.equal(await setting.getAttribute('aria-checked'), 'true');
    await setting.click();
    await page.getByRole('switch', { name: 'Smart Search', checked: false }).waitFor();
    await untilSaved('off');
    assert.equal((await untilOnDevice(0)).length, 0);
    const searchReadsNothing = async () => {
      read.length = 0;
      await page.goto(origin + '/#home');
      await search();
      await results.getByText('Check tyres').waitFor();
      await page.waitForTimeout(1000);
      assert.deepEqual(read, []);
    };
    await searchReadsNothing();

    // An open tab hears each answer from the other one at once. After a no it does not even ask.
    const turn = async (checked) => {
      await page.goto(origin + '/#settings');
      await setting.click();
      await page.getByRole('switch', { name: 'Smart Search', checked }).waitFor();
      await untilSaved(checked ? 'on' : 'off');
    };
    await turn(true);
    const second = await context.newPage();
    const add = async (title) => {
      await second.goto(origin + '/#reminder');
      await second.getByLabel('New primary reminder').fill(title);
      await second.getByLabel('New primary reminder').press('Enter');
      await second.goto(origin + '/#home');
      await second.getByText(title).first().waitFor();
    };
    const untilRead = async (title) => {
      for (let i = 0; i < 80 && !read.includes(title); i++) await second.waitForTimeout(100);
      assert(read.includes(title), title + ' was not read');
    };
    asked.length = 0;
    await add('Water the ferns');
    await untilRead('Water the ferns');
    // Its code is saved as well, so nothing of it is still on its way.
    for (let i = 0; i < 80 && !asked.includes('save'); i++) await second.waitForTimeout(100);
    assert(asked.includes('save'), 'the code was not saved');
    read.length = 0;
    await turn(false);
    asked.length = 0;
    await add('Sew the curtains');
    await second.locator('.universal-search-input').fill('soft fabric');
    await second.waitForTimeout(1500);
    assert.deepEqual([read, asked], [[], []], 'the other tab did not hear the no');
    await turn(true);
    await untilRead('Sew the curtains');
    await untilRead('soft fabric');

    // A no on another device: the next text is not sent, not even the first one, and words are still found.
    await page.goto(origin + '/#home');
    await search();
    await results.getByText('Dentist appointment').waitFor();
    await untilOnDevice(6);
    read.length = 0;
    meanwhile = () => { state = 'off'; };
    await page.locator('.universal-search-input').fill('check tyre');
    await results.getByText('Check tyres').waitFor();
    for (let i = 0; i < 80 && (await onDevice()).length; i++) await page.waitForTimeout(100);
    assert.equal((await onDevice()).length, 0, 'the codes stayed on this device');
    assert.deepEqual(read, []);
    assert.equal(await status.getByText('had a problem').count(), 0);
    meanwhile = () => {};
    await second.close();

    // A vault deletes them too, even though the answer is yes again.
    await turn(true);
    await page.goto(origin + '/#home');
    await search();
    await results.getByText('Dentist appointment').waitFor();
    assert.equal((await untilOnDevice(6)).length, 6);
    await page.goto(origin + '/#settings');
    await page.getByRole('button', { name: 'Turn on vault' }).click();
    await page.getByLabel('New vault passphrase').fill('Browser fixture only 123');
    await page.getByLabel('Confirm vault passphrase').fill('Browser fixture only 123');
    await page.getByText('Continue to recovery key').click();
    await page.getByText('I saved my recovery key somewhere safe.').click();
    await page.getByText('Encrypt my workspace now').click();
    await page.getByText('Lock vault', { exact: true }).waitFor();
    assert.equal(await setting.count(), 0);
    assert.equal((await untilOnDevice(0)).length, 0);
    await searchReadsNothing();
    console.log('Smart search on our server: only after a yes, each text once, nothing from others, and gone after a no or with a vault, in every tab');
  } finally {
    await context.close();
  }
}
