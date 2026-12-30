import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DESKTOP, NOTES, PASSPHRASE, note, open, readable, until } from './account.mjs';
import { settled } from './leaves.mjs';

// Signing in is the first thing a new person sees, and the window of the vault is the last thing
// somebody sees before they give up on their notes. This goes through both with right and wrong answers:
// what the window says, that nothing moves when it does, what the server is asked and where the
// keyboard is. It also makes every kind of download, and reads the small pages.

const EMAIL = 'ann@example.invalid';
const PASSWORD = 'Made-up-word-1';
const PHONE = { viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' };
/** What the server says while the address still has to be confirmed. */
const NOT_CONFIRMED = [400, { error: 'Your address is not confirmed yet.', code: 'address_not_confirmed' }];
const SENT = [{ ok: true, needsConfirmation: true }];
/** What stands behind the # after the link in the mail. Everything in it is made up. */
const linkOf = kind => `/#access_token=made.up.key&expires_at=1&expires_in=3600&refresh_token=made-up-key&token_type=bearer&type=${kind}`;
const OLD_LINK = '/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=';

export async function checkSigning(browser, origin) {
  await Promise.all([[signIn, downloads, noWayIn, phones], [signUp, chooseName, vault, oneAddress], [newPerson, noMail, mailLinks]].map(async walks => {
    for (const walk of walks) {
      await walk(browser, origin).catch(error => {
        error.message = `${walk.name}: ${error.message}`;
        throw error;
      });
    }
  }));
  console.log('Signing in and up, the way of a new person, a tick for one address, links from the mail, the first name, a page that does not load, the vault, downloads and small pages passed');
}

/** How far every field and button is below the title, also when the window was scrolled. */
const placesIn = part => part.evaluate(all => {
  const top = one => one.getBoundingClientRect().top;
  const title = top(all.querySelector('h1, h2'));
  return [...all.querySelectorAll('input, textarea, button, a')].map(one => Math.round(top(one) - title)).join();
});

/** Whether anything in this part is red like an error. Nothing that waits for the mail should be. */
const redIn = part => part.evaluate(all => {
  const sample = document.body.appendChild(document.createElement('i'));
  sample.style.color = 'var(--pal-danger)';
  const red = getComputedStyle(sample).color;
  sample.remove();
  return [...all.querySelectorAll('*')].filter(one => one.checkVisibility() && getComputedStyle(one).color === red).map(one => one.innerText);
});

/** Nothing in the window of this page is red, and with a finger everything can be read and pressed. */
async function isCalm(page, screen, when) {
  assert.deepEqual(await redIn(page.getByRole('dialog')), [], `${when}: nothing is red`);
  if (screen.hasTouch) assert.deepEqual(await page.evaluate(readable, '.dialog'), [], when);
}

/** What the window for signing in needs in every walk. */
async function openWindow(...how) {
  const opened = await open(...how);
  const { page, isRed } = opened;
  const dialog = page.getByRole('dialog');
  const field = name => dialog.getByLabel(name, { exact: true });
  // A window grows out of its button. Its parts have their places once it is there.
  const places = async () => {
    await settled(page);
    return placesIn(dialog);
  };
  return {
    ...opened, dialog, field,
    named: name => page.getByRole('dialog', { name, exact: true }).waitFor(),
    /** What a password manager is told about the fields. */
    helpers: () => dialog.locator('input:not([type=checkbox])').evaluateAll(all => all.map(one => one.autocomplete)),
    choose: name => dialog.getByRole('button', { name, exact: true }).click(),
    /** Presses the button and demands the answer in red, in its fixed place. */
    async refused(name, words) {
      await dialog.getByRole('button', { name, exact: true }).waitFor();
      const before = await places();
      await dialog.getByRole('button', { name, exact: true }).click();
      const answer = dialog.getByRole('alert').getByText(words, { exact: true });
      await answer.waitFor();
      await isRed(answer);
      assert.equal(await places(), before, `"${words}" moves nothing`);
    },
    /** Presses the button and demands calm words: nobody's mistake is red, and nothing moves. */
    async told(name, words) {
      const before = await places();
      await dialog.getByRole('button', { name, exact: true }).click();
      await dialog.locator('[role=alert], [role=status]').getByText(words, { exact: true }).waitFor();
      assert.deepEqual(await redIn(dialog), [], `"${words}" is calm`);
      assert.equal(await places(), before, `"${words}" moves nothing`);
    },
    gone: () => dialog.waitFor({ state: 'detached' })
  };
}

async function signIn(browser, origin) {
  const { page, server, button, dialog, field, named, helpers, choose, refused, told, gone, hasKeyboard, stored, done } =
    await openWindow(browser, origin, DESKTOP, false, '/#notes');
  const opener = button('Sign in or sign up');
  await page.getByText('Garden plan').first().waitFor();
  await opener.focus();
  await page.keyboard.press('Enter');
  await named('Welcome back');
  await dialog.getByText('Your notes and reminders on all your devices.').waitFor();
  assert.equal(await dialog.getByRole('link', { name: 'Privacy Policy' }).getAttribute('href'), '/privacy');
  assert.deepEqual(await helpers(), ['email', 'current-password']);

  // The keyboard goes round inside, and back to the button that opened the window.
  await hasKeyboard(field('Email'));
  await page.keyboard.press('Shift+Tab');
  await hasKeyboard(dialog.getByRole('button', { name: 'Close' }));
  await page.keyboard.press('Tab');
  await hasKeyboard(field('Email'));
  await page.keyboard.press('Escape');
  await gone();
  await hasKeyboard(opener);

  // Selecting words and letting go beside the window does not close it. A press beside it does.
  await opener.click();
  await field('Email').fill(` ${EMAIL.toUpperCase()} `);
  await field('Password').fill('not the right one');
  await dialog.getByRole('checkbox').check();
  const { x, y } = await field('Email').boundingBox();
  await page.mouse.move(x + 20, y + 10);
  await page.mouse.down();
  await page.mouse.move(4, 4);
  await page.mouse.up();
  await page.waitForTimeout(250);
  await field('Password').waitFor();
  await page.mouse.click(4, 4);
  await gone();
  await opener.click();
  const startsNew = () => until(async () => (await field('Email').inputValue()).trim().toLowerCase() === EMAIL &&
    await field('Password').inputValue() === '' && !(await dialog.getByRole('checkbox').isChecked()), 'only the address is remembered');
  await startsNew();

  // Wrong answers. The words say what to do, and nothing in the window moves.
  server.auth.signin = [401, { error: 'Invalid email or password.' }];
  await field('Password').fill('not the right one');
  await refused('Sign in', 'Invalid email or password.');
  assert.deepEqual(server.asked, [{ action: 'signin', email: EMAIL, password: 'not the right one' }]);
  server.auth.signin = 'offline';
  await refused('Sign in', 'Could not reach the sign-in service. Check your connection and try again.');
  assert.equal(await field('Password').inputValue(), 'not the right one', 'nobody has to type it again');

  // Trouble somewhere else is nobody's mistake. When the host itself refuses, its answer has no sentence.
  const REFUSED = { error: { code: 'refused', message: 'Refused' } };
  for (const [answer, words] of [
    [[429, REFUSED], 'Many tries in a short time. Please wait a few minutes.'],
    [[403, REFUSED], 'The sign-in service cannot be reached right now. Please try again in a few minutes.'],
    [[500, REFUSED], 'The sign-in service cannot be reached right now. Please try again in a few minutes.'],
    [[503, { error: 'The sign-in service cannot be reached right now. Please try again in a few minutes.' }],
      'The sign-in service cannot be reached right now. Please try again in a few minutes.']
  ]) {
    server.auth.signin = answer;
    await told('Sign in', words);
  }

  // Showing the password, and the other side of the window starts without it.
  await choose('Show password');
  assert.equal(await field('Password').getAttribute('type'), 'text');
  await choose('Hide password');
  assert.equal(await field('Password').getAttribute('type'), 'password');
  await dialog.getByRole('checkbox').check();
  await choose('Create an account');
  await named('Create your account');
  await choose('Sign in');
  await named('Welcome back');
  await startsNew();
  assert.equal(await dialog.getByRole('alert').count(), 0, 'and without the old error');

  // While it works, it says so and cannot be pressed again. Then the account is there, without a reload.
  let answer;
  server.auth.signin = new Promise(resolve => { answer = resolve; });
  await field('Password').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Signing in…', exact: true, disabled: true }).waitFor();
  answer(null);
  await gone();
  await page.getByText('Cloud plan').first().waitFor();
  assert.equal(await page.getByText('Garden plan').count(), 0, 'work of the guest stays out of the account without a yes');
  assert(!JSON.stringify([...server.rows]).includes('Garden plan'));

  // After signing out the work of the guest is still here. With the tick it comes along.
  await page.goto(`${origin}/#settings`);
  await button('Sign out here').click();
  await page.getByText('Guest session', { exact: true }).waitFor();
  assert.deepEqual([server.signouts, (await stored(NOTES)).map(one => one.title)], [['local'], ['Garden plan']]);
  delete server.auth.signin;
  await page.goto(`${origin}/#notes`);
  await opener.click();
  // The window knows nothing about the one who has signed out, not even the address.
  const inside = [await field('Email').inputValue(), await field('Password').inputValue(), await dialog.getByRole('checkbox').isChecked()];
  assert.deepEqual(inside, ['', '', false]);
  await field('Email').fill(EMAIL);
  await field('Password').fill(PASSWORD);
  await dialog.getByText('Bring the notes and reminders I made before signing in').click();
  await dialog.getByText('Leave this off to see only what is in your account.').waitFor();
  await choose('Sign in');
  await gone();
  for (const title of ['Cloud plan', 'Garden plan']) await page.getByText(title).first().waitFor();
  await until(() => JSON.stringify([...server.rows]).includes('Garden plan'), 'the work of the guest is saved in the account');
  await done();
}

async function signUp(browser, origin) {
  const { page, server, dialog, field, named, helpers, choose, refused, told, gone, hasKeyboard, done } =
    await openWindow(browser, origin, DESKTOP, false, '/#about');
  // About the creator leads here too.
  await until(async () => await page.title() === 'About the creator | Productivity Hub', 'the title of the page');
  const about = page.locator('.about');
  for (const words of ['Karthik Srivathsan Sekar', 'Creator & Maintainer', 'stop procrastinating and actually get stuff done', 'most of the code was written with AI', 'Account-based access', '100% open source'])
    await about.getByText(words).first().waitFor();
  assert.match(await about.getByRole('link', { name: 'View & Contribute on GitHub' }).getAttribute('href'), /^https:\/\/github\.com\/ks3669\//);
  await about.getByRole('button', { name: 'Create a free account' }).click();
  await named('Create your account');
  assert.deepEqual(await helpers(), ['given-name', 'username', 'email', 'new-password']);
  await dialog.getByText('Your first name or a nickname, if you like. Only you see it.', { exact: true }).waitFor();

  // The rules get shorter with every one that is met.
  const create = dialog.getByRole('button', { name: 'Create account', exact: true });
  const tick = async () => (await dialog.getByRole('checkbox').boundingBox()).y;
  await settled(page);
  const place = await tick();
  await dialog.getByText('Needs 8 characters, a capital letter, a small letter, a number, a symbol like ! or #.', { exact: true }).waitFor();
  for (const [typed, words] of [['made', 'Still needs 8 characters, a capital letter, a number, a symbol like ! or #.'],
    ['Made-up-word', 'Still needs a number.'], [PASSWORD, 'That is a strong password.']]) {
    await field('Password').fill(typed);
    await dialog.getByText(words, { exact: true }).waitFor();
    assert.equal(await tick(), place, `"${words}" moves nothing`);
    assert.equal(await create.isDisabled(), typed !== PASSWORD);
  }

  // The rule for a name stands there from the start. Each mistake is named, and its field is marked.
  await dialog.getByText('3 to 24 letters, numbers, dots, _ or -', { exact: true }).waitFor();
  const wrong = () => dialog.locator('[aria-invalid=true]').evaluateAll(all => all.map(one => one.getAttribute('autocomplete')));
  await field('Email').fill(EMAIL);
  const username = dialog.getByRole('textbox', { name: /^Username/ });
  for (const [name, words] of [['ab', 'Username must be at least 3 characters.'], ['a'.repeat(25), 'Username must be 24 characters or fewer.'],
    ['ann lee', 'Username can only use letters, numbers, underscores, hyphens, or dots.']]) {
    await username.fill(name);
    await refused('Create account', words);
    assert.deepEqual(await wrong(), ['username']);
  }
  await username.fill(' ann ');
  await field('Email').fill('ann@example');
  await refused('Create account', 'Please enter a valid email address.');
  assert.deepEqual([await wrong(), server.asked], [['email'], []], 'the server is not asked before everything is right');
  await field('Email').fill(EMAIL);
  server.auth.signup = [422, { error: 'User already registered' }];
  await refused('Create account', 'User already registered');
  assert.deepEqual(server.asked, [{ action: 'signup', email: EMAIL, password: PASSWORD, username: 'ann' }], 'nobody has to say what to call them');
  await dialog.getByRole('textbox', { name: /^What should we call you/ }).fill('  Ann   Lee ');

  // The address has to be confirmed first. One page says so, and signing in is one press with what was typed.
  server.auth.signup = SENT;
  await dialog.getByRole('checkbox').check();
  await choose('Create account');
  await named('Check your mail');
  assert.deepEqual(server.asked.at(-1), { action: 'signup', email: EMAIL, password: PASSWORD, username: 'ann', called: 'Ann Lee' });
  await dialog.getByText('Do you have an account with this address already? Then no mail comes. Sign in instead.', { exact: true }).waitFor();
  assert.deepEqual([await redIn(dialog), await dialog.locator('input').count()], [[], 0], 'good news is not red, and there is nothing to fill in');
  await hasKeyboard(dialog.getByRole('button', { name: 'Sign in', exact: true }));
  server.auth.signin = NOT_CONFIRMED;
  await told('Sign in', 'Not confirmed yet. Press the link in the mail first.');
  await hasKeyboard(dialog.getByRole('button', { name: 'Sign in', exact: true }));
  delete server.auth.signin;
  await page.keyboard.press('Enter');
  await gone();
  await about.getByRole('link', { name: 'View & Contribute on GitHub' }).waitFor();
  assert.deepEqual(server.asked.at(-1), { action: 'signin', email: EMAIL, password: PASSWORD });
  await until(() => JSON.stringify([...server.rows]).includes('Garden plan'), 'the work of the guest comes along');
  assert.equal(await about.getByRole('button', { name: 'Create a free account' }).count(), 0, 'who has an account needs no other');
  await page.getByRole('button', { name: 'Back to Home', exact: true }).click();
  await page.locator('.home-count').waitFor();
  await page.locator('.home-greeting').getByText(/^Good (morning|afternoon|evening), Ann Lee$/).waitFor();
  await done();
}

/** Fills in the form for a new account and sends it off. */
async function createAccount({ press, dialog, field, choose }, name, address) {
  await press('Create a free account');
  await dialog.getByRole('textbox', { name: /^Username/ }).fill(name);
  await field('Email').fill(address);
  await field('Password').fill(PASSWORD);
  await dialog.getByRole('checkbox').check();
  await choose('Create account');
}
const sentTo = (address, time = '\\d+:\\d\\d') =>
  new RegExp(`^We sent a link to ${address} at ${time}\\s[AP]M\\. Press it, then sign in here\\. It can take a few minutes\\. Look into spam too\\.$`);

/**
 * The whole way of a new person: a mistake in the address, a username that their own first try has taken,
 * signing in too early, coming back from the mail to a page that was loaded anew, and signing in with the
 * work from before.
 */
async function newPerson(browser, origin) {
  for (const screen of [PHONE, DESKTOP]) {
    const opened = await openWindow(browser, origin, screen, false, '/#about');
    const { page, server, press, dialog, field, named, choose, told, gone, hasKeyboard, done } = opened;
    const address = 'maya@example.invalid', wrongAddress = 'maya@exmple.invalid';
    const username = dialog.getByRole('textbox', { name: /^Username/ });

    server.auth.signup = SENT;
    await createAccount(opened, 'maya', wrongAddress);
    await named('Check your mail');
    await dialog.getByText(sentTo(wrongAddress)).waitFor();
    await isCalm(page, screen, 'waiting for the mail');
    await hasKeyboard(dialog.getByRole('button', { name: 'Sign in', exact: true }));

    // The mistake is seen. Everything is still there except the password, and the tick belongs to the address.
    await choose('Use another address');
    await named('Create your account');
    await hasKeyboard(field('Email'));
    assert.deepEqual([await username.inputValue(), await field('Email').inputValue(), await field('Password').inputValue(), await dialog.getByRole('checkbox').isChecked()],
      ['maya', wrongAddress, '', true]);
    await field('Email').fill(address);
    assert(!(await dialog.getByRole('checkbox').isChecked()), 'the tick is off for another address');
    await dialog.getByRole('checkbox').check();
    await field('Password').fill(PASSWORD);
    server.auth.signup = [409, { error: 'This username is taken. Please choose another one.', code: 'username_taken' }];
    await choose('Create account');
    await dialog.getByText(/^This username is taken, maybe by your first try\. Please choose another one\. How about maya\d\d\?$/).waitFor();
    await hasKeyboard(username);
    await isCalm(page, screen, 'the username is taken');
    await dialog.getByRole('button', { name: /^maya\d\d$/ }).click();
    const name = await username.inputValue();
    assert.match(name, /^maya\d\d$/);
    await hasKeyboard(dialog.getByRole('button', { name: 'Create account', exact: true }));
    server.auth.signup = SENT;
    await choose('Create account');
    await named('Check your mail');
    assert.deepEqual(server.asked.at(-1), { action: 'signup', email: address, password: PASSWORD, username: name });
    server.auth.signin = NOT_CONFIRMED;
    await told('Sign in', 'Not confirmed yet. Press the link in the mail first.');

    // On the way back from the mail the page is loaded anew. It is still there, without the password.
    await page.reload();
    await named('Check your mail');
    await dialog.getByText(sentTo(address)).waitFor();
    assert(await dialog.getByRole('button', { name: 'Send it again', exact: true }).isDisabled(), 'the minute goes on');
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    assert(kept.includes(address) && !kept.includes(PASSWORD), 'the address stays in the tab, the password does not');
    await choose('Close');
    await gone();
    await page.reload();
    await page.locator('.about').waitFor();
    assert.equal(await dialog.count(), 0, 'who closed it is not asked again');
    await press('Create a free account');
    await named('Check your mail');

    // The link was pressed meanwhile. One thing is left to type, and the work from before comes along.
    delete server.auth.signin;
    await choose('Sign in');
    await hasKeyboard(field('Password'));
    assert.deepEqual([await field('Email').inputValue(), await dialog.getByRole('checkbox').isChecked()], [address, true]);
    await field('Password').fill(PASSWORD);
    await page.keyboard.press('Enter');
    await gone();
    assert.deepEqual(server.asked.at(-1), { action: 'signin', email: address, password: PASSWORD });
    await until(() => JSON.stringify([...server.rows]).includes('Garden plan'), 'the work of the guest comes along');
    assert(!(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).includes(address), 'the address is forgotten');
    await done();
  }
}

/** The server is silent, the mail does not come, and the work takes long. The page has its own clock, so nobody waits here. */
async function noMail(browser, origin) {
  for (const screen of [PHONE, DESKTOP]) {
    const opened = await openWindow(browser, origin, screen, false, '/#about', { now: new Date('2026-12-23T14:31:00') });
    const { page, server, dialog, named, choose, told, done } = opened;
    const sendAgain = dialog.getByRole('button', { name: 'Send it again', exact: true });
    const busy = name => dialog.getByRole('button', { name, exact: true, disabled: true }).waitFor();

    // The window gives up, says so, and works again.
    server.auth.signup = new Promise(() => {});
    await createAccount(opened, 'maya', EMAIL);
    await busy('Creating your account…');
    await page.clock.runFor(21_000);
    await dialog.getByText('No clear answer came back, but your account may exist. Look into your mail before you try again.', { exact: true }).waitFor();
    await isCalm(page, screen, 'no answer');
    server.auth.signup = SENT;
    await choose('Create account');
    await named('Check your mail');
    await dialog.getByText(sentTo(EMAIL, '2:31')).waitFor();

    // Nothing comes. After a minute by our own clock the mail can be sent again.
    await dialog.getByText('You can send it again after a minute.', { exact: true }).waitFor();
    const asked = server.asked.length;
    await sendAgain.click({ force: true });
    assert.deepEqual([await sendAgain.isDisabled(), server.asked.length], [true, asked], 'not before the minute is over');
    await page.clock.runFor(61_000);
    await until(async () => !(await sendAgain.isDisabled()), 'after a minute it can be sent again');
    await told('Send it again', 'Sent again.');
    await dialog.getByText(sentTo(EMAIL, '2:32')).waitFor();
    assert.deepEqual([server.asked.slice(asked), await sendAgain.isDisabled()], [[{ action: 'resend', email: EMAIL }], true]);
    server.auth.signin = new Promise(() => {});
    await choose('Sign in');
    await busy('Signing in…');
    for (const name of ['Signing in…', 'Send it again', 'Use another address']) {
      const one = dialog.getByRole('button', { name, exact: true });
      await until(() => one.evaluate(button => getComputedStyle(button).opacity === '0.45'), `"${name}" looks as if it waits`);
    }
    await page.clock.runFor(21_000);
    await dialog.getByText('The sign-in service does not answer. Please try again in a moment.', { exact: true }).waitFor();
    assert.deepEqual([await redIn(dialog), await dialog.getByRole('button', { name: 'Sign in', exact: true }).isEnabled()], [[], true]);

    // Now it does, but the work itself takes long. That has no end, because it may be a lot, so the window says it.
    delete server.auth.signin;
    let arrive;
    server.slow = new Promise(resolve => { arrive = resolve; });
    const isLoading = page.waitForRequest(/playground_kv/);
    await choose('Sign in');
    await isLoading;
    await page.clock.runFor(26_000);
    await dialog.getByText('You are signed in, and your work is still loading. With a slow connection this can take a few minutes.', { exact: true }).waitFor();
    await isCalm(page, screen, 'a slow connection');
    arrive();
    await until(() => JSON.stringify([...server.rows]).includes('Garden plan'), 'the work of the guest comes along');
    await page.getByRole('button', { name: 'Create a free account', includeHidden: true }).waitFor({ state: 'detached' });
    await done();
  }
}

/**
 * The tick belongs to one address. Maya makes an account with it and waits for the mail. Then somebody signs
 * in from the same tab. For Leo nothing comes along, whichever way he takes, and for Maya everything does.
 */
async function oneAddress(browser, origin) {
  const maya = 'maya@example.invalid', leo = 'leo@example.invalid';
  for (const screen of [PHONE, DESKTOP]) for (const [next, way] of [[leo, 'Sign in instead'], [leo, 'Continue with Google'], [maya, 'Continue with Google']]) {
    const opened = await openWindow(browser, origin, screen, false, '/#about', { google: next });
    const { page, server, button, press, dialog, field, named, choose, gone, stored, done } = opened;
    server.auth.signup = SENT;
    await createAccount(opened, 'maya', maya);
    await named('Check your mail');
    await choose('Close');
    await gone();

    await press('Create a free account');
    await named('Check your mail');
    await choose(way);
    if (way === 'Sign in instead') {
      const tick = dialog.getByRole('checkbox');
      assert.deepEqual([await field('Email').inputValue(), await tick.isChecked()], [maya, true]);
      await field('Email').fill(next);
      assert(!(await tick.isChecked()), 'the tick is off for another address');
      await isCalm(page, screen, 'another address');
      await field('Password').fill(PASSWORD);
      await page.keyboard.press('Enter');
    }
    await until(() => server.pulls.length, 'the account opens');
    await gone();
    await page.goto(`${origin}/#notes`);
    await page.getByText('Cloud plan').first().waitFor();
    const isSaved = () => ['Garden plan', 'Water the plants'].map(title => JSON.stringify([...server.rows]).includes(title));
    if (next === maya) {
      await page.getByText('Garden plan').first().waitFor();
      await until(() => isSaved().every(Boolean), 'the work of the guest comes along');
    } else {
      assert.equal(await page.getByText('Garden plan').count(), 0, `nothing comes along to another address: ${way}`);
      await page.goto(`${origin}/#settings`);
      await button('Sign out here').click();
      await page.getByText('Guest session', { exact: true }).waitFor();
      assert.deepEqual([isSaved(), (await stored(NOTES)).map(one => one.title)], [[false, false], ['Garden plan']], 'it stays on this device');
    }
    assert(!(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).includes(maya), 'the address is forgotten');
    await done();
  }
}

/** The link in the mail opens the app, often in another tab. What it brings along is used by nobody. */
async function mailLinks(browser, origin) {
  /** Everything of the link that is left somewhere in the page. */
  const leftIn = page => page.evaluate(() => [location.href, document.documentElement.outerHTML, JSON.stringify([{ ...localStorage }, { ...sessionStorage }])]
    .filter(words => /made.up.key|access_token|error_code/.test(words)));
  for (const screen of [PHONE, DESKTOP]) {
    const opened = await openWindow(browser, origin, screen, false, '/#about');
    const { page, server, named, gone, hasKeyboard, done } = opened;
    const sent = [];
    const ended = [];
    page.context().on('request', request => {
      const what = request.url() + (request.postData() ?? '');
      const { authorization = '', ...headers } = request.headers();
      if (/made.up.key/.test(authorization)) ended.push([authorization, request.method(), what]);
      sent.push(what + JSON.stringify(headers));
    });
    // The first tab waits for the mail.
    server.auth.signup = SENT;
    await createAccount(opened, 'ann', EMAIL);
    await named('Check your mail');

    // A link that is too old, or that a mail program has opened before. First signing in, then a new one.
    const tab = await page.context().newPage();
    const second = tab.getByRole('dialog');
    const inTab = name => second.getByRole('button', { name, exact: true });
    const clean = async when => {
      assert.deepEqual([tab.url(), await leftIn(tab)], [`${origin}/`, []]);
      await isCalm(tab, screen, when);
    };
    await tab.goto(origin + OLD_LINK);
    await second.getByText('This link is too old or was used already. Your address may be confirmed, so try to sign in first.', { exact: true }).waitFor();
    await clean('an old link');
    await hasKeyboard(second.getByLabel('Email', { exact: true }));
    await inTab('Send me a new link').click();
    await second.getByText('Type your address first. Then we can send you a new link.', { exact: true }).waitFor();
    await second.getByLabel('Email', { exact: true }).fill(EMAIL);
    await inTab('Send me a new link').click();
    await second.getByText(`We sent a link to ${EMAIL}`).waitFor();
    assert.deepEqual(server.asked.at(-1), { action: 'resend', email: EMAIL });

    // The new one works. Nobody is signed in by it, and the page says what to do.
    await tab.goto('about:blank');
    await tab.goto(origin + linkOf('signup'));
    const good = second.getByRole('alert').getByText('Your address is confirmed. Sign in now.', { exact: true });
    await good.waitFor();
    assert(await good.evaluate(one => {
      const sample = document.body.appendChild(document.createElement('i'));
      sample.style.color = 'var(--pal-ok)';
      const green = getComputedStyle(sample).color;
      sample.remove();
      return getComputedStyle(one).color === green;
    }), 'good news is green');
    await clean('a confirmed address');
    assert.deepEqual(server.asked.slice(-2).map(({ action }) => action), ['resend', 'end-link'], 'the link itself signs nobody in');
    await second.getByLabel('Email', { exact: true }).fill(EMAIL);
    await second.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await tab.keyboard.press('Enter');
    await second.waitFor({ state: 'detached' });

    // The first tab notices, and its window makes room for the work.
    await gone();
    await page.goto(`${origin}/#notes`);
    await page.getByText('Cloud plan').first().waitFor();

    // Somebody who is signed in stays at their work. Only a line tells about another address.
    await tab.goto('about:blank');
    await tab.goto(origin + linkOf('signup'));
    const line = tab.getByRole('alert').getByText('The new address is confirmed. To use that account, sign out here first.', { exact: true });
    await line.waitFor();
    assert.deepEqual([tab.url(), await leftIn(tab), await second.count()], [`${origin}/`, [], 0]);
    await tab.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await line.waitFor({ state: 'detached' });
    // Other links say nothing, and it does no harm when our server does not answer.
    server.auth['end-link'] = 'offline';
    for (const other of [OLD_LINK, linkOf('recovery'), linkOf('email_change')]) {
      await tab.goto('about:blank');
      await tab.goto(origin + other);
      await tab.locator('.home-count').waitFor();
      assert.deepEqual([tab.url(), await leftIn(tab), await second.count(), await tab.locator('.ws-notice').count()], [`${origin}/`, [], 0, 0], other);
    }
    // Each of the four good links has opened a session as well. Our own server ends it, and nobody else sees a key.
    assert.deepEqual(ended, Array(4).fill(['Bearer made.up.key', 'POST', `${origin}/api/auth{"action":"end-link"}`]));
    assert.deepEqual([sent.filter(words => /made.up.key/.test(words)), server.signouts], [[], []], 'nothing else of the link is sent anywhere');
    await done();
  }

  // It goes before anything else runs, so with a slow line there is nothing at all until then. And should the
  // script not arrive, the app does it. Our own pages keep their names.
  const { page, done } = await open(browser, origin, DESKTOP, false);
  let go;
  const held = new Promise(resolve => { go = resolve; });
  await page.route('**/link-init.js', async route => { await held; await route.continue(); });
  await page.goto('about:blank');
  await page.goto(origin + linkOf('signup'), { waitUntil: 'commit' });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.body), null, 'nothing runs before the address is clean');
  go();
  await page.getByText('Your address is confirmed. Sign in now.').waitFor();
  assert.deepEqual(await leftIn(page), []);
  await page.unroute('**/link-init.js');
  await page.route('**/link-init.js', route => route.abort());
  await page.goto('about:blank');
  await page.goto(origin + linkOf('signup'));
  await page.locator('.ws-shell').waitFor();
  assert.deepEqual([page.url(), await leftIn(page)], [`${origin}/`, []]);
  await page.unroute('**/link-init.js');
  await page.goto(`${origin}/#settings`);
  await page.locator('.settings').waitFor();
  await page.reload();
  await page.locator('.settings').waitFor();
  assert.equal(page.url(), `${origin}/#settings`);
  await done();
}

