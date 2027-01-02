import { MOST, isLooked, isSite } from './answer.mjs';
import { makeAsker } from './asker.mjs';
import { holdsWords, readHtml } from './html.mjs';
import { companyOf } from './names.mjs';
import { offersFrom } from './offers.mjs';
import { TELLING, guessesFor, inOrder, isStudentGuess, keyOf, linksIn } from './pages.mjs';
import { SENT_AWAY, findSite, isGuard, isPage } from './site.mjs';

/** So many pages are asked for at the same moment. What they link to can still be read after them. */
const AT_ONCE = 4;
/** A company has many hosts. Each costs a call for its rules, so only few of them are looked at beside the first. */
const MOST_HOSTS = 3;
/** So many links are held against the rules each time. They come in order, so the best ones are among them. */
const MOST_TESTED = 60;
/**
 * So much text is examined in one look, over all its pages: letters, and pieces of text. The rest of a page is left out,
 * and no further page is asked for. This holds for every site, however slow our rules for sentences are. The fullest of
 * 40 real sites had 147,504 letters in 4,075 pieces.
 */
export const MOST_EXAMINED = { text: 200_000, blocks: 8_000 };
const NO_SITE = { state: 'no-site' };

/** The next pages to ask for: the best ones whose host allows it. It learns the rules of a new host when one is worth it. */
async function nextOf(picks, most, asker, hosts) {
  const next = [];
  for (const pick of picks.slice(0, MOST_TESTED)) {
    if (next.length === most || asker.left() <= next.length) break;
    if (isStudentGuess(pick) && next.some(isStudentGuess)) continue;
    const { host } = new URL(pick.url);
    if (!asker.knows(pick.url)) {
      // One call for the rules and one for the page.
      if (hosts.size >= MOST_HOSTS || asker.left() < next.length + 2) continue;
      hosts.add(host);
    }
    if ((await asker.rulesOf(pick.url)).mayRead(pick.url)) next.push(pick);
  }
  return next;
}

/** True when the address where a page ended may be read too. A site can send on to a part of it that its rules forbid. */
const mayKeep = async (url, asker) => (asker.knows(url) || asker.left() > 0) && (await asker.rulesOf(url)).mayRead(url);

/** What may still be examined after these pages. */
const leftAfter = (pages) => pages.reduce((left, { seen: { blocks } }) => ({
  text: left.text - blocks.reduce((sum, text) => sum + text.length, 0), blocks: left.blocks - blocks.length
}), MOST_EXAMINED);
/** True when so little is left that a page could say nothing in it. The last piece before the end is always left out, so a few letters remain. */
const isUsedUp = ({ text, blocks }) => text < 1_000 || blocks < 10;

/** The company whose host an address is on. */
const ownerOf = (url) => companyOf(new URL(url).hostname);

/**
 * Whether the site sent the program away with this answer: true, false, or the name of the other company it sent on to.
 * That one is not asked, so nobody knows what stands there. It can be a test for robots or only a partner's page.
 */
function awayIn(answer, seen, site) {
  // Others say with a number what a guard says with a page.
  if (SENT_AWAY.includes(answer.status) || (seen && isGuard(seen))) return true;
  return answer.forbidden && ownerOf(answer.url) !== site && ownerOf(answer.url);
}

/** True when the site sent the program away from every page after the first. Several other companies are partners, and no guard. */
const isShutIn = (sentAway) => sentAway.length > 2 && sentAway.every(Boolean) && new Set(sentAway.filter((one) => one !== true)).size < 2;

/**
 * Reads the front page and the best pages it leads to. `sentAway` has for each page after the first what `awayIn` says.
 */
