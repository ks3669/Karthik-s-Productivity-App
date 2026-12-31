import assert from 'node:assert/strict';
import { phone, sent, sit } from './sharing.mjs';
import { sharedWorld } from './sharedWorld.mjs';

const TITLE = 'Weekend trip plan';
const PLAN = ['Leave on Friday after work', 'The drive takes three hours', '', 'Bring rain coats', 'Sam books the room'];
/** One line that takes several rows on a phone, with what is easily broken or spaced in another way. */
const WANTS_ROOM = 'Two  spaces,\t\ttwo tabs, 木曜日に湖へ行きましょう and a 🚗 - then some more words, so that this line goes on in the next row';
const own = { id: 'trip', title: TITLE, html: PLAN.map(line => `<p>${line}</p>`).join(''), createdAt: 1, updatedAt: 2 };

/** Mia's note, shared with Sam, who writes, Ann, who reads, and Ben, who has not answered yet. */
function tripWorld() {
  const world = sharedWorld();
  const doc = world.addDoc('mia', TITLE, PLAN, { source: 'trip' });
  const sam = world.addShare(doc, 'sam');
  world.addShare(doc, 'ann', 'accepted', 'read').named = false;
  world.addShare(doc, 'ben', 'pending', 'read', 'ben');
  doc.lines[4].by = 'sam';
  return { world, doc, sam };
}

/** The same person as in `sit`, on the page of a shared note. */
async function onNote(browser, origin, world, who, more) {
  const one = await sit(browser, origin, world, who, more);
  const { page } = one;
  // While its window is in front, an open note saves and looks for news every six seconds, also in the middle of a
  // step here. So this window counts as one in the background, and only `look` saves and fetches.
  await page.evaluate(() => { document.hasFocus = () => false; });
  const paper = page.getByRole('article', { name: 'Shared note', exact: true });
  const field = paper.getByLabel('Shared note text');
  const bar = name => page.locator('.page-bar').getByRole('button', { name, exact: true });
  return {
    ...one, paper, field, bar,
    async openNote(title = TITLE) {
      await one.open();
      await one.button('Open note: ' + title).click();
      await paper.locator('.paper-line').first().waitFor();
    },
    /** Types behind this line as soon as it is there, as if the cursor had been put there. */
    async writeAfter(line, words) {
      await page.waitForFunction(line => document.querySelector('.paper-editor textarea').value.includes(line), line);
      await field.evaluate((box, line) => {
        const at = box.value.indexOf(line) + line.length;
        box.focus();
        box.setSelectionRange(at, at);
      }, line);
      await page.keyboard.type(words);
    },
    /** Coming back to the window saves and looks at once. It does not stay in front, so it is this one time. */
    look: () => page.evaluate(() => ['focus', 'blur'].forEach(what => dispatchEvent(new Event(what)))),
    /** Every letter in the box to type in lies on the same letter of the copy that carries the colours. */
    async isOnItsColours(what) {
      const wrong = await field.evaluate(box => {
        const wrong = [];
        let start = 0;
        box.value.split('\n').forEach((line, index) => {
          const span = box.parentElement.querySelectorAll('.paper-mirror span')[index];
          span.scrollIntoView({ block: 'center', behavior: 'instant' });
          for (const { segment, index: at } of new Intl.Segmenter().segment(line)) {
            const range = document.createRange();
            range.setStart(span.firstChild, at);
            range.setEnd(span.firstChild, at + segment.length);
            const { left, top, width, height } = range.getBoundingClientRect();
            const isOnBox = document.elementFromPoint(left + width / 4, top + height / 2) === box;
            // A space at the end of a row may hang over.
            if (!isOnBox && !segment.trim()) continue;
            const under = [top + 1, top + height - 1].map(y => isOnBox ? document.caretPositionFromPoint(left + width / 4, y).offset : box.value.length);
            const other = under.find(offset => offset !== start + at);
            if (other !== undefined) wrong.push(`line ${index + 1}: "${line.slice(at, at + 12)}" lies on "${box.value.slice(other, other + 12)}"`);
          }
          start += line.length + 1;
        });
        return wrong;
      });
      assert.deepEqual(wrong.slice(0, 3), [], `${what} at ${page.viewportSize().width}px: ${wrong.length} letters lie on others in the coloured copy`);
    },
    /** The whole page is no wider than the screen, and what can be pressed is big enough for a thumb. */
    async isTidy(what) {
      const { over, small } = await page.evaluate(() => {
        const box = document.querySelector('.ws-stage-body');
        const buttons = [...document.querySelectorAll('.shared-paper button, .page-bar button')].filter(one => one.checkVisibility());
        return {
          over: Math.max(box.scrollWidth - box.clientWidth, document.documentElement.scrollWidth - innerWidth,
            ...buttons.map(one => one.getBoundingClientRect().right - innerWidth)),
          small: buttons.filter(one => one.getBoundingClientRect().height < 38).map(one => one.textContent)
        };
      });
      assert(over <= 0, `${what} is ${over}px too wide at ${page.viewportSize().width}px`);
      assert.deepEqual(small, [], `${what}: buttons too small for a thumb`);
    }
  };
}
const bodies = doc => doc.lines.map(line => line.body);