/** Somebody who came with Google has no name yet. There is no way around this window except signing out. */
async function chooseName(browser, origin) {
  const { page, server, dialog, named, choose, refused, gone, hasKeyboard, done } =
    await openWindow(browser, origin, DESKTOP, true, '/#home', { username: '' });
  await named('Choose your username');
  await dialog.getByText('People you share notes with see your username.').waitFor();
  const name = dialog.getByRole('textbox', { name: /^Username/ });
  await hasKeyboard(name);
  await page.keyboard.press('Escape');
  await page.mouse.click(4, 4);
  await page.waitForTimeout(250);
  assert.deepEqual(await dialog.getByRole('button').allInnerTexts(), ['Save username', 'Sign out'], 'there is nothing to close it with');
  await name.fill('a');
  await refused('Save username', 'Username must be at least 3 characters.');
  server.auth['set-username'] = [409, { error: 'That username is already taken. Please choose another.' }];
  await name.fill('ann');
  await refused('Save username', 'That username is already taken. Please choose another.');
  delete server.auth['set-username'];
  await dialog.getByRole('textbox', { name: /^What should we call you/ }).fill('Ann');
  await name.fill('ann.lee');
  await page.keyboard.press('Enter');
  await gone();
  assert.deepEqual(server.asked.at(-1), { action: 'set-username', username: 'ann.lee', called: 'Ann' });
  const greets = name => page.locator('.home-greeting').getByText(new RegExp(`^Good (morning|afternoon|evening), ${name}$`)).waitFor();
  await greets('Ann');
  await page.goto(`${origin}/#settings`);
  await page.getByText('@ann.lee', { exact: true }).waitFor();

  // In Settings it can be changed, and taken out again. That is saved with the account.
  const called = page.getByRole('textbox', { name: 'What we call you', exact: true });
  assert.equal(await called.inputValue(), 'Ann');
  await called.fill(' Annie ');
  await called.press('Enter');
  assert.equal(await called.inputValue(), 'Annie');
  await until(() => JSON.stringify([...server.rows]).includes('"callMe":"Annie"'), 'the new name is saved in the account');
  await page.goto(`${origin}/#home`);
  await greets('Annie');
  await page.reload();
  await greets('Annie');
  await page.goto(`${origin}/#settings`);
  await called.fill('');
  await page.goto(`${origin}/#home`);
  await greets('ann.lee');
  await page.goto(`${origin}/#settings`);
  await page.getByText('@ann.lee', { exact: true }).waitFor();

  server.username = '';
  await page.reload();
  await named('Choose your username');
  await choose('Sign out');
  await gone();
  await page.getByText('Guest session', { exact: true }).waitFor();
  assert.deepEqual(server.signouts, ['local']);
  await done();
}

