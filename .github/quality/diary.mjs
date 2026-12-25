import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { readDevice } from './storage.mjs';

// The action diary, from real clicks to the database and back. Someone spends a while in the app. Then
// their own copy of the diary, from Settings, has to tell exactly that, in order. Every text of theirs
// holds a rare animal, and none of those may turn up in the diary, in a request or on the device.

const THEIRS = /zebra|walrus|quokka/i;
const ZONE = 'America/Chicago';
const FACTS = ['screen', 'kind', 'place', 'moves', 'change', 'due_was', 'due', 'mode', 'view', 'chars_added'];
/** The clock starts on Wednesday December 23, 2026, twenty to ten in the morning. Then it goes on as always. */
const ahead = Date.UTC(2026, 11, 23, 15, 40) - Date.now();
const now = () => Date.now() + ahead;
const task = (id, title, date, { time = null, moves } = {}) => ({
  id, title, tag: 'General', completed: false, createdAt: now() - 86_400_000, subReminders: [],
  schedule: { date, time, repeat: 'none' }, postponeCount: moves
});

/** Stands in for the database, and decides like supabase/action-diary.sql. That file has its own tests. */
function madeUpDiary() {
  let state = 'on';
  let forgottenAt = 0;
  const packs = new Map();
  const id = ([visit, part]) => visit + '/' + part;
  const pick = list => list.map(one => packs.get(id(one))).filter(Boolean);
  return {
    packs: () => [...packs.values()],
    ask: {
      state: () => ({ state, now: now() }),
      choose: ({ allow }) => state = allow ? 'on' : 'off',
      list: () => [...packs.values()].map(pack => pack.slice(0, 6)),
      read: ({ wanted }) => pick(wanted),
      save(body) {
        if (state !== 'on') return state;
        for (const pack of body.packs) {
          if (pack[2] >= forgottenAt && pack[4] > (packs.get(id(pack))?.[4] ?? 0)) packs.set(id(pack), pack);
        }
        return body.packs.some(pack => pack[2] < forgottenAt) ? 'forgotten' : state;
      },
      tidy({ old, joined }) {
        if (pick(old).length !== old.length) return 'changed';
        old.forEach(one => packs.delete(id(one)));
        packs.set(id(joined), joined);
        return 'done';
      },
      forget() { packs.clear(); forgottenAt = now(); }
    }
  };
}

