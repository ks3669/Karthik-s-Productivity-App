import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DESKTOP, NOTES, NOTES_BIN, PASSPHRASE, REMINDERS, REMINDERS_BIN, SUMMARY, note, open, readable, until } from './account.mjs';
import { settled } from './leaves.mjs';

// What is on the Settings page is set once and then forgotten, so a row that gets lost is easily missed.
// This names every row with its controls, as a guest and signed in, and then uses them: what each one
// does, what it says when it fails, and where the keyboard is afterwards. At the end it opens the
// longest forms on small phones and asks whether everything can be read and pressed there.

/** Every row and what can be done in it. A row or a control that is missing here has been lost. */
const LOOK = [
  '# Look',
  'Light or dark: Light, Dark, Match device',
  'Background: Picture, Only colors, Plain',
  'Colors: Plum Velvet, Studio Monochrome, Classic Ocean, Matcha Sage, Desert Sandstone, Lavender Dusk',
  'Snow: Snow',
  '# Focus Timer',
  'Minutes: Focus, Short break, Long break',
  'Chime: Chime',
  'Start the next round by itself: Start the next round by itself',
  '# Privacy and dictation',
  'Made on this device: Privacy Policy'
];
const DATA = ['Dictation language: Voice dictation language', '# Your data',
  'Backup: Download everything as PDF, Download everything as Word, Download everything as CSV, Download everything as Markdown, Download everything as JSON'];
const GUEST_ROWS = ['# Guest session: Sign in or sign up', ...LOOK, ...DATA, '# Clear guest workspace: Clear data', 'Your guest number: guest_…'];
const ACCOUNT_ROWS = ['# @ann: Change profile picture, Sign out everywhere', 'What we call you: What we call you', 'Sync: Sync now', 'This browser: Sign out here',
  'Private vault · Off: Turn on vault', 'Password: Send reset email', ...LOOK, 'Smart Search: Smart Search', ...DATA,
  'Reload from the cloud: Reload', '# Delete my account: Delete my account…', 'Your account is kept in Supabase Cloud.'];

export async function checkSettings(browser, origin) {
  await Promise.all([[guest, smallScreens], [account, vault]].map(async walks => {
    for (const walk of walks) await walk(browser, origin);
  }));
  console.log('Settings: every row for guests and accounts, the vault, wrong turns, keyboard and small phones passed');
}

async function openSettings(...how) {
  const opened = await open(...how);
  const { page, press } = opened;
  await page.locator('.settings').waitFor();
  // Opens a question, which unfolds below its row. On a slow machine a press on something that still moves can end beside
  // it, and then nothing is answered.
  const ask = async name => {
    await press(name);
    await settled(page);
  };
  return { ...opened, ask };
}

/** The whole page in short: a line for each row, with the names of what can be pressed or typed in. */
const rows = page => page.locator('.settings').evaluate(settings => {
  const nameOf = one => one.getAttribute('aria-label') ??
    [...(one.labels?.[0] ?? one).querySelectorAll('*'), one.labels?.[0] ?? one].flatMap(part => [...part.childNodes])
      .filter(part => part.nodeType === 3 && !part.parentElement.closest('.sr-only')).map(part => part.data.trim()).join('');
  const seen = (inside, what) => [...inside.querySelectorAll(what)].filter(one => !one.closest('dialog'));
  return seen(settings, 'h2, h3, .settings-foot').map(name => {
    const all = name.closest('.settings-who, .settings-row, .delete-account') ?? name;
    const controls = seen(all, 'button, a, input, select').map(nameOf);
    return (name.matches('h2') ? '# ' : '') + [name.innerText.trim().replace(/guest_\w+/, 'guest_…'), controls.join(', ')].filter(Boolean).join(': ');
  });
});