/** What each person sees, and that a shared note is the same sheet of paper as an own one. */
async function reading(browser, origin) {
  const { world } = tripWorld();
  const mia = await onNote(browser, origin, world, 'mia', { notes: [own] });
  const sheet = async (...parts) => {
    // The title comes from its row in the list to its place on the page.
    await mia.page.waitForFunction(() => !document.getAnimations().some(one => one.playState === 'running' && one.effect.getComputedTiming().endTime < Infinity));
    return mia.page.evaluate(parts => parts.map(part => {
      const one = document.querySelector(part), { left, top } = one.getBoundingClientRect(), { fontSize, lineHeight, color } = getComputedStyle(one);
      return { left, fontSize, lineHeight, color, ...(part.includes('title') ? { top } : {}) };
    }), parts);
  };
  // A note that is shared opens as its shared version. The own one is one press further.
  // Who shares it comes from the server a moment after the list. Until then the row still opens the own one.
  await mia.page.locator('.note-library-card').filter({ hasText: TITLE, has: mia.page.getByTitle('About your private original') })
    .first().locator('.row-title').click();
  await mia.paper.getByRole('button', { name: 'See original version' }).click();
  await mia.page.locator('.note-body p').first().waitFor();
  const ownSheet = await sheet('.note-title', '.note-body p');
  await mia.openNote();
  assert.deepEqual(await sheet('.note-title', '.paper-line'), ownSheet, 'Title and text stand where they stand in an own note');
  const people = one => one.paper.getByRole('list', { name: 'People on this note' }).getByRole('listitem').allTextContents();
  assert.deepEqual(await people(mia), ['@mia · Owner', '@sam · Editor', '@ann · Viewer', '@ben · Viewer · Awaiting reply']);
  await mia.paper.getByText('This is the shared version, not your private original.').waitFor();

  // Writing is on the same sheet too: the text stays where it was, and the names get the colours of the lines.
  const at = place => place.evaluate(one => { const { left, top } = one.getBoundingClientRect(); return [left, top]; });
  const before = await at(mia.paper.locator('.paper-line').first());
  await mia.bar('Edit').click();
  assert(await mia.field.evaluate(box => box === document.activeElement), 'The keyboard stands in the text at once');
  assert.deepEqual(await at(mia.field), before, 'No word moves when writing starts');
  await mia.page.waitForFunction(() => {
    const colour = one => getComputedStyle(one).backgroundColor;
    const [me, sam] = document.querySelectorAll('.paper-people li');
    const lines = [...document.querySelectorAll('.paper-mirror span')].map(colour);
    return colour(me) === lines[0] && colour(sam) === lines[4] && lines[0] !== lines[4];
  });
  await mia.isOnItsColours('Writing');
  await mia.bar('Done').click();
  await mia.paper.locator('.paper-line').first().waitFor();
  assert.deepEqual(sent(world, 'mia'), [], 'Looking and changing nothing sends nothing');
  await mia.paper.getByRole('button', { name: 'See original version' }).click();
  await mia.page.locator('.note-body p').first().waitFor();

  // A viewer can read and go back. Who has not answered yet is no matter of a guest.
  const ann = await onNote(browser, origin, world, 'ann');
  await ann.openNote();
  assert.deepEqual(await people(ann), ['@mia · Owner', '@sam · Editor', '@ann · Viewer']);
  assert.deepEqual(await ann.page.locator('.page-bar button').allTextContents(), ['Notes']);
  await ann.paper.getByText('Several people can share this note.').waitFor();
  assert(!/original/i.test(await ann.paper.textContent()));

  // Others see Ann's name only after her OK.
  const sam = await onNote(browser, origin, world, 'sam');
  await sam.openNote();
  assert.deepEqual(await people(sam), ['@mia · Owner', '@sam · Editor', 'Another guest · Viewer']);
  await ann.paper.getByRole('button', { name: 'OK', exact: true }).click();
  await ann.paper.getByText('Several people can share this note.').waitFor({ state: 'detached' });
  await sam.look();
  await sam.paper.getByText('@ann · Viewer').waitFor();
  await Promise.all([mia, ann, sam].map(one => one.leave()));
}

