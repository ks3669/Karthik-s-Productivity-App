import assert from 'node:assert/strict';
import { openToday } from './leaves.mjs';
import { sharedWorld, signIn } from './sharedWorld.mjs';

const SOUP = ['Fry onions slowly', 'Add red lentils', '', 'Taste before serving'];
const soup = { id: 'soup', title: 'Lentil soup', html: SOUP.map(line => `<p>${line}</p>`).join(''), createdAt: 1, updatedAt: 2 };
export const phone = width => ({ viewport: { width, height: 720 }, isMobile: true, hasTouch: true });

/**
 * Waits until something has not moved for half a second. What opens in the window brings itself into sight about a third
 * of a second later, and then everything in it moves away from a finger that is just coming down.
 */
const rests = part => new Promise(done => {
  let [place, since] = ['', Date.now()];
  const look = () => {
    const { x, y } = part.getBoundingClientRect();
    if (`${x} ${y}` !== place) [place, since] = [`${x} ${y}`, Date.now()];
    if (!part.isConnected || Date.now() - since > 500) done();
    else requestAnimationFrame(look);
  };
  look();
});

/** One person at a computer or a phone, with the window about shared notes. */
export async function sit(browser, origin, world, who, { start = 'notes', notes = [], ...screen } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US', ...screen });
  context.setDefaultTimeout(12000);
  await signIn(context, origin, world, who, { karthik_playground_notes_v1: notes });
  const page = await context.newPage();
  const faults = [];
  let expected;
  page.on('pageerror', error => faults.push(error.message));
  page.on('dialog', question => {
    const isYes = question.message() === expected?.words && expected.isYes;
    if (question.message() !== expected?.words) faults.push('Asked in a window of the browser: ' + question.message());
    expected = undefined;
    return isYes ? question.accept() : question.dismiss();
  });
  await page.goto(origin + '/#' + start);
  await page.locator('.ws-shell').waitFor();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  const bell = page.locator('.cn-sidebar, .cn-bell').filter({ visible: true });
  const button = name => panel.getByRole('button', { name, exact: true });
  /** The line that says this, of a note or of a person on it. */
  const line = text => panel.locator('.row-line').filter({ hasText: text });
  const question = words => panel.getByRole('group', { name: words, exact: true });
  return {
    page, panel, bell, button, line, question,
    /** The next question may come in a window of the browser, with these words. Did it come? */
    willBeAsked(words, isYes) {
      expected = { words, isYes };
      return () => expected === undefined;
    },
    async open() {
      await bell.click();
      await panel.getByRole('heading', { name: /Shared notes/ }).waitFor();
    },
    /** A sign shows when the mouse is on its line. On a phone its word waits behind the dots. */
    async press(text, name, word) {
      if (!screen.hasTouch) {
        await line(text).hover();
        return button(name).click();
      }
      const words = line(text).locator('.words');
      // Those of the press before may still be folding away.
      await words.waitFor({ state: 'detached' });
      for (const part of [line(text).getByRole('button', { name: /^More for/ }), words.getByRole('button', { name: word, exact: true })]) {
        await part.evaluate(rests);
        await part.tap();
      }
    },
    /** Answers a question like somebody who has read it. While it still opens, its buttons move away from the hand. */
    async answer(words, name) {
      const asked = question(words);
      await asked.evaluate(box => Promise.all(box.closest('.unfold').getAnimations().map(moving => moving.finished)));
      await asked.getByRole('button', { name, exact: true }).click();
    },
    /** Nothing in the window is wider than the window. */
    async fits(what) {
      const [wide, room] = await panel.evaluate(box => [box.scrollWidth, box.clientWidth]);
      assert(wide <= room, `${who}: ${what} is ${wide - room}px too wide at ${page.viewportSize().width}px`);
    },
    async leave() {
      assert.deepEqual(faults, []);
      await context.close();
    }
  };
}

/** What one person asked the server for, without the many times a list is only looked at. */
export const sent = (world, who) => world.asked.filter(call => call.who === who && !/^(inbox|count|library|open|search)$/.test(call.action))
  .map(({ action, args }) => ({ action, args }));