async function guest(browser, origin) {
  const { page, button, press, ask, row, says, toast, stored, hasKeyboard, done } = await openSettings(browser, origin, DESKTOP, false);
  assert.deepEqual(await rows(page), GUEST_ROWS, 'every row of a guest');
  assert.equal(await page.title(), 'Settings · Productivity Hub');
  const body = page.locator('body');
  const look = async (attribute, value) => until(async () => await body.getAttribute(attribute) === value, `${attribute} is ${value}`);

  // Light, dark, and what the device says.
  await press('Dark');
  await look('data-active-mode', 'dark');
  await press('Match device');
  await look('data-active-mode', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await look('data-active-mode', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // Resting on a look shows the app in it, and the words say that nothing is chosen yet.
  const sample = name => page.locator('.look').filter({ hasText: name });
  const places = await page.locator('.look').evaluateAll(all => all.map(one => Math.round(one.getBoundingClientRect().top)));
  assert.deepEqual(places.map(top => places.indexOf(top)), [0, 0, 0, 3, 3, 3], 'six looks in two full rows');
  await sample('Lavender Dusk').hover();
  await page.getByText('This is Lavender Dusk. Press it to keep it.').waitFor();
  await look('data-theme-palette', 'lavender');
  await page.getByRole('heading', { name: 'Focus Timer' }).hover();
  await page.getByText('Rest the mouse on one to try it. Press it to keep it.').waitFor();
  await look('data-theme-palette', 'velvet');
  await sample('Matcha Sage').click();
  await page.mouse.move(640, 5);
  await look('data-theme-palette', 'matcha');

  // How much snow is only a question while it snows.
  const toggle = name => page.getByRole('switch', { name, exact: true });
  const amount = page.getByLabel('How much snow');
  assert.equal(await amount.count(), 0);
  await toggle('Snow').click();
  assert.deepEqual(await amount.locator('option').allInnerTexts(), ['Gentle', 'Balanced', 'Cozy flurry']);
  await amount.selectOption('Cozy flurry');
  await page.getByLabel('Voice dictation language').selectOption('German (DE)');
  await page.waitForTimeout(700);
  await page.reload();
  await look('data-theme-palette', 'matcha');
  await until(async () => await amount.inputValue() === 'blizzard', 'the amount of snow is kept');
  assert.equal(await page.getByLabel('Voice dictation language').inputValue(), 'de-DE');
  await toggle('Snow').click();
  await amount.waitFor({ state: 'detached' });

  // The timer has the same lengths and switches. A field that was emptied does not fill itself in between.
  const minutes = row('Minutes').getByLabel('Focus');
  await minutes.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  assert.equal(await minutes.inputValue(), '');
  await page.keyboard.type('30');
  await row('Minutes').getByLabel('Long break').fill('20');
  await toggle('Chime').click();
  await toggle('Start the next round by itself').click();
  await page.goto(`${origin}/#pomodoro`);
  await page.locator('#timerDisplay').getByText('30:00').waitFor();
  await press('Timer settings');
  assert.deepEqual(await page.locator('.timer-options').evaluate(options => [
    ...[...options.querySelectorAll('input')].map(field => field.value),
    ...[...options.querySelectorAll('[role=switch]')].map(one => one.getAttribute('aria-checked'))
  ]), ['30', '5', '20', 'false', 'true'], 'the timer page has what was set in Settings');
  await page.goto(`${origin}/#settings`);

  // Five kinds of files, and the one to read again has everything in it.
  for (const [kind, ending] of [['PDF', 'pdf'], ['Word', 'docx'], ['CSV', 'csv'], ['Markdown', 'md'], ['JSON', 'json']]) {
    const [file] = await Promise.all([page.waitForEvent('download'), press(`Download everything as ${kind}`)]);
    assert.match(file.suggestedFilename(), new RegExp(`^productivity-hub-\\d{4}-\\d\\d-\\d\\d\\.${ending}$`));
    await toast(`Downloaded ${file.suggestedFilename()}`);
    if (kind === 'JSON') assert.match(await readFile(await file.path(), 'utf8'), /Garden plan[^]*Water the plants|Water the plants[^]*Garden plan/);
  }
  // Clearing is asked about. Only the answer deletes, and only what the words say.
  // A double click opens the question and leaves it open.
  await button('Clear data').dblclick();
  await settled(page);
  await press('Keep them');
  await hasKeyboard(button('Clear data'));
  assert.equal((await stored(NOTES)).length, 1);
  await ask('Clear data');
  await page.getByRole('group', { name: 'This cannot be undone.' }).getByRole('button', { name: 'Delete all of it' }).click();
  await toast('Your reminders, notes and statements here are deleted');
  assert.equal(await stored(SUMMARY), null, 'the old summary is gone');
  await hasKeyboard(button('Clear data'));
  await until(async () => await minutes.inputValue() === '25', 'the timer is set back');
  for (const [key, title] of [[NOTES, 'Garden plan'], [REMINDERS, 'Water the plants']])
    assert(!JSON.stringify(await stored(key)).includes(title), `${title} is deleted`);
  for (const [key, title] of [[NOTES_BIN, 'Old note'], [REMINDERS_BIN, 'Old reminder']])
    assert(JSON.stringify(await stored(key)).includes(title), `${title} stays in the Recycle Bin, as the words say`);

  // A PDF has no Tamil letters. Whoever clears the data after such a backup has to know that, so it stays to be read.
  await page.goto(`${origin}/#reminder`);
  await page.getByLabel('New primary reminder').fill('Call அம்மா');
  await page.getByLabel('New primary reminder').press('Enter');
  await page.locator('.row-title').getByText('Call அம்மா').waitFor();
  // The page finds the bin too, also after something was saved.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.locator('.menu').getByRole('button', { name: /^Recycle Bin\s*1$/ }).waitFor();
  await page.keyboard.press('Escape');
  await page.goto(`${origin}/#settings`);
  const backup = row('Backup').getByRole('status');
  await Promise.all([page.waitForEvent('download'), press('Download everything as PDF')]);
  await toast('Downloaded, but a PDF cannot show everything here');
  await backup.getByText('Downloaded, but a PDF has no signs like “அ” or “ம்”. Word and Markdown have it all.').waitFor();
  const [whole] = await Promise.all([page.waitForEvent('download'), press('Download everything as Markdown')]);
  await backup.getByText('Download all your notes and reminders in one file. Statements are exported on the Finance page.').waitFor();
  assert.match(await readFile(await whole.path(), 'utf8'), /Call அம்மா/);

  // The side bar has a button with the same words.
  await page.locator('.settings').getByRole('button', { name: 'Sign in or sign up' }).click();
  await page.getByRole('dialog', { name: 'Welcome back' }).waitFor();
  await done();
}

async function account(browser, origin) {
  const { page, server, button, press, ask, row, says, toast, isRed, hasKeyboard, done } = await openSettings(browser, origin, DESKTOP, true);
  await page.getByRole('switch', { name: 'Smart Search', checked: true }).waitFor();
  await says('Sync', /^Last synced at/);
  await button('Turn on vault').waitFor();
  assert.deepEqual(await rows(page), ACCOUNT_ROWS, 'every row of an account');

  // A sync that fails says so, and offers to try again. So does loading everything again.
  server.fails = true;
  await press('Sync now');
  await press('Retry sync');
  await button('Retry sync').waitFor();
  assert.equal(await row('Sync').locator('.is-late').count(), 1, 'the reason has the colour of something that waits');
  await ask('Reload');
  await press('Yes, reload');
  await isRed(row('Reload from the cloud').getByText(/^Cloud pull HTTP 503/));
  assert.equal(await page.locator('.said-words').getByText('Everything is loaded again').count(), 0, 'it never says that it worked');
  server.fails = false;
  await press('Retry sync');
  await says('Sync', /^Last synced at/);

  // Reloading asks for everything, not only for the news, and what another device wrote is there.
  server.rows.set(NOTES, [{ ...note('phone', 'Written on the phone'), updatedAt: Date.now() }]);
  server.pulls = [];
  await ask('Reload');
  await press('Not now');
  await hasKeyboard(button('Reload'));
  assert.deepEqual(server.pulls, [], 'nothing is loaded before the yes');
  await ask('Reload');
  await press('Yes, reload');
  await toast('Everything is loaded again');
  assert(server.pulls.includes('everything'), `it asked for ${server.pulls}`);
  assert.equal(await row('Reload from the cloud').locator('.is-wrong').count(), 0, 'the old error is gone');
  await page.goto(`${origin}/#notes`);
  await page.getByText('Written on the phone').first().waitFor();
  await page.goto(`${origin}/#settings`);

  // The mail to reset the password. What went wrong stands where the explanation was, so nothing moves.
  await settled(page);
  const height = () => row('Password').evaluate(one => one.getBoundingClientRect().height);
  const before = await height();
  server.mail = 'Please wait a minute before you ask again.';
  await press('Send reset email');
  await says('Password', server.mail);
  await isRed(row('Password').getByText(server.mail));
  assert.equal(await height(), before, 'an error moves nothing');
  server.mail = 'offline';
  await press('Send reset email');
  await says('Password', 'Could not reach the sign-in service. Check your connection and try again.');
  server.mail = 'sent';
  await press('Send reset email');
  await says('Password', 'Reset link sent to ann@example.invalid');
  assert.deepEqual(server.mails, ['ann@example.invalid', 'ann@example.invalid']);

  // A file that is no picture is refused without moving the pictures below.
  await press('Change profile picture');
  const pictures = page.locator('.picture-grid');
  await settled(page);
  const top = (await pictures.boundingBox()).y;
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('no picture') });
  await isRed(page.getByRole('alert').getByText('Choose a readable JPG, PNG or WebP up to 10 MB.'));
  assert.equal((await pictures.boundingBox()).y, top, 'the pictures stay where they are');
  await press('Close');

  // Signing out everywhere tells the server so, and leaves for Home.
  await press('Sign out everywhere');
  await page.locator('.home-count').waitFor();
  await until(() => server.signouts.length, 'the server is told');
  assert.deepEqual(server.signouts, ['global']);
  await done();
}