/** Two people write at the same time. No word of either gets lost, and nothing is replaced without a yes. */
async function writing(browser, origin) {
  const { world, doc, sam: place } = tripWorld();
  const [mia, sam] = await Promise.all(['mia', 'sam'].map(who => onNote(browser, origin, world, who)));
  for (const one of [mia, sam]) {
    await one.openNote();
    await one.bar('Edit').click();
  }
  await mia.writeAfter(PLAN[0], ' at six');
  await mia.page.getByText('Unsaved changes').waitFor();
  await sam.writeAfter(PLAN[4], ' today');
  await mia.look();
  await mia.page.locator('.page-bar').getByText('Saved', { exact: true }).waitFor();
  // Mia was faster. Her words and his come together in one turn, without waiting for the next.
  await sam.look();
  await sam.page.waitForFunction(() => document.querySelector('.paper-editor textarea').value.startsWith('Leave on Friday after work at six'));
  await sam.page.locator('.page-bar').getByText('Saved', { exact: true }).waitFor();
  assert.deepEqual(bodies(doc), [PLAN[0] + ' at six', PLAN[1], '', PLAN[3], PLAN[4] + ' today']);

  // Both change the same words.
  const review = sam.paper.getByText('Review both versions before saving.');
  const saved = sam.paper.locator('.paper-conflict .cn-text');
  const change = (who, line) => world.does(who, 'document', { id: place.id, revision: doc.revision, lines: [line, 2, 3, 4, 5] });
  await sam.writeAfter('Leave on Friday', ' or Saturday');
  change('mia', 'Leave on Sunday');
  await sam.look();
  await review.waitFor();
  assert.equal((await saved.textContent()).split('\n')[0], 'Leave on Sunday');
  assert.match(await sam.field.inputValue(), /^Leave on Friday or Saturday after work at six\n/);
  assert(await sam.bar('Done').isDisabled());
  const before = world.only('document').length;
  const asked = sam.paper.getByRole('group', { name: 'Replace the saved version with the draft below?' });
  await sam.paper.getByRole('button', { name: 'Save my draft' }).click();
  await asked.getByRole('button', { name: 'Not yet' }).click();
  await asked.waitFor({ state: 'detached' });
  // The question was about the text that was there. Somebody saves another one: it goes, and nothing is lost.
  await sam.paper.getByRole('button', { name: 'Save my draft' }).click();
  await asked.waitFor();
  change('mia', 'Leave on Monday');
  await sam.look();
  await asked.waitFor({ state: 'detached' });
  assert.equal((await saved.textContent()).split('\n')[0], 'Leave on Monday');
  assert.equal(world.only('document').length, before, 'Nothing is sent before a yes');
  await sam.paper.getByRole('button', { name: 'Save my draft' }).click();
  await asked.getByRole('button', { name: 'Replace it' }).click();
  await review.waitFor({ state: 'detached' });
  await sam.page.locator('.page-bar').getByText('Saved', { exact: true }).waitFor();
  assert.equal(bodies(doc)[0], 'Leave on Friday or Saturday after work at six');

  // The other way round: the saved text at once, and the own words go.
  await sam.writeAfter('Leave on Friday or Saturday', ' or never');
  change('mia', 'Leave on Tuesday');
  await sam.look();
  await sam.paper.getByRole('button', { name: 'Use saved version' }).click();
  await review.waitFor({ state: 'detached' });
  assert.match(await sam.field.inputValue(), /^Leave on Tuesday\n/);

  // Leaving with words that are not saved yet asks first.
  await sam.writeAfter('Leave on Tuesday', ' at noon');
  let wasAsked = sam.willBeAsked('Discard your unsaved edits?', false);
  await sam.bar('Back to Notes').click();
  assert(wasAsked());
  assert.match(await sam.field.inputValue(), /^Leave on Tuesday at noon\n/);

  // Mia makes Sam a viewer while he writes. His words stay in sight, and he can copy them.
  world.does('mia', 'permission', { id: place.id, access: 'read' });
  await sam.look();
  await sam.paper.getByRole('alert').getByText('You now have read-only access.').waitFor();
  assert.match(await sam.paper.getByLabel('Unsaved draft').inputValue(), /^Leave on Tuesday at noon\n/);
  await sam.paper.getByRole('button', { name: 'Retry' }).click();
  await sam.paper.locator('.paper-line').first().waitFor();
  assert.equal(await sam.bar('Edit').count(), 0);
  assert.match(await sam.paper.getByLabel('Unsaved draft').inputValue(), /^Leave on Tuesday at noon\n/);
  assert.equal(bodies(doc)[0], 'Leave on Tuesday');
  wasAsked = sam.willBeAsked('Discard your unsaved edits?', true);
  await sam.bar('Back to Notes').click();
  await sam.paper.waitFor({ state: 'detached' });
  assert(wasAsked());

  // The connection breaks while Mia writes. Her words stay too, and are saved as soon as it is back.
  await mia.look();
  await mia.writeAfter('Leave on Tuesday', ' early');
  world.before = () => false;
  await mia.look();
  await mia.paper.getByRole('alert').getByText('Connection interrupted.').waitFor();
  assert.match(await mia.paper.getByLabel('Unsaved draft').inputValue(), /^Leave on Tuesday early\n/);
  world.before = undefined;
  await mia.paper.getByRole('button', { name: 'Retry' }).click();
  const isSaved = () => mia.page.locator('.page-bar').getByText('Saved', { exact: true }).waitFor();
  await isSaved();
  assert.equal(await mia.paper.getByText('Review both versions before saving.').count(), 0);
  assert.equal(bodies(doc)[0], 'Leave on Tuesday early');

  // She writes and puts the page away. Her words do not wait until she comes back.
  await mia.writeAfter('Leave on Tuesday early', ' or late');
  await mia.page.getByText('Unsaved changes').waitFor();
  await mia.page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await isSaved();
  assert.equal(bodies(doc)[0], 'Leave on Tuesday early or late');
  await Promise.all([mia, sam].map(one => one.leave()));
}