export async function checkDiary(browser, origin) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: ZONE });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  const diary = madeUpDiary();
  const rows = new Map(Object.entries({
    karthik_playground_reminders_v1: [
      task('t1', 'Pay the walrus rent', '2026-12-22', { moves: 3 }), task('t2', 'Call the quokka dentist', '2026-12-23'),
      task('t3', 'Write the zebra report', '2026-12-24', { time: '15:00' })
    ],
    karthik_playground_notes_v1: [{ id: 'n4', title: 'Zebra trip', html: '<p>Zebra passport</p>', createdAt: 1, updatedAt: 2 }]
  }));
  let online = true;
  /** What was sent to the diary, and what it says once it is unpacked. */
  const sent = [];
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (!online) return route.abort();
    if (url.pathname === '/api/auth') return route.fulfill({ json: { ok: true, access_token: 't', expires_at: now() / 1000 + 3600,
      user: { id: 'ann', email: 'ann@example.invalid', user_metadata: { username: 'ann' } } } });
    if (url.pathname.endsWith('/rpc/account_device_key')) return route.fulfill({ json: Buffer.alloc(32, 1).toString('base64') });
    if (url.pathname.endsWith('/playground_kv')) {
      if (request.method() === 'GET') return route.fulfill({ json: [...rows].map(([key, value]) => ({ key, value, updated_at: new Date(now()).toISOString() })) });
      for (const { key, value } of request.postDataJSON()) rows.set(key, value);
      return route.fulfill({ status: 201 });
    }
    if (url.pathname.endsWith('/rpc/enable_workspace_vault')) {
      const { ring, payloads } = request.postDataJSON();
      rows.clear();
      Object.entries({ e2ee_keyring_v1: ring, ...payloads }).forEach(([key, value]) => rows.set(key, value));
      return route.fulfill({ status: 204 });
    }
    const about = url.pathname.match(/\/rpc\/action_diary_(\w+)$/)?.[1];
    if (about) {
      const body = request.postDataJSON();
      if (about === 'save') for (const [, , , , , sealed, pack] of body.packs)
        sent.push(sealed ? 'sealed' : inflateRawSync(Buffer.from(pack, 'base64')).toString());
      const answer = diary.ask[about](body);
      return answer === undefined ? route.fulfill({ status: 204 }) : route.fulfill({ json: answer });
    }
    return url.hostname === 'mock.supabase.co' ? route.fulfill({ json: { items: [], avatars: {} } }) : route.abort();
  });
  const until = async (check, what) => {
    for (let i = 0; i < 80; i++) {
      if (await check()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail('Timed out: ' + what);
  };

  try {
    let page;
    const open = async view => {
      page = await context.newPage();
      await page.clock.install({ time: now() });
      await page.goto(origin + '/#' + view);
      await page.mouse.move(900, 400); // Some browsers start with the mouse on the sidebar, which then opens.
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const toggle = name => page.getByLabel('Toggle reminder: ' + name);
    const go = view => page.evaluate(to => { location.hash = to; }, view);
    const setting = on => page.getByRole('switch', { name: 'Action Diary', checked: on });
    /** For each task without a category, what the lines about it say that it could be. */
    const guesses = {};
    /** Their own copy of the diary: the lines of each visit, with the facts that matter here. */
    const read = async () => {
      const download = page.waitForEvent('download');
      await page.getByRole('group', { name: 'Your diary as a file' }).getByRole('button', { name: 'Download' }).click();
      const chunks = [];
      for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
      const file = Buffer.concat(chunks).toString();
      assert.doesNotMatch(file, THEIRS);
      const { visits, actions, not_opened } = JSON.parse(file);
      assert.equal(not_opened, undefined);
      const times = visits.flatMap(({ lines }) => lines.map(({ time }) => Date.parse(time)));
      assert.deepEqual(times, [...times].sort((a, b) => a - b), 'the lines are not in the order of time');
      const made = [];
      return visits.map(({ lines }) => lines.map(({ action, item = '', ...facts }) => {
        assert(actions[action], action + ' is not explained');
        if (item.length > 30 && !made.includes(item)) made.push(item);
        const name = made.includes(item) ? 'new' + (made.indexOf(item) + 1) : item;
        if (facts.category === 'none') (guesses[name] ??= new Set()).add(facts.guess);
        return [action, name, ...FACTS.map(fact => facts[fact])].filter(Boolean).join(' ');
      }));
    };

    // Home: two offers, and a search.
    await open('home');
    const card = page.getByRole('region', { name: 'A good place to start', exact: true });
    for (const [offer, answer] of [['Pay the walrus rent', 'Pick another'], ['Call the quokka dentist', 'Hide until tomorrow']]) {
      await card.getByText(offer, { exact: true }).waitFor();
      await page.waitForTimeout(1500);
      await card.getByRole('button', { name: answer, exact: true }).click();
    }
    await page.locator('.universal-search-input').pressSequentially('zebra rep', { delay: 40 });
    await page.locator('.universal-search-results').getByText('Write the zebra report').click();
    // Reminders: one put off twice, one done, one begun and dropped, one added, deleted, brought back and deleted again.
    await toggle('Write the zebra report').waitFor();
    await button('Schedule reminder: Write the zebra report').click();
    await button('Saturday').click();
    await button('Schedule reminder: Write the zebra report').click();
    await button('Choose a date').click();
    await page.locator('[data-date="2026-12-30"]').click();
    await button('Done').click();
    await toggle('Call the quokka dentist').click();
    const input = page.getByLabel('New primary reminder');
    await input.pressSequentially('Plan a zebra', { delay: 20 });
    await input.fill('');
    await input.fill('Buy zebra milk');
    await input.press('Enter');
    await button('Delete reminder: Buy zebra milk').click();
    await button('Undo').click();
    await button('Delete reminder: Buy zebra milk').click();
    // The focus timer.
    await button('Focus on reminder: Write the zebra report').click();
    await page.locator('#startPauseBtn').click();
    await page.waitForTimeout(1200);
    await page.locator('#startPauseBtn').click();
    // Notes: one read, one written.
    await go('notes');
    await page.getByText('Zebra trip', { exact: true }).first().click();
    await page.getByText('Zebra passport').first().waitFor();
    await button('Back to Notes').click();
    await button('New note').click();
    await page.getByLabel('Note title').fill('Zebra');
    await page.locator('.ProseMirror[contenteditable=true]').pressSequentially('Feed the zebra', { delay: 10 });
    await button('Back to Notes').click();
    // By now the diary is on this device as well. Nobody can read it there.
    await page.waitForTimeout(1500);
    const device = await page.evaluate(readDevice);
    assert.match(device, /karthik_pg_diary_v1::ann::/);
    assert.doesNotMatch(device, /zebra|walrus|quokka|task\.done|app\.open/i);

    const firstVisit = [
      // An alert comes at once for what is due today, before anything else of the app has loaded.
      'app.open home', 'seen.alert t2 2026-12-23', 'seen.offer t1 late 3 2026-12-22', 'offer.swap t1 late 3 2026-12-22',
      'seen.offer t2 next 2026-12-23', 'offer.later t2 next 2026-12-23',
      'search.run home', 'search.open t3 home task 1',
      'screen.open reminder', 'task.plan t3 later 2026-12-24T15:00 2026-12-26T15:00',
      'task.plan t3 1 later 2026-12-26T15:00 2026-12-30T15:00', 'task.done t2 2026-12-23',
      'draft.drop task', 'task.add new1', 'task.bin new1', 'last.undo', 'task.restore new1', 'task.bin new1',
      'focus.ask t3 2 2026-12-30T15:00',
      'screen.open pomodoro', 'focus.start t3 focus', 'focus.pause t3 focus',
      'screen.open notes', 'note.open n4 1 read', 'note.close n4 read', 'note.add new2', 'note.edit new2 14', 'note.close new2 edit',
      'screen.open settings'
    ];
    await go('settings');
    assert.deepEqual(await read(), [firstVisit]);
    assert.deepEqual(guesses, {
      t1: new Set(['finance']), t2: new Set(['health']), t3: new Set(['work']), new1: new Set(['errands'])
    });
    assert(sent.length > 0 && sent.every(pack => pack.includes('app.open')), 'the requests were not looked into');
    assert.doesNotMatch(sent.join(), THEIRS);

    // Without a connection the lines wait on this device, also when the tab is closed right after a press.
    online = false;
    await go('reminder');
    await toggle('Pay the walrus rent').click();
    await page.goto('about:blank');
    await page.close();
    online = true;
    await open('settings');
    await setting(true).waitFor();
    const story = [
      [...firstVisit, 'screen.open reminder', 'task.done t1 3 2026-12-22', 'app.hide reminder'], ['app.open settings']
    ];
    assert.deepEqual(await read(), story);

    // Off means off. What was there stays.
    await setting(true).click();
    await setting(false).waitFor();
    await go('reminder');
    await toggle('Write the zebra report').click();
    await go('settings');
    await setting(false).click();
    await setting(true).waitFor();
    assert.deepEqual(await read(), story);

    // With a vault, everything is encrypted before it leaves this device. That goes for the past as well.
    sent.length = 0;
    await button('Turn on vault').click();
    await page.getByLabel('New vault passphrase').fill('Browser fixture only 123');
    await page.getByLabel('Confirm vault passphrase').fill('Browser fixture only 123');
    await page.getByText('Continue to recovery key').click();
    await page.getByText('I saved my recovery key somewhere safe.').click();
    await page.getByText('Encrypt my workspace now').click();
    await button('Lock vault').waitFor();
    await until(() => diary.packs().every(([, , , , , sealed]) => sealed), 'encrypting the packs of before');
    await go('about');
    await go('settings');
    assert.deepEqual(await read(), [...story, ['screen.open about', 'screen.open settings']]);
    assert(sent.length > 0 && sent.every(pack => pack === 'sealed'));

    await button('Delete').click();
    await button('Delete the diary').click();
    await page.getByText('Your diary is deleted', { exact: true }).waitFor();
    assert.deepEqual(diary.packs(), []);
    assert.doesNotMatch(await page.evaluate(readDevice), /karthik_pg_diary_v1::/);
    console.log('Action diary: a whole visit told in order without a word of theirs, kept while offline, off when it is off, encrypted with a vault, and deleted for good passed');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
