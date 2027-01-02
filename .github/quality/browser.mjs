import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { jsPDF } from 'jspdf';
import { checkAlerts } from './alerts.mjs';
import { checkCalendar } from './calendar.mjs';
import { checkCalendarCarry } from './calendarCarry.mjs';
import { checkCarry } from './carry.mjs';
import { checkDeletion } from './deletion.mjs';
import { checkDoNow } from './doNow.mjs';
import { checkFinance } from './finance.mjs';
import { checkFinanceFlags } from './financeFlags.mjs';
import { checkFinancePrices } from './financePrices.mjs';
import { checkFocusCard } from './focusCard.mjs';
import { checkHome } from './home.mjs';
import { checkHomeBar } from './homeBar.mjs';
import { checkLateEditor } from './lateEditor.mjs';
import { onTop, openToday } from './leaves.mjs';
import { checkLineBells } from './lineBells.mjs';
import { checkLinked } from './linked.mjs';
import { openLiveSite } from './liveSite.mjs';
import { checkLook } from './look.mjs';
import { checkLostFiles } from './lostFiles.mjs';
import { checkMenu } from './menu.mjs';
import { checkNewVersion } from './newVersion.mjs';
import { checkNextButton } from './nextButton.mjs';
import { checkNextPerson } from './nextPerson.mjs';
import { checkPartsOfDay } from './partsOfDay.mjs';
import { checkFewAndMany, checkNotes } from './notes.mjs';
import { checkOpenNote } from './openNote.mjs';
import { checkRandomUse } from './randomUse.mjs';
import { checkReminders } from './reminders.mjs';
import { checkRepeats } from './repeats.mjs';
import { checkReview } from './review.mjs';
import { checkSprint } from './sprint.mjs';
import { checkSuggestions } from './suggestions.mjs';
import { checkSecretWord } from './secretWord.mjs';
import { checkSearchIndex } from './searchIndex.mjs';
import { answerRows, serverRows } from './serverRows.mjs';
import { checkServerSearch } from './serverSearch.mjs';
import { checkSettings } from './settings.mjs';
import { checkSharedNote } from './sharedNote.mjs';
import { checkSharing } from './sharing.mjs';
import { checkSigning } from './signing.mjs';
import { checkSmartAdd } from './smartAdd.mjs';
import { checkStorage, readDevice } from './storage.mjs';
import { checkTimer } from './timer.mjs';
import { checkTurns } from './turns.mjs';
import { checkSignals, checkTwoDevices } from './twoDevices.mjs';
import { checkTwoTabs } from './twoTabs.mjs';
import { checkWhen } from './when.mjs';
import { checkWindows } from './windows.mjs';

// Keep the entry and its preloaded dependencies within Vite's default chunk budget.
const html = readFileSync('dist/index.html', 'utf8');
const initialScripts = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)];
assert.ok(initialScripts.length, 'No initial scripts in the built page');
for (const [, path] of initialScripts) {
  const bytes = statSync('dist' + path).size;
  assert.ok(bytes <= 500_000, path + ' exceeds 500 kB at ' + bytes + ' bytes');
}