async function readPages(home, asker) {
  const site = ownerOf(home.url);
  const pages = [{ url: home.url, asked: home.asked, seen: home.seen }];
  const known = new Set([home.url, home.asked].map(keyOf));
  const hosts = new Set([home.url, home.asked].map((url) => new URL(url).host));
  const links = linksIn(home.seen, home.url, true);
  // 'name.com' and 'www.name.com' are one place, and pages stand where the first sends on to.
  const isOne = new URL(home.asked).host.replace(/^www\./, '') === new URL(home.url).host.replace(/^www\./, '');
  const fronts = (isOne ? [home.url] : [home.asked, home.url]).filter((url) => ownerOf(url) === site);
  let picks = [...links, ...guessesFor(fronts, links)];
  const sentAway = [];
  // What stands at another company is not shown, so it is asked for nothing there, not even for its rules.
  const mayFollow = async (to) => ownerOf(to) === site && (await asker.rulesOf(to)).mayRead(to);
  while (pages.length < MOST.pages && asker.left() > 0 && !isUsedUp(leftAfter(pages))) {
    const next = await nextOf(inOrder(picks, known, pages.map(({ url }) => url)), Math.min(AT_ONCE, MOST.pages - pages.length), asker, hosts);
    if (!next.length) break;
    next.forEach(({ url }) => known.add(keyOf(url)));
    const answers = await Promise.all(next.map(({ url }) => asker.ask(url, mayFollow)));
    for (const [at, answer] of answers.entries()) {
      const left = leftAfter(pages);
      if (isUsedUp(left)) break;
      const seen = isPage(answer) ? readHtml(answer.text, answer.cut, left) : undefined;
      const away = awayIn(answer, seen, site);
      sentAway.push(away);
      const end = keyOf(answer.url);
      const isSame = pages.some(({ url }) => keyOf(url) === end);
      if (!seen || away || isSame || ownerOf(answer.url) !== site || !(await mayKeep(answer.url, asker))) continue;
      pages.push({ url: answer.url, asked: next[at].url, seen });
      known.add(end);
      picks = [...picks, ...linksIn(seen, answer.url).filter(({ rank }) => rank < TELLING)];
    }
  }
  return { site, pages, sentAway };
}

async function look(ask, asker, today) {
  const { home, refuses } = await findSite(ask, asker);
  // A site can send on to anything, like the number of a computer. That is no site that could be named to somebody.
  if (!isSite(refuses ?? (home && ownerOf(home.url)))) return NO_SITE;
  if (refuses) return { state: 'refuses', site: refuses };
  const { site, pages, sentAway } = await readPages(home, asker);
  const offers = offersFrom(pages, site, ask.name, today);
  // Only pages with words were read. One with an offer is among them, however short it is.
  const read = pages.filter(({ url, asked, seen }) => holdsWords(seen) || offers.some(({ link }) => link === url || link === asked)).length;
  if (offers.length) return { state: 'found', site, pages: read, offers };
  // Nobody can say that a site has no lower price after seeing its front page alone.
  if (isShutIn(sentAway) || (!read && sentAway.includes(true))) return { state: 'refuses', site };
  return read ? { state: 'nothing', site, pages: read } : { state: 'unreadable', site };
}

/**
 * Looks at a company's own pages for a lower price for a group of people, like students.
 * A plain program that asks nobody but that company: it guesses the website, picks a few pages about prices and reads their sentences.
 * No model, nothing saved, nothing written to a log.
 *
 * @typedef {{ status: number, url: string, type: string, text: string, cut?: boolean, forbidden?: boolean }} Page
 *   What one address gave. `status` 0 means no answer: the address was refused, or nothing came in time.
 *   `url` is where it ended after being sent on. `type` is the kind of content in small letters, like 'text/html'.
 *   `cut` is true when the page was too long and only its first part is there. `forbidden` is true when it was not
 *   asked, because `mayFollow` said no: the rules there keep programs away, or a page inside the site led to another company.
 * @typedef {(url: string, more: { mayFollow: (to: string) => Promise<boolean> }) => Promise<Page>} Get
 *   Asks one address. It never throws. Before it follows a site that sends it on, it waits for what `mayFollow` says.
 *
 * @param {{ name?: string, site?: string }} ask  What `isAsk` in `answer.mjs` takes.
 * @param {{ get: Get, today?: string }} tools  How pages are asked for: the server gives the real `get`, tests give saved
 *   pages. And the day of the look, like '2027-01-01': without it, no sentence with a date in it is shown.
 * @returns {Promise<object>}  What `isLooked` in `answer.mjs` takes. The server adds the moment it was read.
 * @throws {Error}  When something breaks in here. That is a fault of ours, and nobody is told that a site does not exist.
 */
export async function lookFor(ask, { get, today }) {
  const looked = await look(ask, makeAsker(get), today);
  if (!isLooked(looked)) throw new Error('The look gave an answer that does not exist.');
  return looked;
}
