import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { jsPDF } from 'jspdf';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
const errors = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  const signouts = [];
  let cookieSessionActive = false;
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
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.origin === 'https://mock.supabase.co') {
      const rpc = url.pathname.includes('/rpc/contribution');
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
      await page.locator('.notes-library-import-btn').click();
      await page.locator('[role="dialog"] input[type=file]').setInputFiles({
        name, mimeType: 'application/octet-stream', buffer: Buffer.from(data)
      });
      await page.waitForFunction(expected =>
        document.querySelector('[aria-label="Raw note text"]')?.value.includes(expected), text);
      await page.getByLabel('Close import dialog').click();
    }
    console.log('Word and PDF import previews passed');
    await page.getByRole('button', { name: 'New Blank Note' }).click();
    await page.getByLabel('Note title').fill('Local release check');
    await page.locator('.ProseMirror[contenteditable=true]').fill('Keep this paragraph after reload');
    await page.getByRole('button', { name: 'Save & Done' }).click();
    await page.getByText('Local release check', { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText('Local release check', { exact: true }).first().click();
    await page.getByText('Keep this paragraph after reload', { exact: true }).first().waitFor();
    console.log('Notes: editor, save, reload and reader passed');

    await open('reminder');
    const input = page.getByLabel('New primary reminder');
    const chip = page.locator('.smart-sched-row');
    await input.fill('Study for exam tomorrow at 5pm');
    await chip.getByText(/Tomorrow.*5:00 PM/).waitFor();
    await chip.getByRole('button', { name: /Enable smart categories/ }).waitFor();
    // Simulate a returning opted-in user without downloading external weights in CI.
    await page.evaluate(() => localStorage.setItem('karthik_pg_smart_categories_enabled_v1', '1'));
    await input.fill('Pay credit card bill');
    await chip.getByText('Finance', { exact: true }).waitFor();
    assert.equal(await chip.getByText(/Schedule for/).count(), 0);
    await input.fill('Study for exam tomorrow at 5pm');
    await chip.getByText(/Tomorrow.*5:00 PM.*Study/).waitFor();
    await input.fill('Buy');
    assert.equal(await chip.getByText('Apply').count(), 0);
    await input.clear();
    await page.evaluate(() => localStorage.removeItem('karthik_pg_smart_categories_enabled_v1'));
    console.log('Reminder typing, opt-in, category and explicit date passed');
    await input.fill('Review release');
    await input.press('Enter');
    await page.getByLabel('Focus on reminder: Review release').click();
    await page.locator('input[aria-label="Current focus task"]').waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="Current focus task"]')?.value === 'Review release');
    console.log('Reminders to focus timer passed');

    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await open('settings');
      await page.getByRole('heading', { name: 'Account Settings' }).waitFor();
      assert(await page.evaluate(() => {
        const body = document.querySelector('.ws-stage-body');
        return document.documentElement.scrollWidth <= innerWidth && body.scrollWidth <= body.clientWidth + 1;
      }), 'Settings overflow at ' + width);
    }
    console.log('Phone, tablet and desktop settings passed');

    // Seed a legacy localStorage session once to verify one-time migration into HttpOnly cookie BFF
    // and confirm the legacy key is removed from localStorage immediately.
    await page.evaluate(() => localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
      user: { id: 'demo', email: 'demo@example.invalid', user_metadata: { username: 'Demo' } },
      access_token: 'test', refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600
    })));
    await page.reload();
    await page.getByRole('button', { name: 'Sign out here' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('karthik_playground_supabase_session_v1')), null);
    await open('gmail');
    const archive = zipSync({ 'Takeout/Mail/demo.eml': strToU8('Subject: Example\r\nDate: Thu, 01 Jan 1970 00:00:00 GMT\r\n\r\nTest') });
    await page.locator('#gmail-upload-zone input[type=file]').setInputFiles({
      name: 'demo.zip', mimeType: 'application/zip', buffer: Buffer.from(archive)
    });
    await page.getByText(/Scanned 1 total/).waitFor();
    console.log('Local Gmail ZIP scan passed');
    await open('settings');
    const other = await context.newPage();
    await other.goto(origin + '/#settings');
    const here = { name: 'Sign out here' };
    await other.getByRole('button', here).waitFor();
    await page.getByRole('button', here).click();
    for (const tab of [page, other]) {
      await tab.getByText('Guest Session', { exact: true }).waitFor();
    }
    assert.deepEqual(signouts, ['local']);
    assert.deepEqual(errors, []);
    console.log('Account settings, session storage and cross-tab logout passed');
  } catch (error) {
    console.error((await page.locator('body').innerText()).slice(0, 600), errors);
    throw error;
  }
} finally {
  await browser?.close();
  server.httpServer.close();
}