/** Google said no, or the account does not load. */
async function noWayIn(browser, origin) {
  const back = await openWindow(browser, origin, DESKTOP, false, '/auth/callback?error=access_denied&oauth_state=x');
  await back.named('Welcome back');
  await back.isRed(back.dialog.getByRole('alert').getByText('Sign-in was canceled.'));
  assert(!back.page.url().includes('access_denied'), 'the address is clean again');
  await back.choose('Close');
  await back.gone();
  await back.button('Sign in or sign up').click();
  await back.named('Welcome back');
  assert.equal(await back.dialog.getByRole('alert').count(), 0, 'the old reason is gone');
  await back.done();

  // An account that has not arrived is never shown as empty: first there are only these words.
  const { page, server, press, done } = await open(browser, origin, DESKTOP, true, '/#notes');
  await page.getByText('Cloud plan').first().waitFor();
  const onlyWords = async () => {
    await page.getByRole('status').getByText('Loading your workspace…').waitFor();
    assert.equal((await page.locator('body').innerText()).trim(), 'Loading your workspace…');
  };
  let go;
  const wait = () => { server.slow = new Promise(resolve => { go = resolve; }); };
  wait();
  server.fails = true;
  await page.reload();
  await onlyWords();
  go();
  const failed = page.getByRole('alert');
  await failed.getByRole('heading', { name: 'Your workspace could not be loaded' }).waitFor();
  await failed.getByText('It is safe online, and changes saved on this device are still here. Check your connection and retry.').waitFor();
  wait();
  await press('Retry sync');
  await onlyWords();
  go();
  await failed.waitFor();
  server.fails = false;
  await press('Retry sync');
  await page.getByText('Cloud plan').first().waitFor();
  server.fails = true;
  await page.reload();
  await press('Sign out here');
  await page.locator('.ws-shell').waitFor();
  assert.deepEqual(server.signouts, ['local']);
  await done();
}

