import { openNotes } from './openNote.mjs';

// Temporary: real pictures of Smart add, written into the log. Goes out again before this is merged.
const lastWeek = Date.UTC(2026, 11, 20);
const week = () => [{ id: 'Week', title: 'This week', html: '<p>The talk went well, Ana liked the part about lattices.</p><p>Ideas for the next lab: break a toy cipher together.</p>', createdAt: lastWeek, updatedAt: lastWeek }];
const COMPUTER = { viewport: { width: 1440, height: 900 } };
const NARROW = { viewport: { width: 1100, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const SMALL = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

export async function takePictures(browser, origin) {
  const say = (name, buffer) => {
    const text = buffer.toString('base64');
    for (let at = 0; at * 6000 < text.length; at += 1) console.log(`PIC|${name}|${at}|${text.slice(at * 6000, (at + 1) * 6000)}`);
  };
  const jobs = [];
  for (const [device, screen] of [['computer', COMPUTER], ['narrow', NARROW], ['phone', PHONE], ['small', SMALL]])
    for (const [look, palette, mode] of [['light', 'velvet', 'light'], ['dark', 'velvet', 'dark'], ['plain', 'monochrome', 'light'], ['black', 'monochrome', 'dark'], ['matcha', 'matcha', 'light']]) {
      if ((device === 'narrow' || device === 'small') && look !== 'light') continue;
      jobs.push(async () => {
        const { page, read, write, putCursor, press, done } = await openNotes(browser, origin, { ...screen, colorScheme: mode }, week());
        const paint = () => page.evaluate(([palette, mode]) => Object.assign(document.body.dataset, { themePalette: palette, activeMode: mode }), [palette, mode]);
        const shot = async name => {
          await paint();
          await page.waitForTimeout(700);
          say(`${device}-${look}-${name}`, await page.screenshot({ type: 'jpeg', quality: 76 }));
        };
        await read('This week');
        await write();
        await putCursor('toy cipher');
        await page.keyboard.press('Control+End');
        for (const line of ['Send Pia the draft tomorrow 4pm', 'Dentist Monday 10:30am', 'Pay rent on Jan 38']) {
          await page.keyboard.press('Enter');
          await page.keyboard.type(line);
        }
        await page.locator('.smart-line').nth(2).waitFor();
        await shot('writing');
        await press('Done');
        await page.waitForTimeout(400);
        await shot('read');
        await page.locator('.smart-line').filter({ hasText: 'Pay rent' }).locator('.smart-yes').click();
        await page.locator('.smart-question.is-on .found-question').waitFor();
        await page.waitForTimeout(500);
        await page.locator('.smart-question.is-on').evaluate(one => one.scrollIntoView({ block: 'nearest' }));
        await shot('question');
        await page.locator('.smart-line').filter({ hasText: 'Send Pia' }).locator('.smart-yes').click();
        await page.waitForTimeout(900);
        await shot('added');
        await done().catch(() => {});
      });
    }
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (jobs.length) await jobs.shift()().catch(error => console.log('PICTURE FAILED', String(error).slice(0, 400)));
  }));
}