/** Two copies of one note become one. The other text stays to be read, and goes only after a yes. */
async function combining(browser, origin) {
  const world = sharedWorld();
  const old = world.addDoc('mia', TITLE, [...PLAN.slice(0, 4), 'Ann booked the train'], { source: 'trip' });
  world.addShare(old, 'ann');
  world.addShare(old, 'sam');
  const now = world.addDoc('mia', TITLE, PLAN, { source: 'trip' });
  world.addShare(now, 'sam', 'accepted', 'read');
  const mia = await onNote(browser, origin, world, 'mia', { notes: [own] });
  await mia.page.getByRole('button', { name: 'Combine copies' }).click();
  await mia.panel.getByText('These copies are different. Choose the one everyone will use.').waitFor();
  const other = mia.panel.locator('.cn-copy').filter({ hasNotText: 'Everyone will use this text.' });
  const main = await other.getByRole('radio').evaluate(one => one.labels[0].textContent);
  assert.match(main, /1 line is different from the main copy\.$/);
  assert.equal(await other.locator('mark').count(), 1);
  // Whichever stood first: from here on it is the copy with Sam alone.
  for (const words of ['Ann booked the train', 'Sam books the room'])
    await mia.panel.locator('.cn-copy').filter({ hasText: words }).getByRole('radio').check();
  // For the browser two quick presses on two of them may be one double click. The last one counts.
  for (const [words, clickCount] of [['Ann booked the train', 1], ['Sam books the room', 2]]) {
    const circle = mia.panel.locator('.cn-copy').filter({ hasText: words }).locator('.cn-pick');
    await circle.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await circle.boundingBox();
    await mia.page.mouse.move(x + width / 2, y + height / 2);
    await mia.page.mouse.down({ clickCount });
    await mia.page.mouse.up({ clickCount });
    assert(await circle.getByRole('radio').isChecked(), 'Pressed and chosen: ' + words);
  }
  await mia.panel.locator('.cn-copy').filter({ hasText: 'Ann booked the train' }).locator('mark').getByText('Ann booked the train').waitFor();
  await mia.fits('combining');
  // A copy changes in this moment. Nothing is combined, and the newest texts are there to look at.
  world.does('ann', 'document', { id: [...world.shares.values()].find(one => one.guest === 'ann').id, revision: old.revision, lines: [1, 2, 3, 4, 'Ann booked the bus'] });
  await mia.button('Combine copies').click();
  await mia.panel.getByRole('alert').getByText('One of the copies just changed.').waitFor();
  await mia.panel.getByText('Ann booked the bus').waitFor();
  assert(await mia.panel.locator('.cn-copy').filter({ hasText: 'Sam books the room' }).getByRole('radio').isChecked());
  assert(await mia.panel.evaluate(box => box.contains(document.activeElement)), 'The keyboard stays in the window');
  await mia.button('Combine copies').dblclick();
  await mia.panel.getByText('Everyone now shares one copy.').waitFor();
  assert.equal(world.only('combine').length, 2);
  assert.equal(world.docs.get(old.id).merged, now.id);

  // Sam was on both, with two different rights. The lower one counts.
  const [ann, sam] = await Promise.all(['ann', 'sam'].map(who => onNote(browser, origin, world, who)));
  await sam.openNote();
  assert.equal(await sam.bar('Edit').count(), 0);
  // A guest reads the copy he or she was on, and cannot delete it.
  await ann.openNote();
  await ann.paper.getByText('Earlier copies 1').click();
  await ann.paper.getByText(/^Earlier copy · /).click();
  await ann.paper.getByText('Ann booked the bus').waitFor();
  assert.equal(await ann.paper.getByRole('button', { name: /Delete/ }).count(), 0);

  await mia.button('Open note: ' + TITLE).click();
  const copies = mia.paper.getByText('Earlier copies 1');
  await copies.click();
  await mia.paper.getByText('Shared with @ann, @sam').click();
  await mia.paper.getByText('Ann booked the bus').waitFor();
  const asked = mia.paper.getByRole('group', { name: 'Permanently delete this earlier copy? This cannot be undone.' });
  await mia.paper.getByRole('button', { name: 'Delete earlier copy' }).click();
  await asked.getByRole('button', { name: 'Keep it' }).click();
  await asked.waitFor({ state: 'detached' });
  assert.deepEqual(world.only('delete_previous'), []);
  await mia.paper.getByRole('button', { name: 'Delete earlier copy' }).click();
  await asked.getByRole('button', { name: 'Delete for good' }).click();
  await mia.paper.getByText('Ann booked the bus').waitFor({ state: 'detached' });
  assert.equal(world.docs.has(old.id), false);
  await mia.look();
  await copies.waitFor({ state: 'detached' });
  await Promise.all([mia, ann, sam].map(one => one.leave()));
}