/** Turning the vault on is the one place where a lost sentence can cost somebody all of their notes. */
async function vault(browser, origin) {
  const { page, server, button, press, says, isRed, hasKeyboard, done } = await openSettings(browser, origin, DESKTOP, true);
  const step = number => page.locator('.vault-setup > p').first().getByText(`Step ${number} of 2.`);
  const toKey = async () => {
    await press('Turn on vault');
    for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
    await page.keyboard.press('Enter');
    await step(2).waitFor();
  };
  await press('Turn on vault');
  await step(1).waitFor();
  await hasKeyboard(page.locator('.vault-setup > p').first());
  await page.getByText('Save your recovery key. Losing both means losing access to encrypted records.').waitFor();
  await page.getByText('With the vault on, Smart Search works only on this device.').waitFor();
  const next = button('Continue to recovery key');
  const place = (await next.boundingBox()).y;
  const wrong = async words => {
    await isRed(page.getByRole('alert').getByText(words));
    assert.equal((await next.boundingBox()).y, place, 'an error moves nothing');
  };
  await page.getByLabel('New vault passphrase').fill('short');
  await page.getByLabel('Confirm vault passphrase').fill('short');
  await next.click();
  await wrong('Vault passphrase must be at least 10 characters.');
  await page.getByLabel('New vault passphrase').fill(PASSPHRASE);
  await next.click();
  await wrong('Passphrases do not match.');
  await press('Cancel');
  await hasKeyboard(button('Turn on vault'));

  // Cancel in the second step throws the key away. The next one is another key, and nothing was encrypted.
  await toKey();
  const key = page.getByLabel('Generated recovery key');
  const thrownAway = await key.innerText();
  assert.match(thrownAway, /^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
  await press('Cancel');
  await key.waitFor({ state: 'detached' });
  await toKey();
  const kept = await key.innerText();
  assert.notEqual(kept, thrownAway);
  assert.equal(server.vaults, 0);
  assert.equal(await button('Encrypt my workspace now').isDisabled(), true, 'first the key has to be saved');
  const [file] = await Promise.all([page.waitForEvent('download'), press('Download .txt')]);
  assert.equal(file.suggestedFilename(), 'productivity-hub-recovery-key.txt');
  assert((await readFile(await file.path(), 'utf8')).includes(`Recovery key: ${kept}`), 'the file has the key that is shown');
  await page.getByText('I saved my recovery key somewhere safe.').click();
  await press('Encrypt my workspace now');
  await says('Private vault · On', 'End-to-end encryption is now active for your private cloud sync.');
  await button('Lock vault').waitFor();
  assert.equal(await page.getByText(kept).count(), 0, 'the key is gone from the page');
  assert(!JSON.stringify([...server.rows]).includes('Cloud plan'), 'the server cannot read the notes any more');

  await press('Lock vault');
  await page.getByText('Unlock your private vault').waitFor();
  await done();
  await opensAgain(browser, origin, server.rows, kept);
}

/**
 * The key that was shown really opens the vault again, also on another device. "Delete my account" comes in a file of
 * its own. When it is late, nothing may move away from under a finger. A device that is new here has no file yet:
 * the settings load this one as well, and a browser that has it once may never ask for it again.
 */
async function opensAgain(browser, origin, rows, kept) {
  let arrive;
  const late = { file: /\/DeleteAccount[^/]*\.js/, arrives: new Promise(resolve => { arrive = resolve; }) };
  const { page, button, press, done } = await open(browser, origin, DESKTOP, true, undefined, { rows, late });
  await page.getByText('Unlock your private vault').waitFor();
  await until(() => late.asked, 'the last part is asked for');
  const places = () => page.locator('.gate').evaluate(gate => [...gate.querySelectorAll('h1, input, .auth-form button, .auth-ways button')]
    .map(part => Math.round(part.getBoundingClientRect().top)).join());
  const before = await places();
  assert.equal(await page.getByText('Delete my account').count(), 0, 'it is still on its way');
  arrive();
  await page.getByRole('heading', { name: 'Delete my account' }).waitFor();
  assert.equal(await places(), before, 'nothing on the unlock page moves when the last part arrives');
  const top = () => page.locator('#vaultUnlockTitle').evaluate(title => Math.round(title.getBoundingClientRect().top));
  const start = await top();
  await press('Forgot it? Use the recovery key');
  await page.getByLabel('Recovery key').waitFor();
  assert.equal(await top(), start, 'the longer form opens below the title and does not push it up');
  await page.getByLabel('Recovery key').fill(kept);
  await press('Unlock with recovery key');
  await button('Lock vault').waitFor();
  await done();
}

async function smallScreens(browser, origin) {
  for (const [width, signedIn] of [[320, false], [320, true], [375, true], [680, true], [820, false]]) {
    const { page, button, press, done } = await openSettings(browser, origin,
      { viewport: { width, height: 700 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }, signedIn);
    const isReadable = async when => assert.deepEqual(await page.evaluate(readable, '.settings'), [], `${width} points wide, ${when}`);
    if (!signedIn) {
      await isReadable('as a guest');
      await press('Clear data');
      await isReadable('while it asks about clearing');
      assert.equal(await page.getByText('Rest the mouse on one').isVisible(), false, 'no words about a mouse without one');
    } else {
      await button('Turn on vault').waitFor();
      await isReadable('with an account');
      await press('Reload');
      await press('Delete my account…');
      await press('Turn on vault');
      await page.getByRole('switch', { name: 'Snow' }).click();
      await page.getByLabel('New vault passphrase').fill('short');
      await page.getByLabel('Confirm vault passphrase').fill('short');
      await press('Continue to recovery key');
      await page.getByRole('alert').waitFor();
      await isReadable('with everything open');
      for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
      await press('Continue to recovery key');
      await page.getByLabel('Generated recovery key').waitFor();
      await isReadable('with the recovery key');
    }
    await done();
  }
}