/** Turns the vault on in Settings, locks it, and gives back the recovery key. */
async function lockVault({ page, press }) {
  await press('Turn on vault');
  for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
  await press('Continue to recovery key');
  const key = await page.getByLabel('Generated recovery key').innerText();
  await page.getByText('I saved my recovery key somewhere safe.').click();
  await press('Encrypt my workspace now');
  await press('Lock vault');
  await page.getByRole('heading', { name: 'Unlock your private vault' }).waitFor();
  return key;
}

async function vault(browser, origin) {
  const opened = await open(browser, origin, DESKTOP, true);
  const { page, server, press, button, isRed, hasKeyboard, done } = opened;
  const key = await lockVault(opened);
  const gate = page.locator('.vault-unlock-card');
  const places = () => placesIn(gate);
  const refused = async (name, words) => {
    const before = await places();
    await press(name);
    const answer = gate.getByRole('alert').getByText(words);
    await answer.waitFor();
    await isRed(answer);
    assert.equal(await places(), before, `"${words}" moves nothing`);
  };
  await gate.getByText('Your work is encrypted. Syncing waits until you unlock it on this device, so nothing is overwritten.').waitFor();
  const phrase = gate.getByLabel('Vault passphrase', { exact: true });
  await hasKeyboard(phrase);
  await phrase.fill('not the passphrase');
  await refused('Unlock vault', 'Incorrect vault passphrase. Please try again.');

  // The other way starts empty, and nothing of the first way is left on the screen.
  await press('Forgot it? Use the recovery key');
  await hasKeyboard(gate.getByLabel('Recovery key'));
  await gate.getByRole('alert').waitFor({ state: 'detached' });
  await gate.getByLabel('Recovery key').fill(key.replace(/\w{4}$/, '0000'));
  await refused('Unlock with recovery key', /recovery key/i);
  await gate.getByLabel('Recovery key').fill(` ${key.toLowerCase()} `);
  await gate.getByLabel('New vault passphrase (optional)').fill('short');
  await refused('Unlock with recovery key', 'New passphrase must be at least 10 characters.');
  const isEmpty = () => until(async () => (await gate.locator('input, textarea').evaluateAll(all => all.map(one => one.value))).join('') === '',
    'neither the passphrase nor the key stays on the screen');
  await press('Use the passphrase instead');
  await isEmpty();
  await press('Forgot it? Use the recovery key');
  await isEmpty();

  // A new passphrase opens the vault from now on, and the old one no longer does.
  await gate.getByLabel('Recovery key').fill(key);
  await gate.getByLabel('New vault passphrase (optional)').fill('Another fixture only 456');
  server.offline = true;
  await refused('Unlock with recovery key', 'Could not reach your account. Check your connection and try again.');
  server.offline = false;
  await press('Unlock with recovery key');
  await button('Lock vault').click();
  await phrase.fill(PASSPHRASE);
  await refused('Unlock vault', 'Incorrect vault passphrase. Please try again.');
  await phrase.fill('Another fixture only 456');
  await page.keyboard.press('Enter');
  await button('Lock vault').waitFor();
  await page.goto(`${origin}/#notes`);
  await page.getByText('Cloud plan').first().waitFor();

  // From the locked vault one can also leave.
  await page.goto(`${origin}/#settings`);
  await press('Lock vault');
  await gate.getByRole('button', { name: 'Delete my account…' }).waitFor();
  await press('Sign out here');
  await page.getByText('Guest session', { exact: true }).waitFor();
  assert.deepEqual(server.signouts, ['local']);
  await done();
}