/** Google's return, imports, sharing, the vault and signing out, one after the other in the same browser. */
async function checkMain(browser, origin) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  const signouts = [];
  const forbiddenRequests = [];
  context.on('request', request => {
    const url = new URL(request.url());
    if (/^\/api\/(briefing|smart-schedule|diagram|gmail-extract|prettify)\b/.test(url.pathname) ||
        /generativelanguage|openai\.com|mermaid\.live|diagrams\.net/.test(url.hostname)) {
      forbiddenRequests.push(url.hostname + url.pathname);
    }
  });
  const shared = { id: 'fixture', title: 'Planning together', name: 'Sam', peer: 'sam',
    owner: false, access: 'write', state: 'accepted' };
  const owned = { id: 'owned', title: 'Garden plan', name: 'Pat', peer: 'pat',
    owner: true, access: 'write', state: 'accepted' };
  let library = [shared];
  // One note sent to two people before they could share a copy.
  const trip = ['ann', 'ben'].map(name => ({ id: name, title: 'Trip', name, peer: name, doc: 'doc-' + name,
    source: null, people: 2, owner: true, access: 'write', state: 'accepted', unread: false }));
  const tripText = { 'doc-ann': ['Pack', 'Ann added snacks'], 'doc-ben': ['Pack', 'Ben booked a train'] };
  // Accounts on the owner's note that were deleted or blocked.
  let notices = [];
  let invited;
  let paragraphs = ['First paragraph', 'Last paragraph'];
  let revision = 1;
  const vaultRows = serverRows();
  let cookieSessionActive = false;
  let heldPull = null;
  // Keep all traffic in this browser or on the local static server.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/api/auth') {
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.action === 'refresh') {
        if (body.legacyRefreshToken || cookieSessionActive) {
          cookieSessionActive = true;
          return route.fulfill({
            json: {
              ok: true,
              access_token: 'test',
              expires_at: Date.now() / 1000 + 3600,
              user: { id: 'demo', email: 'demo@example.invalid', user_metadata: { username: 'Demo' } }
            }
          });
        }
        return route.fulfill({ status: 401, json: { error: 'No active session.' } });
      }
      if (body.action === 'signout') {
        cookieSessionActive = false;
        signouts.push(body.scope || 'global');
        return route.fulfill({ json: { ok: true, confirmed: true } });
      }
      return route.fulfill({ status: 400, json: { error: 'Unsupported auth action' } });
    }
    if (url.origin === origin && url.pathname === '/api/auth-oauth') {
      return route.fulfill({ json: { ok: true, access_token: 'test', expires_at: Date.now() / 1000 + 3600,
        user: { id: 'demo', email: 'demo@example.invalid', user_metadata: { username: 'Demo' } } } });
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.origin === 'https://mock.supabase.co') {
      if (url.pathname.endsWith('/rpc/enable_workspace_vault')) {
        const { ring, payloads } = route.request().postDataJSON();
        vaultRows.set('e2ee_keyring_v1', ring);
        for (const [key, data] of Object.entries(payloads)) vaultRows.set(key, data);
        return route.fulfill({ status: 204 });
      }
      if (url.pathname.endsWith('/rpc/account_device_key'))
        return route.fulfill({ json: Buffer.alloc(32, 7).toString('base64') });
      // A database without smart search, so that search works as it did before. serverSearch.mjs has it.
      if (url.pathname.includes('/rpc/smart_search_')) return route.fulfill({ status: 404, json: {} });
      if (url.pathname.endsWith('/playground_kv')) {
        if (heldPull && route.request().method() === 'GET') await heldPull();
        return answerRows(route, vaultRows);
      }
      const rpc = url.pathname.includes('/rpc/contribution');
      if (rpc) {
        const { action, args } = route.request().postDataJSON();
        if (action === 'library' || action === 'inbox') return route.fulfill({ json: { items: library, avatars: {},
          ...(args.notices ? { notices } : {}) } });
        if (action === 'count') return route.fulfill({ json: args.notices ? notices.length : 0 });
        if (action === 'notice_text') return route.fulfill({ json: tripText['doc-ben'] });
        if (action === 'notice_done') {
          notices = notices.filter(item => !args.ids.includes(item.id));
          return route.fulfill({ json: true });
        }
        if (action === 'open' && args.id === 'ben' && !trip.length)
          return route.fulfill({ status: 400, json: { message: 'unavailable' } });
        const place = trip.find(item => item.id === args.id);
        if (action === 'combine') {
          assert.deepEqual(args, { document: 'doc-ben', revision: 3, source: 'trip', others: { 'doc-ann': 3 } });
          for (const item of trip) Object.assign(item, { doc: 'doc-ben', people: 3 });
          return route.fulfill({ json: true });
        }
        if (action === 'invite') { invited = args; return route.fulfill({ json: 'cat' }); }
        if (action === 'search') return route.fulfill({ json: [{ id: 'cat', name: 'cat', email: null, avatar: 3 }] });
        if (action === 'previous') return route.fulfill({ json: args.copy ? tripText['doc-ann'] :
          [{ id: 'doc-ann', changed: '2026-01-01T12:00:00Z', names: ['ann'] }] });
        if (action === 'open' && place) return route.fulfill({ json: { ...place, partial: false, told: true,
          revision: place.people === 3 ? 4 : 3, earlier: place.people === 3 ? 1 : 0,
          people: [{ key: 'owner', name: 'Demo', role: 'owner', state: 'accepted', me: true },
            ...trip.filter(item => item.doc === place.doc).map(item =>
              ({ key: item.id, name: item.name, role: item.access, state: 'accepted', me: false }))],
          lines: tripText[place.doc].map((body, id) =>
            ({ id, body, version: 1, mine: id === 0, by: id === 0 ? 'owner' : place.doc.slice(4) })) } });
        if (action === 'open' && args.id === owned.id) return route.fulfill({ json: { ...owned, revision: 1,
          partial: false, lines: [{ id: 1, body: 'Tomatoes and penguin', mine: true, version: 1 }] } });
        if (action === 'open' || action === 'document') {
          const saving = action === 'document';
          if (saving) {
            assert.equal(args.revision, revision);
            paragraphs = args.lines.map(line => typeof line === 'number' ? paragraphs[line - 1] : line);
            revision++;
          }
          return route.fulfill({ json: { ...shared, revision, saved: saving, partial: false,
            lines: paragraphs.map((body, id) => ({ id, body, mine: id !== 0, version: revision })) } });
        }
      }
      return route.fulfill({ json: rpc ? { items: [], avatars: {} } : [] });
    }
    if (url.origin === origin) return route.fulfill({ json: { available: false } });
    errors.push('Unexpected external request: ' + url.origin);
    return route.abort();
  });

  const page = await context.newPage();
  const open = async view => {
    await page.goto(origin + '/#' + view);
    await page.locator('.ws-shell').waitFor();
  };
  try {
    async function verifyTrash(kind, title, back) {
      const remove = page.getByLabel(`Delete ${kind}: ${title}`, { exact: true });
      await remove.click();
      // It goes at once. The quiet line takes it back, and without that it waits in the bin.
      await remove.waitFor({ state: 'detached' });
      const quiet = page.getByRole('status').filter({ hasText: `Moved to the Recycle Bin: ${title}` });
      await quiet.getByRole('button', { name: 'Undo' }).click();
      await remove.click();
      await remove.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.locator('.menu-item').getByText('Recycle Bin').click();
      const row = page.locator('.recycle-item').filter({ hasText: title });
      await row.getByText(/^deleted today, \d/).waitFor();
      await row.getByRole('button', { name: 'Put it back' }).click();
      await row.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: back }).click();
      await remove.waitFor();
    }

    await open('notes');
    const pdf = new jsPDF();
    pdf.text('Local PDF text', 20, 30);
    const docx = zipSync({
      'word/document.xml': strToU8('<w:document xmlns:w="urn:demo"><w:p><w:r><w:t>Local Word text</w:t></w:r></w:p></w:document>')
    });
    for (const [name, data, text] of [
      ['sample.docx', docx, 'Local Word text'],
      ['sample.pdf', pdf.output('arraybuffer'), 'Local PDF text']
    ]) {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.locator('.notes-library-import-btn').click();
      await page.locator('[role="dialog"] input[type=file]').setInputFiles({
        name, mimeType: 'application/octet-stream', buffer: Buffer.from(data)
      });
      await page.waitForFunction(expected =>
        document.querySelector('[aria-label="Raw note text"]')?.value.includes(expected), text);
      await page.getByLabel('Close import dialog').click();
    }
    console.log('Word and PDF import previews passed');
    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByLabel('Note title').fill('Local release check');
    await page.locator('.ProseMirror[contenteditable=true]').fill('Keep this paragraph after reload');
    assert.equal(await page.getByRole('button', { name: 'Tidy', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
    await page.getByLabel('Note outline').getByText('Keep this paragraph after reload').waitFor();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert(await page.locator('.diagram-dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await page.getByRole('button', { name: 'Close diagram dialog' }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByText('Local release check', { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText('Local release check', { exact: true }).first().click();
    await page.getByText('Keep this paragraph after reload', { exact: true }).first().waitFor();
    console.log('Notes: editor, save, reload and reader passed');

    await page.getByRole('button', { name: 'Back to Notes' }).click();
    await verifyTrash('note', 'Local release check', 'Back to Notes');
    await open('reminder');
    const input = page.getByLabel('New primary reminder');
    const chip = page.getByRole('status', { name: 'Suggestion' });
    // The line to add says the day itself, so what is offered below it does not say it again.
    const understood = page.locator('.reminder-composer .understood');
    await input.fill('Study for exam tomorrow at 5pm');
    await understood.getByText(/Tomorrow.*5:00 PM/).waitFor();
    await chip.getByRole('button', { name: /Enable smart categories/ }).waitFor();
    assert.doesNotMatch(await chip.innerText(), /Tomorrow|5:00/);
    await input.fill('Buy');
    assert.equal(await understood.innerText(), '');
    assert.equal(await chip.getByText('Apply').count(), 0);
    await input.clear();
    console.log('Reminder typing, opt-in, stale clear and explicit date passed');
    await input.fill('Review release');
    await input.press('Enter');
    await verifyTrash('reminder', 'Review release', 'Back to Reminders');
    const toggle = page.getByLabel('Toggle reminder: Review release');
    await toggle.click();
    await page.getByRole('button', { name: /^Completed/ }).click();
    await page.locator('.completed-drawer').getByText('Review release', { exact: true }).waitFor();
    assert.equal(await page.locator('.completed-drawer [aria-label^="Focus on reminder"]').count(), 0);
    await page.locator('.completed-drawer').getByLabel('Toggle reminder: Review release').click();
    await page.getByLabel('Focus on reminder: Review release').waitFor();
    await page.getByLabel('Reminders layout').getByRole('button', { name: 'Calendar' }).click();
    await page.getByLabel('Month Calendar').waitFor();
    await page.locator('.ws-nav').getByRole('button', { name: 'Reminders', exact: true }).click();
    await page.getByLabel('Focus on reminder: Review release').click();
    await page.getByRole('button', { name: 'Open the Focus Timer' }).click();
    await page.locator('[aria-label="Current focus task"]').waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="Current focus task"]')?.value === 'Review release');
    console.log('Reminders to focus timer passed');

    // Exercise both surfaces with the same locally enabled worker. CI never
    // downloads a model and the runtime cache starts empty.
    await open('reminder');
    await input.fill('Prepare for launch');
    const mockModel = (fails = false) => page.evaluate(fails => {
      window.Worker = class extends EventTarget {
        postMessage({ id, type, text }) {
          const embedding = Array(384).fill(0);
          embedding[/launch plans|local release check|review release/.test(text) ? 0 : 1] = 1;
          const data = fails ? { id, type: 'error', message: 'offline' }
            : { id, type: type === 'warmup' ? 'ready' : 'embedding', embedding };
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data })));
        }
        terminate() {}
      };
    }, fails);
    await mockModel();
    await chip.getByRole('button', { name: /Enable smart categories/ }).click();
    await page.waitForFunction(() => localStorage.getItem('karthik_pg_smart_categories_enabled_v1') === '1');
    await page.evaluate(() => { location.hash = 'home'; });
    // The line to find or add anything stands above the list of today, behind the number on Home.
    await openToday(page);
    const search = page.locator('.today .universal-search-input');
    const badge = page.locator('.today .universal-search-hint');
    await badge.getByText('Smart search', { exact: true }).waitFor();
    assert.match(await search.getAttribute('placeholder'), /by meaning/);
    await search.fill('launch plans');
    const related = page.locator('.today .universal-search-results');
    await related.getByText('Local release check', { exact: true }).waitFor();
    await related.getByText('Related by meaning', { exact: true }).waitFor();
    await search.fill('unrelated');
    assert.equal(await related.getByText('Local release check', { exact: true }).count(), 0);
    await search.clear();
    await page.keyboard.press('Control+k');
    await page.locator('.cmd-input').fill('launch plans');
    await page.getByText('Related note', { exact: true }).first().waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('karthik_pg_smart_categories_enabled_v1'));
    // With the model off, promise keyword search only and give phones the full width.
    await page.reload();
    await openToday(page);
    await badge.getByText('Turn on smart search', { exact: true }).waitFor();
    assert.doesNotMatch(await search.getAttribute('placeholder'), /by meaning/);
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 850 });
    await badge.waitFor({ state: 'hidden' });
    await page.setViewportSize(desktop);
    await badge.waitFor({ state: 'visible' });
    // Phones have no badge, so the results offer the same switch. A failure can be retried in place.
    await page.setViewportSize({ width: 390, height: 850 });
    await search.fill('launch plans');
    const status = related.locator('.smart-search-status');
    await mockModel(true);
    await status.getByRole('button', { name: 'Turn on smart search' }).click();
    await status.getByRole('button', { name: 'Try again' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.setViewportSize(desktop);
    await search.clear();
    await page.keyboard.press('Control+k');
    await page.locator('.cmd-input').fill('launch plans');
    await page.locator('.cmd-card').getByRole('button', { name: 'Try again' }).waitFor();
    await page.keyboard.press('Escape');
    // The worker from the failed attempt lives on in this page, so begin a new one.
    await page.reload();
    await openToday(page);
    await mockModel();
    await badge.click();
    await badge.getByText('Smart search', { exact: true }).waitFor();
    await search.fill('launch plans');
    await related.getByText('Related by meaning', { exact: true }).waitFor();
    // Reading is deliberately slower on small devices, including CI, but must finish.
    await status.waitFor({ state: 'detached', timeout: 45_000 });
    await search.clear();
    await page.evaluate(() => localStorage.removeItem('karthik_pg_smart_categories_enabled_v1'));
    await page.reload();
    console.log('Hybrid search on Home and command palette passed');

    // People who used smart search before the smaller engine get it once, and the
    // old engine leaves the device. The model's own cache must survive.
    await page.evaluate(async () => {
      localStorage.setItem('karthik_pg_smart_categories_enabled_v1', '1');
      await (await caches.open('local-inference-v1')).put('/assets/old-engine.wasm', new Response('old'));
      await (await caches.open('smart-schedule-bge-v1')).put('/model', new Response('model'));
    });
    await page.reload();
    // waitForFunction does not wait for async checks, so poll inside the page.
    assert(await page.evaluate(async () => {
      for (let i = 0; i < 120 && await caches.has('local-inference-v1'); i++) {
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      return !await caches.has('local-inference-v1');
    }), 'The old engine was not removed');
    const saved = await page.evaluate(async () => {
      const engine = await caches.open('local-inference-v2');
      const files = await engine.keys();
      return {
        files: files.map(file => new URL(file.url).pathname),
        bytes: (await (await engine.match(files[0])).arrayBuffer()).byteLength,
        model: !!await (await caches.open('smart-schedule-bge-v1')).match('/model')
      };
    });
    assert.equal(saved.files.length, 1);
    assert.match(saved.files[0], /^\/assets\/ort-wasm-simd-threaded-[\w-]+\.wasm$/);
    assert(saved.bytes > 10e6 && saved.bytes < 20e6, 'Unexpected engine size ' + saved.bytes);
    assert(saved.model, 'The model was removed');
    await page.evaluate(async () => {
      localStorage.removeItem('karthik_pg_smart_categories_enabled_v1');
      await Promise.all(['local-inference-v2', 'smart-schedule-bge-v1'].map(name => caches.delete(name)));
    });
    await page.reload();
    console.log('One-time engine replacement passed');

    // Skipped by the build when the model's home is unreachable. The app then uses
    // the full file, so report that here without failing.
    const zipped = await page.evaluate(async () => {
      const res = await fetch('/assets/bge-small-int8-ea104dac.bin');
      const packed = new Uint8Array(await res.arrayBuffer());
      if (packed[0] !== 0x1f || packed[1] !== 0x8b) return null;
      const model = await new Response(new Response(packed).body
        .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', model));
      return { size: packed.length, hash: [...hash].map(b => b.toString(16).padStart(2, '0')).join('') };
    });
    if (zipped) {
      assert(zipped.size < 23e6, 'Unexpected zipped size ' + zipped.size);
      assert.equal(zipped.hash, 'bf64d05457cb391fa88d045faf5927a15ea36d96228ddf23ea970087afdc1197');
      console.log('Zipped model unpacks to the original');
    } else console.warn('This build has no zipped model');

    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await open('settings');
      await page.getByRole('heading', { name: 'Settings' }).waitFor();
      assert(await page.evaluate(() => {
        const body = document.querySelector('.ws-stage-body');
        return document.documentElement.scrollWidth <= innerWidth && body.scrollWidth <= body.clientWidth + 1;
      }), 'Settings overflow at ' + width);
    }
    console.log('Phone, tablet and desktop settings passed');

    // The dock belongs to the drawer: phones and every touch tablet, never a mouse-driven desktop.
    async function checkDock(tab, where) {
      const state = await tab.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const dock = box(document.querySelector('.ws-mobile-dock'));
        const tabs = [...document.querySelectorAll('.ws-mobile-tab')];
        const labels = tabs.map(el => box(el.lastElementChild));
        const boxes = tabs.map(box);
        return {
          count: tabs.length,
          atBottom: Math.abs(dock.bottom - innerHeight) <= 1 && Math.abs(dock.width - innerWidth) <= 1,
          belowContent: box(document.querySelector('.ws-stage-body')).bottom <= dock.top + 1,
          offCentre: Math.abs(boxes[0].left - (innerWidth - boxes.at(-1).right)),
          sizes: boxes.every(b => b.width >= 44 && b.height >= 44 && b.width <= 113),
          aligned: labels.every(b => Math.abs(b.top - labels[0].top) <= 1),
          fits: tabs.every(el => el.scrollWidth <= el.clientWidth) &&
            document.documentElement.scrollWidth <= innerWidth
        };
      });
      assert.deepEqual({ ...state, offCentre: state.offCentre <= 1 }, { count: 6, atBottom: true,
        belowContent: true, offCentre: true, sizes: true, aligned: true, fits: true }, 'Dock at ' + where);
    }
    // Creator centred in the picture's width, and the words of the two links end and begin equally far from there.
    async function checkHomeFooter(tab, where) {
      await tab.locator('.home-footer-row').waitFor();
      const state = await tab.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const middle = el => box(el).left + box(el).width / 2;
        const row = document.querySelector('.home-footer-row');
        const [left, right] = [...row.querySelectorAll('.home-privacy-link')].map(box);
        const centre = middle(document.querySelector('.home'));
        return {
          centred: Math.abs(middle(row.querySelector('.home-about-btn')) - centre) <= 1,
          balanced: left.right <= centre && Math.abs((centre - left.right) - (right.left - centre)) <= 1,
          fits: row.scrollWidth <= row.clientWidth && left.left >= 0 && right.right <= innerWidth
        };
      });
      assert.deepEqual(state, { centred: true, balanced: true, fits: true }, 'Home footer at ' + where);
    }
    const touch = await context.browser().newContext({ serviceWorkers: 'block', isMobile: true, hasTouch: true });
    touch.on('weberror', error => errors.push(error.error().message));
    await touch.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    });
    const device = await touch.newPage();
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [820, 1180], [1180, 820], [1366, 1024]]) {
      await device.setViewportSize({ width, height });
      await device.goto(origin + '/#home');
      await device.locator('.ws-mobile-dock').waitFor();
      await checkDock(device, `${width}x${height}`);
      await checkHomeFooter(device, `${width}x${height}`);
    }
    await device.locator('.ws-mobile-dock').getByText('Reminders', { exact: true }).waitFor();
    await device.setViewportSize({ width: 390, height: 844 });
    assert(await device.locator('.ws-mobile-auth').getByRole('button', { name: 'Sign in' }).isVisible());
    await device.locator('.ws-bar').getByRole('button', { name: 'Guest settings' }).tap();
    await device.getByText('Guest session', { exact: true }).waitFor();
    await touch.close();
    await open('home');
    for (const width of [1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 850 });
      await page.locator('.ws-mobile-dock').waitFor({ state: 'detached' });
      assert(await page.locator('.ws-sidebar').isVisible());
      await checkHomeFooter(page, width);
    }
    await open('settings');
    console.log('Footer on phones and tablets, sidebar on desktop passed');

    // Seed a legacy localStorage session once to verify one-time migration into HttpOnly cookie BFF
    // and confirm the legacy key is removed from localStorage immediately.
    await page.evaluate(() => localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
      user: { id: 'demo', email: 'demo@example.invalid', user_metadata: { username: 'Demo' } },
      access_token: 'test', refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600
    })));
    await page.reload();
    await page.getByRole('button', { name: 'Sign out here' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('karthik_playground_supabase_session_v1')), null);
    // Previously bookmarked import links must resolve to the home page.
    await open('gmail');
    await openToday(page);
    await page.getByRole('group', { name: 'The next days', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Why our own AI', exact: true }).waitFor();
    assert.equal(await page.getByText('Gmail Import', { exact: true }).count(), 0);
    console.log('Signed-in local summary passed');
    const wide = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await onTop(page).locator('.leaf-back').click();
    // The button to the account comes up right under the way back. A press on it this soon would be a double tap.
    await page.waitForTimeout(400);
    const account = page.locator('.ws-bar').getByRole('button', { name: 'Account settings' });
    await account.locator('svg[viewBox="0 0 48 48"]').waitFor();
    await checkDock(page, 'signed-in phone');
    // Signing out lives in Settings, so no other view repeats it.
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      assert.equal(await page.getByRole('button', { name: /sign (out|in|up)/i }).count(), 0, 'Account capsules at ' + width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await account.click();
    await page.getByRole('heading', { name: 'Settings' }).waitFor();
    await page.setViewportSize(wide);
    console.log('The profile picture on Home opens account settings');
    await open('notes');
    await page.getByText(shared.title, { exact: true }).click();
    const paper = page.getByRole('article', { name: 'Shared note' });
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = paper.getByRole('textbox', { name: 'Shared note text' });
    assert.equal(await editor.inputValue(), paragraphs.join('\n'));
    const text = ['First paragraph', 'Wrapped text for both authors. '.repeat(20), '', 'Last paragraph'].join('\n');
    await editor.fill(text);
    await paper.locator('.paper-mirror .theirs').getByText('First paragraph').waitFor();
    await paper.locator('.paper-mirror .mine').getByText(/Wrapped text/).waitFor();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert(await editor.evaluate(el => el.scrollHeight <= el.clientHeight + 2 &&
        el.scrollWidth <= el.clientWidth + 2 && el.clientWidth === el.previousElementSibling.clientWidth));
    }
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    assert.equal(paragraphs.join('\n'), text);
    assert.equal(await paper.locator('.mine,.theirs,textarea').count(), 0);
    assert.equal(await paper.getByText(/original/i).count(), 0);
    console.log('Shared document multiline editing, highlights and save passed');
    // An owner has a private original and a shared copy, but sees one note.
    vaultRows.set('karthik_playground_notes_v1', [{ id: 'garden', title: owned.title, shareIds: [owned.id],
      html: '<p>Tomatoes and secret compost</p>', createdAt: 100, updatedAt: 100 }]);
    library = [shared, owned];
    await open('notes');
    await page.reload();
    const card = page.locator('.note-library-card').filter({ hasText: owned.title });
    await card.getByText('Private original').waitFor();
    assert.equal(await card.count(), 1);
    await card.locator('.note-library-title').click();
    await paper.getByText('Tomatoes and penguin').waitFor();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert(await paper.locator('.paper-version').evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    await paper.getByRole('button', { name: 'See original version' }).click();
    await page.locator('.note-reader-body').getByText('Tomatoes and secret compost').waitFor();
    await open('home');
    const lookup = (await openToday(page)).getByRole('searchbox').first();
    const results = page.locator('.today').getByRole('group', { name: /^Notes?\b/ }).locator('.universal-result-btn');
    const only = async (text, pill) => {
      await lookup.fill(text);
      await results.filter({ hasText: pill }).waitFor();
      assert.equal(await results.count(), 1);
    };
    await only('tomatoes', 'Shared · @Pat');
    await only('compost', 'Private original');
    await results.click();
    await page.locator('.note-reader-body').getByText('secret compost').waitFor();
    await open('home');
    await openToday(page);
    await only('penguin', 'Shared · @Pat');
    await results.click();
    await paper.getByText('Tomatoes and penguin').waitFor();
    await page.getByRole('button', { name: 'Back to Notes' }).click();
    await page.getByRole('searchbox', { name: 'Search notes' }).fill('penguin');
    await card.getByText('penguin').waitFor();
    // Separate copies become one, nothing is lost and the next person joins it.
    vaultRows.set('karthik_playground_notes_v1', [{ id: 'trip', title: 'Trip', shareIds: ['ann', 'ben'],
      html: '<p>Pack my private list</p>', createdAt: 100, updatedAt: 100 }]);
    library = trip;
    await open('notes');
    await page.reload();
    await page.getByRole('button', { name: 'Combine copies' }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await panel.getByLabel('Copy with @ben').check();
    await panel.locator('mark').getByText('Ann added snacks').waitFor();
    assert.equal(await panel.locator('mark').count(), 1);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await panel.getByRole('button', { name: 'Combine copies' }).click();
    await panel.getByText('Everyone now shares one copy.').waitFor();
    assert.equal(await panel.locator('.cn-card').count(), 1);
    await panel.getByRole('button', { name: 'Stop sharing with @ann' }).waitFor();
    await panel.getByRole('button', { name: 'Open note' }).click();
    await paper.getByText('Ben booked a train').waitFor();
    assert.equal(await paper.locator('.paper-people li').count(), 3);
    await paper.getByText('Earlier copies 1').click();
    await paper.getByText('Shared with @ann').click();
    await paper.getByText('Ann added snacks').waitFor();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    assert.equal(await paper.locator('.paper-mirror .theirs.hue-2').textContent(), 'Ben booked a train');
    await page.setViewportSize({ width: 390, height: 850 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({ width: 1440, height: 850 });
    await paper.getByRole('button', { name: 'See original version' }).click();
    await page.getByRole('button', { name: 'Invite' }).click();
    await panel.getByText('Joins the shared copy with @ann, @ben.').waitFor();
    await panel.getByText('Preview shared text').click();
    await panel.locator('pre').getByText('Ben booked a train').waitFor();
    assert.equal(await panel.getByText('private list').count(), 0);
    await panel.getByLabel('Who would you like to invite?').fill('cat');
    await panel.getByRole('button', { name: /@cat/ }).click();
    await panel.getByRole('button', { name: 'Confirm invite' }).click();
    await panel.getByText('Invitation sent.').waitFor();
    assert.deepEqual(invited, { document: 'doc-ben', source: 'trip', recipient: 'cat', handle: 'cat', access: 'read' });
    await panel.getByRole('button', { name: 'Close notifications' }).click();
    console.log('Combining copies, people on one copy and joining it passed');
    // Both people lose their accounts while the owner is reading the shared note.
    await open('notes');
    await page.reload();
    const tripCard = page.locator('.note-library-card').filter({ hasText: 'Trip' });
    await tripCard.locator('.shared-pair').waitFor();
    // The page reaches the shared text through the first person on it.
    trip.reverse();
    await page.reload();
    await tripCard.locator('.note-library-title').click();
    await paper.getByText('Ben booked a train').waitFor();
    trip.length = 0;
    notices = [['ann', 'deleted'], ['ben', 'blocked']].map(([name, reason]) => ({ id: 'gone-' + name, share: name,
      doc: 'doc-ben', title: 'Trip', source: 'trip', name, reason, others: 0, last: true, edited: true, earlier: 1 }));
    await panel.getByText('Nobody else is on this note, so it is a normal note again.').waitFor({ timeout: 15_000 });
    await panel.getByText('Read the shared version').click();
    await panel.getByText('Ben booked a train').waitFor();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gone-${width}.png` });
    }
    await panel.getByRole('button', { name: 'Save as a note' }).click();
    await panel.getByText('Saved to your notes as').waitFor();
    assert.equal(await panel.getByText('@ann').count(), 0);
    await panel.getByRole('button', { name: 'Close notifications' }).click();
    await page.locator('.note-reader-body').getByText('Pack my private list').waitFor();
    assert.equal(await paper.count(), 0);
    await page.getByRole('button', { name: 'Back to Notes' }).click();
    await tripCard.filter({ hasText: '(shared version)' }).waitFor();
    assert.equal(await tripCard.count(), 2);
    assert.equal(await tripCard.locator('.shared-pair, .library-version').count(), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gone-after.png` });
    await page.reload();
    await tripCard.filter({ hasText: '(shared version)' }).locator('.note-library-title').click();
    await page.locator('.note-reader-body').getByText('Ben booked a train').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Notifications, 0 unread' }).count() > 0, true);
    console.log('Deleted and blocked accounts: notice, kept text and a normal note again passed');
    library = [shared];
    console.log('One card per shared note, owner-only original and search in both versions passed');
    await open('settings');
    const other = await context.newPage();
    await other.goto(origin + '/#settings');
    const here = { name: 'Sign out here' };
    await other.getByRole('button', here).waitFor();
    const noteKey = 'karthik_playground_notes_v1';
    vaultRows.set(noteKey, [{ id: 'test', title: 'Synced vault example', html: '<p>Only in the vault</p>',
      createdAt: 100, updatedAt: 100 }]);
    const phrase = 'Browser fixture only 123';
    await page.getByRole('button', { name: 'Turn on vault' }).click();
    await page.getByLabel('New vault passphrase').fill(phrase);
    await page.getByLabel('Confirm vault passphrase').fill(phrase);
    await page.getByText('Continue to recovery key').click();
    await page.getByText('I saved my recovery key somewhere safe.').click();
    await page.getByText('Encrypt my workspace now').click();
    const unlock = async tab => {
      await tab.getByPlaceholder('Enter your vault passphrase').fill(phrase);
      await tab.getByRole('button', { name: 'Unlock vault', exact: true }).click();
      await tab.getByText('Lock vault', { exact: true }).waitFor();
    };
    await unlock(other);
    assert.equal(vaultRows.get(noteKey).__e2ee, 1);
    await other.evaluate(() => { window.location.hash = 'notes'; });
    await other.getByText('Synced vault example', { exact: true }).first().waitFor();
    await page.getByText('Lock vault', { exact: true }).click();
    for (const tab of [page, other]) {
      await tab.getByText('Unlock your private vault').waitFor();
      assert.equal(await tab.locator('.ws-shell').count(), 0);
    }
    assert(await page.evaluate(async key => {
      const scoped = 'u_demo::' + key;
      const db = await new Promise(resolve => {
        const open = indexedDB.open('karthik-playground-db');
        open.onsuccess = () => resolve(open.result);
      });
      const record = await new Promise(resolve => {
        const get = db.transaction('kv').objectStore('kv').get(scoped);
        get.onsuccess = () => resolve(get.result);
      });
      db.close();
      // Uploaded work is no longer kept on the device, not even encrypted.
      return !localStorage.getItem(scoped) && record === undefined;
    }, noteKey));
    assert(!(await page.evaluate(readDevice)).includes('Synced vault example'));
    await other.goto(origin + '/#settings');
    await page.reload();
    await unlock(page);
    await unlock(other);
    console.log('Vault activation, cross-tab lock and reload unlock passed');
    await page.getByRole('button', here).click();
    for (const tab of [page, other]) {
      await tab.getByText('Guest session', { exact: true }).waitFor();
    }
    assert.deepEqual(signouts, ['local']);
    // Sign out in one tab while Google sign-in is still loading the workspace in another.
    const callback = origin + '/auth/callback?code=example&oauth_state=state#settings';
    let release;
    const released = new Promise(resolve => { release = resolve; });
    const pulling = new Promise(resolve => {
      heldPull = () => { resolve(); return released; };
    });
    await page.goto(callback);
    await pulling;
    await other.evaluate(() => new BroadcastChannel('playground-auth-session-v2').postMessage({ type: 'signed-out' }));
    await page.evaluate(() => { location.hash = 'settings'; });
    await page.getByText('Guest session', { exact: true }).waitFor();
    const settled = page.waitForResponse(response => response.url().includes('/playground_kv'));
    heldPull = null;
    release();
    await settled;
    await page.waitForTimeout(500);
    assert.equal(await page.getByRole('button', here).count(), 0);
    assert.equal(await page.getByText('Guest session', { exact: true }).count(), 1);
    // Without interruption the same sign-in reaches this account's locked vault.
    await page.goto(callback);
    await page.getByText('Unlock your private vault').waitFor();
    console.log('Google sign-in and sign-out from another tab passed');
    assert.deepEqual(forbiddenRequests, []);
    assert.deepEqual(errors, []);
    console.log('Account settings, session storage and cross-tab logout passed');
  } catch (error) {
    console.error((await page.locator('body').innerText()).slice(0, 600), errors);
    throw error;
  }
  await context.close();
}

/**
 * All walks, the longest first. `node browser.mjs` takes all of them, and `node browser.mjs 1/2` every second
 * one, so that two machines share them. Whatever is in this list runs in exactly one part.
 * `node browser.mjs checkNotes checkTimer` takes only these.
 */
const WALKS = [
  checkMain, checkStorage, checkTwoTabs, checkAlerts, checkHome, checkNextButton, checkSprint, checkSuggestions, checkDoNow,
  checkLook, checkTimer, checkSettings, checkSigning, checkNextPerson, checkCarry, checkCalendar, checkOpenNote, checkWhen,
  checkLineBells, checkServerSearch, checkSharing, checkSharedNote, checkDeletion, checkNotes, checkFewAndMany, checkReminders, checkPartsOfDay,
  checkRepeats, checkReview, checkSearchIndex, checkCalendarCarry, checkTurns, checkFocusCard, checkTwoDevices, checkSignals, checkNewVersion, checkSecretWord, checkRandomUse, checkLostFiles, checkLateEditor, checkWindows, checkLinked,
  checkMenu, checkHomeBar, checkSmartAdd, checkFinance, checkFinanceFlags, checkFinancePrices
];
/**
 * These also run in Firefox and in WebKit, the engine of Safari (`BROWSER=webkit`). The others need tools that only
 * Chromium has, like typing the way a phone does, or measure places to the pixel, where letters are wider or
 * narrower elsewhere. Saving, several devices, reminders, the calendar, sharing and a new version are the same in all three.
 */
const EVERYWHERE = [
  checkNewVersion, checkTwoDevices, checkSignals, checkTwoTabs, checkSecretWord, checkRandomUse, checkReminders, checkSharing, checkServerSearch,
  checkSearchIndex, checkSettings, checkRepeats, checkTurns, checkWhen, checkReview, checkFocusCard, checkSprint, checkDoNow, checkNextButton,
  checkLostFiles, checkLateEditor, checkWindows, checkFewAndMany, checkPartsOfDay, checkLinked, checkCalendar,
  checkMenu, checkHomeBar, checkSmartAdd, checkFinance, checkFinanceFlags, checkFinancePrices
];
const wanted = process.argv.slice(2);
const all = (process.env.BROWSER ?? 'chromium') === 'chromium' ? WALKS : EVERYWHERE;
const byName = wanted.filter(name => name.startsWith('check'));
const [part, parts] = byName.length ? [1, 1] : (wanted[0] ?? '1/1').split('/').map(Number);
const waiting = byName.length ? WALKS.filter(walk => byName.includes(walk.name)) : all.filter((_, i) => i % parts === part - 1);
assert.ok(waiting.length && waiting.length >= byName.length, `There is no ${wanted.join(' ')}`);
const [mine, passed, failed] = [waiting.length, [], []];

const site = await openLiveSite(process.env.BROWSER);
/**
 * The machines of GitHub have no graphics chip. There WebKit prepares each kind of drawing on the processor when it needs
 * it for the first time, and then keeps it. For Home, with several walks at once, that took as long as a walk waits
 * for a press. So Home is drawn once before they begin. That takes 2 to 6 seconds. If it ever takes 20, Home got too heavy.
 */
async function drawHomeOnce() {
  const start = Date.now();
  const context = await site.browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(site.origin + '/#home');
  await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).first().click({ trial: true, timeout: 20_000 });
  await context.close();
  console.log(`Home was drawn for the first time after ${((Date.now() - start) / 1000).toFixed(1)} s`);
}
/** With `PICTURES`, a folder, pictures of all pages that are open when a walk fails, also those of its neighbours. */
async function showPages(name) {
  if (!process.env.PICTURES) return;
  const pages = site.browser.contexts().flatMap(context => context.pages());
  await Promise.all(pages.map((page, i) => page.screenshot({ path: `${process.env.PICTURES}/${name}-${i}.png`, timeout: 5000 }).catch(() => {})));
}
try {
  if (process.env.BROWSER === 'webkit') await drawHomeOnce();
  // Each walk opens several pages of its own. With all of them together a page on a small machine needs
  // longer to load than a walk waits for it, so only a few run side by side.
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (waiting.length) {
      const walk = waiting.shift();
      const start = Date.now();
      // One that fails does not hold up the others, so that a run shows everything that is wrong.
      await walk(site.browser, site.origin).then(
        () => passed.push(`${walk.name} ${Math.round((Date.now() - start) / 1000)} s`),
        async error => {
          failed.push(walk.name);
          console.error(`FAILED ${walk.name}:`, error);
          await showPages(walk.name);
        }
      );
    }
  }));
  assert.deepEqual(failed, []);
  assert.equal(passed.length, mine);
  console.log(`Part ${byName.length ? 'by name' : `${part} of ${parts}`}: ${mine} of ${all.length} walks passed. ${passed.join(', ')}`);
} finally {
  await site.close();
}