/** On a phone, with long names and many people. */
async function onPhones(browser, origin) {
  for (const width of [390, 320]) {
    const world = sharedWorld();
    const long = 'Everything_we_want_to_remember_about_the_long_weekend_at_the_lake';
    const doc = world.addDoc('mia', long, [...PLAN, long.repeat(3), WANTS_ROOM], { source: 'trip' });
    for (const guest of ['sam', 'ann', 'cat', 'samira', 'kim']) world.addShare(doc, guest);
    const old = world.addDoc('mia', long, [long.repeat(2)], { source: 'trip' });
    world.addShare(old, 'ben', 'accepted', 'read');
    world.does('mia', 'combine', { document: doc.id, revision: doc.revision, source: 'trip', others: { [old.id]: old.revision } });
    const mia = await onNote(browser, origin, world, 'mia', { notes: [{ ...own, title: long }], ...phone(width) });
    await mia.openNote(long);
    await mia.isTidy('Reading');
    await mia.paper.getByText('Earlier copies 1').tap();
    await mia.paper.getByText(/^Shared with @ben/).tap();
    await mia.paper.getByRole('button', { name: 'Delete earlier copy' }).tap();
    await mia.paper.getByRole('button', { name: 'Keep it' }).waitFor();
    await mia.page.waitForTimeout(400);
    await mia.isTidy('An earlier copy');
    await mia.bar('Edit').tap();
    await mia.writeAfter(PLAN[0], ' at six');
    await mia.page.getByText('Unsaved changes').waitFor();
    await mia.isTidy('Writing');
    await mia.isOnItsColours('Writing');
    // The way back, what is said and "Done" stand beside each other, not on each other.
    const parts = await mia.page.locator('.page-back, .paper-tools > .note-saved, .paper-tools > .btn').evaluateAll(all =>
      all.map(one => one.getBoundingClientRect()).map(({ left, right }) => [left, right]));
    assert.equal(parts.length, 3);
    parts.slice(1).forEach(([left], i) => assert(left >= parts[i][1], `The bar overlaps at ${width}px`));
    world.does('sam', 'document', { id: [...world.shares.values()].find(one => one.guest === 'sam').id, revision: doc.revision,
      lines: ['Leave on Sunday', 2, 3, 4, 5, 6, 7] });
    await mia.look();
    await mia.paper.getByRole('button', { name: 'Save my draft' }).tap();
    await mia.paper.getByRole('button', { name: 'Replace it' }).waitFor();
    // A quicker tap is the second half of a double tap, and that is no answer.
    await mia.page.waitForTimeout(700);
    await mia.isTidy('Two versions');
    await mia.paper.getByRole('button', { name: 'Replace it' }).tap();
    await mia.page.locator('.page-bar').getByText('Saved', { exact: true }).waitFor();
    assert.equal(bodies(doc)[0], PLAN[0] + ' at six');
    await mia.leave();
  }
}

/** The shared note itself, with a made-up server and made-up people. */
export async function checkSharedNote(browser, origin) {
  await Promise.all([reading, writing, combining, onPhones].map(walk => walk(browser, origin)));
}