async function downloads(browser, origin) {
  const { page, server, done } = await open(browser, origin, DESKTOP, true, '/#notes');
  await page.getByText('Cloud plan').first().waitFor();
  server.rows.set(NOTES, [note('cloud', 'Cloud plan'), note('lake', 'Weekend: the lake!')]);
  await page.reload();
  await page.getByText('Weekend: the lake!').first().waitFor();
  const today = new Date().toISOString().slice(0, 10);
  const menu = page.getByRole('button', { name: 'More', exact: true });
  const save = async (label, kind, name, start) => {
    await menu.click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('group', { name: label, exact: true }).getByRole('button', { name: kind, exact: true }).click()]);
    assert.equal(file.suggestedFilename(), name);
    const words = await readFile(await file.path(), 'latin1');
    assert(words.startsWith(start), `${name} starts with ${words.slice(0, 20)}`);
    await page.getByRole('group', { name: label, exact: true }).waitFor({ state: 'detached' });
    return words;
  };
  const everything = await save('Download all notes', 'Markdown', `notes-${today}.md`, '#');
  assert(everything.includes('Words of Cloud plan') && everything.includes('Words of Weekend'));
  await page.getByText('Weekend: the lake!').first().click();
  await page.getByRole('heading', { name: 'Weekend: the lake!' }).first().waitFor();
  const base = `note-weekend-the-lake-${today}`;
  const one = await save('Download this note', 'Markdown', `${base}.md`, '#');
  assert(one.includes('Words of Weekend') && !one.includes('Cloud plan'), 'only this note is in the file');
  for (const [kind, ending, start] of [['PDF', 'pdf', '%PDF'], ['Word', 'docx', 'PK'], ['CSV', 'csv', '']])
    await save('Download this note', kind, `${base}.${ending}`, start);
  await page.goto(`${origin}/#reminder`);
  await page.getByLabel(/reminder/i).first().waitFor();
  await save('Download all reminders', 'CSV', `reminders-${today}.csv`, '');
  await done();
}