/** Mia invites Sam, who answers. Each of them sees only what is meant for them, and every change waits for its yes. */
async function inviting(browser, origin) {
  const world = sharedWorld();
  const mia = await sit(browser, origin, world, 'mia', { notes: [soup] });
  await mia.page.locator('.note-library-card').filter({ hasText: 'Lentil soup' }).click();
  await mia.page.getByRole('button', { name: 'Invite' }).click();
  const field = mia.panel.getByLabel('Who would you like to invite?');
  await field.waitFor();
  assert(await field.evaluate(box => box === document.activeElement), 'The keyboard stands in the field at once');
  await mia.page.keyboard.type('@Sam');
  await mia.panel.locator('.cn-person').filter({ hasText: '@samira' }).getByText('Email hidden').waitFor();
  // Enter chooses a person. Pressed once too often it still sends nothing.
  await mia.page.keyboard.press('Tab');
  await mia.page.keyboard.press('Enter');
  await mia.button('Confirm invite').waitFor();
  await mia.page.keyboard.press('Enter');
  assert.equal(await mia.panel.getByRole('button', { name: 'Viewer Read only' }).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(sent(world, 'mia'), []);
  await mia.panel.getByRole('button', { name: /^Editor/ }).click();
  await mia.panel.getByText('Preview shared text').click();
  await mia.panel.locator('pre').waitFor();
  assert.deepEqual((await mia.panel.locator('pre').textContent()).split('\n'), SOUP);
  await mia.button('Confirm invite').dblclick();
  await mia.panel.getByText('Invitation sent.').waitFor();
  assert.deepEqual(sent(world, 'mia'), [{ action: 'invite', args: { title: 'Lentil soup', lines: SOUP, source: 'soup',
    recipient: 'sam', email: 'sam@example.invalid', access: 'write' } }]);
  await mia.line('@sam · Awaiting reply · Editor').waitFor();

  // Sam hears of it on Home, and reads the title, but not the note.
  const [share] = world.shares.keys();
  const sam = await sit(browser, origin, world, 'sam', { start: 'home' });
  await (await openToday(sam.page)).getByRole('button', { name: /New about your shared notes/ }).click();
  await sam.panel.getByText('Note invites 1').waitFor();
  await sam.panel.getByText('@mia · Invited you · Editor').waitFor();
  await sam.panel.getByText('Everyone on this note can see your username and picture if you accept.').waitFor();
  assert.equal(await sam.panel.getByRole('button', { name: /Open note/ }).count(), 0);
  assert(!(await sam.page.content()).includes(SOUP[0]), 'The text stays with Mia until Sam accepts');
  // "Undo" comes where "Decline" was. A double click does not take the answer back, and it asks only once.
  await sam.button('Decline').dblclick();
  await sam.panel.getByText(/^Declining in/).waitFor();
  await sam.button('Close notifications').dblclick();
  const closing = sam.question('Cancel your pending response and close?');
  await closing.getByRole('button', { name: 'Stay here' }).waitFor();
  await sam.page.waitForTimeout(5400);
  assert.deepEqual(sent(world, 'sam'), [], 'Nothing is sent while the question stands');
  await sam.page.keyboard.press('Escape');
  await closing.waitFor({ state: 'detached' });
  await sam.button('Undo').click();
  await sam.button('Accept').click();
  await sam.panel.getByText('Accepting in 5s').waitFor();
  assert.deepEqual(sent(world, 'sam'), []);
  await sam.button('Open note: Lentil soup').waitFor();
  assert.deepEqual(sent(world, 'sam'), [{ action: 'accept', args: { id: share, names: true } }]);
  // A guest can read and leave. The rights of others are no matter of a guest.
  await sam.line('@mia · Accepted · Editor').hover();
  assert.deepEqual(await sam.panel.locator('.cn-people button').evaluateAll(all => all.filter(one => one.checkVisibility())
    .map(one => one.ariaLabel)), ['Leave note: Lentil soup']);
  await sam.button('Open note: Lentil soup').click();
  await sam.page.getByText(SOUP[0]).waitFor();

  // Mia sees the answer. Taking a right back needs no question, giving one does.
  await mia.button('Refresh notifications').click();
  await mia.line('@sam · Accepted · Editor').getByText('New').waitFor();
  await mia.press('@sam', 'Mark reply from @sam as read');
  await mia.line('@sam').getByText('New').waitFor({ state: 'detached' });
  await mia.press('@sam', 'Make @sam a viewer');
  await mia.line('@sam · Accepted · Viewer').waitFor();
  assert.equal(world.shares.get(share).access, 'read');
  const steps = [
    ['Allow @sam to edit', 'Allow @sam to edit and delete shared lines?', 'Keep view only', 'Allow editing',
      { action: 'permission', args: { id: share, access: 'write' } }],
    ['Stop sharing with @sam', 'End access for @sam? Other people keep theirs.', 'Keep sharing', 'Stop sharing',
      { action: 'revoke', args: { id: share } }]
  ];
  for (const [sign, words, no, yes, call] of steps) {
    const before = sent(world, 'mia');
    const asked = mia.question(words);
    await mia.press('@sam', sign);
    await mia.answer(words, no);
    await asked.waitFor({ state: 'detached' });
    await mia.press('@sam', sign);
    await asked.getByRole('button', { name: yes }).focus();
    await mia.page.keyboard.press('Escape');
    await asked.waitFor({ state: 'detached' });
    assert(await mia.button(sign).evaluate(one => one === document.activeElement), 'The keyboard is back on ' + sign);
    assert(await mia.panel.isVisible(), 'Escape takes back the question, not the window');
    assert.deepEqual(sent(world, 'mia'), before, `${sign} is only sent after a yes`);
    await mia.press('@sam', sign);
    await mia.answer(words, yes);
    await mia.button(sign).waitFor({ state: 'detached' });
    assert.deepEqual(sent(world, 'mia'), [...before, call]);
  }
  await mia.line('@sam · Access removed').waitFor();

  // It ends at once for Sam, and says so.
  await sam.page.getByText('This contribution is no longer available.').waitFor();
  await sam.open();
  await sam.line('@mia · Access removed').getByText('New').waitFor();
  assert.equal(await sam.panel.getByRole('button', { name: /Open note|Leave/ }).count(), 0);

  // Somebody who was never asked sees nothing of all this.
  const kim = await sit(browser, origin, world, 'kim');
  assert.equal(await kim.bell.getAttribute('aria-label'), 'Notifications, 0 unread');
  await kim.open();
  await kim.panel.getByText('Open a note and choose Invite to send your first invitation.').waitFor();
  assert(!(await kim.page.content()).includes('Lentil soup'));
  await Promise.all([mia, sam, kim].map(one => one.leave()));
}

/** A connection that breaks or takes its time: nothing is sent twice, nothing jumps, and it says what happened. */
async function connection(browser, origin) {
  const world = sharedWorld();
  const doc = world.addDoc('mia', 'Lentil soup', SOUP, { source: 'soup' });
  world.addShare(doc, 'ann');
  const share = world.addShare(doc, 'sam', 'accepted', 'write', 'mia');
  const mia = await sit(browser, origin, world, 'mia', { notes: [soup] });
  await mia.open();
  world.before = ({ action }) => action !== 'revoke';
  await mia.press('@sam', 'Stop sharing with @sam');
  await mia.answer('End access for @sam? Other people keep theirs.', 'Stop sharing');
  await mia.panel.getByRole('alert').getByText('Connection interrupted.').waitFor();
  assert.equal(share.state, 'accepted');
  await mia.line('@sam · Accepted').waitFor();

  let answer;
  world.before = ({ action }) => action === 'seen' ? new Promise(done => { answer = done; }) : undefined;
  const places = () => mia.panel.locator('h2, h3, h4, .cn-who').evaluateAll(all => all.map(one => Math.round(one.getBoundingClientRect().top)));
  // The message about the connection goes with the next try.
  await mia.button('Refresh notifications').click();
  await mia.panel.getByRole('alert').waitFor({ state: 'detached' });
  await mia.panel.locator('.cn-list[aria-busy="false"]').waitFor();
  // On a fast computer the answered question is still closing here, and the lines below it glide up.
  await mia.panel.locator('.cn-ask').waitFor({ state: 'detached' });
  const before = await places();
  await mia.press('@sam', 'Mark reply from @sam as read');
  await mia.press('@sam', 'Mark reply from @sam as read');
  await mia.page.waitForTimeout(900);
  const word = line => line.getByText('Updating…').evaluate(one => getComputedStyle(one).opacity);
  assert.equal(await word(mia.line('@sam')), '1', 'The row says that something is on its way');
  assert.equal(await mia.line('@ann').getByText('Updating…').count(), 0);
  assert.deepEqual(await places(), before, 'Nothing moves while the window waits');
  answer();
  await mia.line('@sam').getByText('New').waitFor({ state: 'detached' });
  assert.equal(world.only('seen').length, 1);
  await mia.page.keyboard.press('Escape');
  await mia.panel.waitFor({ state: 'detached' });
  await mia.leave();
}

/** From here on every answer about a change waits until it is let go. With `false` the connection breaks. */
function hold(world) {
  const waiting = [];
  world.before = ({ action }) => /^(count|library|open|search|notice_text)$/.test(action) ? undefined
    : new Promise(go => { waiting.push(go); });
  return {
    async letGo(...all) {
      for (const isFine of all) {
        for (let n = 0; n < 500 && !waiting.length; n += 1) await new Promise(done => setTimeout(done, 20));
        assert(waiting.length, 'Something more should have been sent');
        waiting.shift()(isFine);
      }
    },
    end() {
      world.before = undefined;
      waiting.splice(0).forEach(go => go(true));
    }
  };
}

/** A yes is never lost: what is pressed while something is being sent waits its turn, and the window waits with it. */
async function inTurn(browser, origin) {
  const world = sharedWorld();
  const doc = world.addDoc('mia', 'Lentil soup', SOUP, { source: 'soup' });
  const [ann, ben, sam] = ['ann', 'ben', 'sam'].map(guest => world.addShare(doc, guest, 'accepted', 'write', 'mia'));
  const mia = await sit(browser, origin, world, 'mia', { notes: [soup] });
  const stop = async name => {
    // A double click opens the question. Its second half does not take it back.
    await mia.line('@' + name).hover();
    await mia.button(`Stop sharing with @${name}`).dblclick();
    await mia.answer(`End access for @${name}? Other people keep theirs.`, 'Stop sharing');
  };
  const changes = () => sent(world, 'mia').map(({ action }) => action);
  // The app gives up a change that takes 12 seconds. A slow machine may need that long for the presses in between.
  await mia.page.evaluate(() => {
    const start = window.setTimeout;
    window.setTimeout = (go, wait, ...more) => start(go, wait === 12_000 ? 120_000 : wait, ...more);
  });
  await mia.open();
  let answers = hold(world);
  await mia.press('@sam', 'Mark reply from @sam as read');
  await stop('sam');
  await stop('ann');
  const onTheirWay = () => mia.panel.locator('.cn-people li').filter({ hasText: 'Updating…' }).locator('bdi').allTextContents();
  assert.deepEqual((await onTheirWay()).sort(), ['@ann', '@sam']);
  assert.deepEqual(changes(), ['seen'], 'One after another');
  await mia.button('Close notifications').click();
  await answers.letGo(true, true);
  assert(await mia.panel.isVisible(), 'It stays open while something waits');
  await answers.letGo(true);
  await mia.panel.waitFor({ state: 'detached' });
  assert.deepEqual(changes(), ['seen', 'revoke', 'revoke']);
  assert.deepEqual([sam, ann, ben].map(({ state }) => state), ['revoked', 'revoked', 'accepted']);
  answers.end();

  // One that does not work takes along what waited for the same person, and the window says both. The others go on.
  await mia.open();
  answers = hold(world);
  await mia.press('@ben', 'Make @ben a viewer');
  await stop('ben');
  await mia.press('@ann', 'Remove @ann from this list');
  await answers.letGo(false, true, true);
  await mia.panel.getByRole('alert').getByText('“Make @ben a viewer” did not work. Connection interrupted. Check your network and refresh. '
    + '“Stop sharing with @ben” did not happen, because “Make @ben a viewer” did not work.').waitFor();
  await mia.line('@ann').waitFor({ state: 'detached' });
  assert.deepEqual([ben.state, ben.access], ['accepted', 'write']);

  // Pressed again and again, Escape makes the browser close the window without asking. The app hears of it.
  await stop('ben');
  for (let n = 0; n < 8 && await mia.panel.count(); n += 1) {
    await mia.page.keyboard.press('Escape');
    await mia.page.waitForTimeout(100);
  }
  assert.equal(await mia.panel.count(), 0);
  await answers.letGo(true);
  answers.end();
  await mia.open();
  await mia.line('@ben · Access removed').waitFor();
  assert.equal(ben.state, 'revoked');
  await mia.leave();
}

/** People whose account is gone: the only text of somebody is never lost by one press. */
async function accountsGone(browser, origin) {
  const world = sharedWorld();
  const doc = world.addDoc('mia', 'Lentil soup', [...SOUP, 'Sam: with lemon'], { source: 'soup', edited: true });
  world.addShare(doc, 'sam');
  world.removePerson('sam');
  const trip = world.addDoc('mia', 'Trip plan', SOUP);
  for (const guest of ['ann', 'cat']) world.addShare(trip, guest);
  world.removePerson('cat');
  const mia = await sit(browser, origin, world, 'mia', { notes: [soup] });
  await mia.open();
  await mia.panel.getByText('Nobody else is on this note, so it is a normal note again.').waitFor();
  await mia.panel.getByText('Read the shared version').click();
  await mia.panel.getByText('Sam: with lemon').waitFor();
  const forGood = 'Permanently delete the shared version? This cannot be undone.';
  await mia.button('Delete shared version').click();
  await mia.answer(forGood, 'Keep it');
  await mia.question(forGood).waitFor({ state: 'detached' });
  assert.deepEqual(world.only('notice_done'), []);
  // Three presses one after another, and the second does not work. The third would delete what was not saved.
  const answers = hold(world);
  await mia.button('OK').click();
  await mia.button('Save as a note').click();
  await mia.button('Delete shared version').click();
  await mia.answer(forGood, 'Delete for good');
  await answers.letGo(true, false, true);
  await mia.panel.getByText('“Delete shared version: Lentil soup” did not happen, because “Save as a note: Lentil soup” did not work.').waitFor();
  await mia.button('OK').waitFor({ state: 'detached' });
  assert.equal(world.only('notice_done').length, 2);
  answers.end();
  await mia.button('Save as a note').click();
  await mia.panel.getByText('Saved to your notes as “Lentil soup (shared version)”.').waitFor();
  assert.equal(world.only('notice_done').length, 3);
  await mia.button('Close notifications').click();
  await mia.page.locator('.note-library-card').filter({ hasText: 'Lentil soup (shared version)' }).waitFor();
  await mia.leave();
}

/** On a phone, with long names: everything in reach of a thumb, in sight, and nothing goes off to the side. */
async function onPhones(browser, origin) {
  for (const width of [390, 320]) {
    const world = sharedWorld();
    const long = 'Everything_we_want_to_remember_about_the_long_weekend_at_the_lake'.repeat(2);
    const doc = world.addDoc('mia', long, SOUP, { source: 'soup' });
    for (const guest of ['ann', 'ben', 'cat', 'kim']) world.addShare(doc, guest, 'accepted', 'read', 'mia');
    const share = world.addShare(doc, 'sam', 'pending', 'read');
    world.addShare(world.addDoc('kim', long, SOUP), 'mia', 'pending', 'write', 'mia');
    // The newest stands first. So the end of the window is about the oldest.
    doc.changed = -1;
    const mia = await sit(browser, origin, world, 'mia', { notes: [soup], ...phone(width) });
    await mia.open();
    await mia.fits('the list');
    const [last] = [...world.shares.values()].filter(one => one.guest === 'ann');
    // The first phone is stuck for a moment. So the question begins to open late, as sometimes in Safari's engine.
    if (width === 390) await mia.page.evaluate(() => addEventListener('click', ({ target }) => {
      if (target.closest('button')?.textContent !== 'Stop sharing') return;
      setTimeout(() => {
        const opening = document.querySelector('.cn-ask').closest('.unfold').getAnimations();
        for (const one of opening) Object.assign(one, { currentTime: 0 }).pause();
        setTimeout(() => opening.forEach(one => one.play()), 600);
      });
    }, true));
    await mia.press('@ann', undefined, 'Stop sharing');
    const asked = mia.question('End access for @ann? Other people keep theirs.');
    await asked.waitFor();
    await mia.fits('a question');
    // It unfolds below its line, also at the end of the window.
    await mia.page.waitForFunction(() => {
      const [question, head] = ['.unfold.is-on .cn-ask', '.cn-top'].map(part => document.querySelector(part)?.getBoundingClientRect());
      return question && question.top >= head.bottom && question.bottom < innerHeight - 10;
    });
    const small = await mia.panel.locator('.cn-ask button, .cn-answers button, .row-more button, .cn-head button').evaluateAll(all =>
      all.filter(one => one.checkVisibility() && one.getBoundingClientRect().height < 38).map(one => one.ariaLabel ?? one.textContent));
    assert.deepEqual(small, [], 'Buttons too small for a thumb');
    // Two dots of two people never lie on each other.
    const dots = await mia.panel.locator('.cn-people .row-more button').evaluateAll(all => all.map(one => one.getBoundingClientRect().top));
    dots.sort((a, b) => a - b).slice(1).forEach((top, i) => assert(top - dots[i] >= 40, `Dots ${top - dots[i]}px apart`));
    // A quicker tap is the second half of a double tap, and that is no answer.
    await mia.page.waitForTimeout(700);
    await asked.getByRole('button', { name: 'Stop sharing' }).tap();
    await mia.line('@ann · Access removed').waitFor();
    assert.equal(last.state, 'revoked');
    assert.equal(share.state, 'pending');
    await mia.leave();
  }
}

/** A question may open right under a finger that taps on and on. That is no answer, also where the browser does not say it. */
async function tappedOn(browser, origin) {
  for (const width of [430, 768]) {
    const world = sharedWorld();
    const doc = world.addDoc('mia', 'Lentil soup', SOUP, { source: 'soup' });
    for (const guest of ['ann', 'ben']) world.addShare(doc, guest, 'accepted', 'read');
    const mia = await sit(browser, origin, world, 'mia', { notes: [soup], ...phone(width) });
    await mia.open();
    await mia.page.evaluate(() => {
      // An older Safari does not say with a click that it was a finger, nor that it was the second one.
      const says = (Kind, what, instead) => {
        const { get } = Object.getOwnPropertyDescriptor(Kind.prototype, what);
        Object.defineProperty(Kind.prototype, what, { get() { return this.type === 'click' ? instead : get.call(this); } });
      };
      says(PointerEvent, 'pointerType', undefined);
      says(UIEvent, 'detail', 1);
      // The clock goes on only when it is told to, so a slow machine changes nothing.
      window.clock = performance.now();
      performance.now = () => window.clock;
      Object.defineProperty(Event.prototype, 'timeStamp', { get: () => window.clock });
    });
    // What was opened last is drawn before the clock goes on.
    const later = ms => mia.page.evaluate(more => new Promise(done => requestAnimationFrame(() => done(window.clock += more))), ms);
    const answer = (words, yes) => mia.question(words).getByRole('button', { name: yes });
    const nothingDone = async (one, what) => {
      await mia.page.waitForTimeout(100);
      assert.deepEqual(['delete_all', 'permission', 'revoke'].flatMap(world.only), [], `${what} at ${width}px was an answer`);
      assert(await one.isVisible(), `${what} at ${width}px: the question is gone`);
    };
    await mia.press('Lentil soup', undefined, 'Delete shared copy');
    const gone = answer('Permanently delete the shared copy and its earlier copies for everyone? Your original stays private.', 'Delete for everyone');
    for (const [taps, gap] of [200, 280, 350, 400, 200, 280, 350, 400].entries()) {
      await later(gap);
      await gone.tap();
      await nothingDone(gone, `Tap ${taps + 1} on "Delete for everyone"`);
    }
    // One question takes the place of another, and nobody has read that one yet.
    await mia.press('@ann', undefined, 'Stop sharing');
    await answer('End access for @ann? Other people keep theirs.', 'Stop sharing').waitFor();
    await later(1000);
    await mia.press('@ann', undefined, 'Allow editing');
    const allowed = answer('Allow @ann to edit and delete shared lines?', 'Allow editing');
    await later(100);
    await allowed.tap();
    await nothingDone(allowed, 'A quick tap on "Allow editing"');
    await later(700);
    await allowed.tap();
    await mia.line('@ann · Accepted · Editor').waitFor();
    await mia.leave();
  }
}

/** Sharing notes, with a made-up server and made-up people. */
export async function checkSharing(browser, origin) {
  await Promise.all([inviting, connection, inTurn, accountsGone, onPhones, tappedOn].map(walk => walk(browser, origin)));
}