async function phones(browser, origin) {
  for (const width of [320, 390]) {
    const screen = { viewport: { width, height: 640 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' };
    const fits = async (page, inside, when) => {
      await page.locator(inside).waitFor();
      await settled(page);
      assert.deepEqual(await page.evaluate(readable, inside), [], `${width} points wide, ${when}`);
    };
    const guest = await openWindow(browser, origin, screen, false, '/#notes');
    await guest.press('More');
    await fits(guest.page, '.menu', 'downloading');
    await guest.page.goto(`${origin}/#about`);
    await fits(guest.page, '.about', 'about the creator');
    await guest.press('Create a free account');
    await guest.named('Create your account');
    await fits(guest.page, '.dialog', 'signing up');
    await guest.dialog.getByRole('textbox', { name: /^Username/ }).fill('ann lee');
    await guest.field('Email').fill(EMAIL);
    await guest.field('Password').fill(PASSWORD);
    await guest.refused('Create account', 'Username can only use letters, numbers, underscores, hyphens, or dots.');
    const seen = await guest.dialog.getByRole('alert').boundingBox();
    assert(seen.y >= 0 && seen.y + seen.height <= 640, 'the answer can be seen');
    await fits(guest.page, '.dialog', 'signing up with an error');
    guest.server.auth.signup = SENT;
    await guest.dialog.getByRole('textbox', { name: /^Username/ }).fill('ann');
    await guest.choose('Create account');
    await guest.named('Check your mail');
    await fits(guest.page, '.dialog', 'checking the mail');
    await guest.choose('Sign in instead');
    await guest.named('Welcome back');
    await fits(guest.page, '.dialog', 'signing in');
    await guest.done();

    const account = await open(browser, origin, screen, true);
    await account.press('Change profile picture');
    await account.page.getByText('Or pick one of 50 landscapes', { exact: true }).waitFor();
    assert(await account.page.locator('.picture-grid').evaluate(all => {
      const { bottom } = all.getBoundingClientRect();
      return [...all.children].some(one => one.getBoundingClientRect().top < bottom - 6 && one.getBoundingClientRect().bottom > bottom + 6);
    }), 'one sees that there are more pictures below');
    await fits(account.page, '.picture-dialog', 'choosing a picture');
    await account.press('Close');
    await lockVault(account);
    await fits(account.page, '.gate', 'the locked vault');
    await account.press('Forgot it? Use the recovery key');
    await account.page.getByLabel('Recovery key').waitFor();
    await account.press('Delete my account…');
    await account.page.getByText('a backup is not possible here').waitFor();
    await fits(account.page, '.gate', 'the recovery key and deleting');
    await account.done();
  }
}
