import { MOST, isOwnLink } from './answer.mjs';
import { offersUnderHeading } from './about.mjs';
import { bestOf } from './bigger.mjs';
import { headlinesIn, isAboutJobs, isOurOffer, isStory, usFrom, wordsOfPage } from './giver.mjs';
import { offersInLists, plansOn } from './lists.mjs';
import { lettersOf } from './names.mjs';
import { groupsWithout, headingAbove, isBadPage, isTakenBack } from './neighbours.mjs';
import { isSavingInNumbers, ownGroupsOf } from './ownplace.mjs';
import { offersOfNamed } from './plans.mjs';
import { offersOfProgram } from './programs.mjs';
import { groupsOfPage, withProof } from './proof.mjs';
import { MOST_SENTENCES, offerIn, rowsAt, sentencesIn, shapeOf, tellingOf, termsIn, termsFor } from './sentences.mjs';
import { offersTogether } from './together.mjs';

/** How the address of a page names each group. The page for them says it better than the one for everybody. */
const PATH_OF = { students: /student|college/i, military: /military|veteran/i, teachers: /teacher|educator|faculty/i, seniors: /senior/i, responders: /responder/i, medical: /nurse|medical|healthcare/i, assistance: /\b(?:ebt|snap)\b|assistance/i };

/** So many sentences before and behind an offer can take it back. */
const BESIDE = 2;

/** Every sentence of a page once, with the number of the piece of text where it stands first. */
function placesOf({ blocks }) {
  const places = new Map();
  for (const [block, text] of blocks.entries()) {
    if (places.size >= MOST_SENTENCES) break;
    for (const said of sentencesIn(text)) if (!places.has(said)) places.set(said, { said, block });
  }
  for (const { said, block } of rowsAt(blocks)) if (!places.has(said)) places.set(said, { said, block, isRow: true });
  return places;
}

/** The same place with the sentences right before and behind it. */
function withNeighbours({ blocks, levels }, { said, block, isRow, last = block + 1 }) {
  // The next heading belongs to what stands below it, and so neither says anything about what stands above.
  const nextOf = (from, most) => {
    const heading = levels.slice(from, from + most).findIndex((level) => level > 0);
    return blocks.slice(from, from + (heading < 0 ? most : heading)).map((text) => {
      const [first = '', second] = sentencesIn(text);
      // 'Last November' over its own text is a small heading, and belongs to that text alone.
      return second && first.length < 40 && !/[.!?:]$/.test(first) ? `${first}: ${second}` : first;
    });
  };
  // The price of a row is the next piece of text, so what comes after it begins one later.
  if (isRow) return { said, block, isRow, before: '', after: nextOf(last + 1, 1) };
  const own = sentencesIn(blocks[block]);
  const at = own.indexOf(said);
  // 'Are you a student? Get 50% off.' stands beside its own two parts, and they are no neighbours.
  const isOther = (one) => !said.includes(one) && !one.startsWith(said);
  const behind = own.slice(at + 1, at + 6).filter(isOther).slice(0, BESIDE);
  return {
    said, block,
    before: own.slice(Math.max(0, at - 3), at).findLast(isOther) ?? sentencesIn(levels[block] ? '' : blocks[block - 1] ?? '').at(-1) ?? '',
    after: behind.length < BESIDE ? [...behind, ...nextOf(block + 1, BESIDE)] : behind
  };
}

/** The sentences that say something about the discount of a group without a price, so that one may say there is none. */
const MAY_DENY = /\b(?:not|no|never|cannot|unable)\b|n['’]t\b/i;
const deniedOn = (sentences) => new Set(groupsWithout(sentences.filter((text) => text.length <= MOST.said && MAY_DENY.test(text) && /discount|offer|deal|pricing|rate/i.test(text)).slice(0, 60).map(shapeOf)));

/** 'Free for everyone on Thursdays' is so on one day of the week alone. */
const ON_ONE_DAY = /\b(?:community|family|free|open) (?:day|night|sunday|saturday)\b|\b(?:first|second|third|fourth|last) (?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:mon|tues|wednes|thurs|fri|satur|sun)days\b/i;
const FREE_FOR_ALL = /\b(?:free|no charge) (?:for|to) (?:(?:everyone|everybody)(?! (?:on|from|between|after|before|during|every|each|the (?:first|last|second|third))\b)|all(?: (?:visitors|guests|ages|people|users))?[.!]?$)|\b(?:admission|entry|entrance) is (?:always )?free[.!]?$/i;

/** What is free for everybody at many places that charge for the rest. */
const IS_ASIDE = /\b(?:parking|shipping|delivery|wi-?fi|returns?|samples?|consultations?|trials?|quotes?|estimates?|downloads?|app)\b/i;
/** True when a sentence says that the same thing costs nobody anything. Free parking makes no ticket free. */
const isFreeAnyway = (text, said) => FREE_FOR_ALL.test(text) && !ON_ONE_DAY.test(text) && (!IS_ASIDE.test(text) || IS_ASIDE.test(said));

/**
 * The offers of one page.
 * @param {{ seen: import('./html.mjs').Seen, link: string }} page
 * @param {{ us: import('./giver.mjs').Us, home: import('./html.mjs').Seen, onHome: Set<string>, today?: string, plans: import('./lists.mjs').Entry[], own: Set<string> }} about
 *   `home` is the front page, and `onHome` are its sentences. `plans` are what the lists of all pages name with a price.
 */
function offersOn({ seen, link }, { us: company, home, onHome, today, plans, own }) {
  if (isAboutJobs(seen, link) || isBadPage(seen, today)) return [];
  let us = company;
  const places = placesOf(seen);
  const sentences = [...places.keys()];
  const without = deniedOn(sentences);
  const headlines = headlinesIn(seen, link);
  const isTold = isStory(seen, link);
  // What everybody has for nothing is no lower price for a group.
  const freeForAll = sentences.filter((text) => isFreeAnyway(text, text));
  const placeOf = ({ said, place }) => place ?? places.get(said);
  const mayStand = (offer) => {
    const { said } = offer;
    if (!/\d/.test(said) && freeForAll.some((text) => isFreeAnyway(text, said))) return false;
    const place = placeOf(offer);
    const isHeadline = headlines.some((words) => words.includes(said.slice(0, 100)) || (said.length > 30 && said.includes(words)));
    return isOurOffer(offer.told ?? said, us, isTold || isHeadline, place && headingAbove(seen, place.block)) && (!place || !isTakenBack(seen, withNeighbours(seen, place), today, offer.groups));
  };
  const ofPage = groupsOfPage(seen);
  const proven = (offer) => {
    const place = placeOf(offer);
    const some = withProof(offer, { seen, place: place && withNeighbours(seen, place), ofPage, plans, names: us.names, own });
    return some ? [some] : [];
  };
  // A page about a group says it best, so it goes before a front page that says the same.
  const isAbout = /student|military|veteran|teacher|educat|senior|discount|college/i.test(new URL(link).pathname) ? 3 : 0;
  const found = tellingOf(sentences).flatMap((said) => {
    const offer = offerIn(said, today, us.names);
    return offer ? [offer] : [];
  });
  found.push(...offersUnderHeading(seen, onHome, today), ...offersInLists(seen, { names: us.names, today, plans }), ...offersTogether(seen, { names: us.names, today, plans }), ...offersOfProgram(seen, { names: us.names, today }), ...offersOfNamed(seen, { names: us.names, today }));
  if (!found.length) return [];
  us = { ...company, page: wordsOfPage(seen, home) };
  // At a place for students, what is free there is no lower price for them.
  const isTheirs = (offer, group) => own.has(group) && !isSavingInNumbers(offer.said) && !offer.plain.some((one) => one.group === group);
  const all = found.map((offer) => ({ ...offer, groups: offer.groups.filter((group) => !without.has(group) && !isTheirs(offer, group)) })).filter((offer) => offer.groups.length && mayStand(offer)).flatMap(proven);
  const terms = all.length ? termsIn(sentences, today).filter(({ text }) => !isTakenBack(seen, withNeighbours(seen, places.get(text)), today)) : [];
  return all.map((offer) => ({ ...offer, score: offer.score + isAbout + (offer.groups.some((group) => PATH_OF[group].test(new URL(link).pathname)) ? 1 : 0), link, terms }));
}

/**
 * One offer for each group: the clearest sentence of all pages, or the bigger percentage when two pages name different
 * ones. A sentence that is the best for several groups is one offer with all of them.
 * @param {{ url: string, asked: string, seen: import('./html.mjs').Seen }[]} pages  The front page first. `asked` is
 *   the address a page was asked at, `url` where it ended.
 * @param {string} site
 * @param {string} [name]  What was asked for. A company sells many things, so a sentence about this one goes first.
 * @param {string} [today]  Like '2027-01-01'.
 */
export function offersFrom(pages, site, name = '', today) {
  const us = usFrom(site, name, pages[0].seen);
  const wanted = lettersOf(name);
  const isAsked = (said) => wanted.length > 3 && !site.startsWith(`${wanted}.`) && lettersOf(said).includes(wanted);
  // Some sites send on to an address too long to show. The one that was asked leads to the same page.
  const linked = pages.map(({ url, asked, seen }) => ({ seen, link: [url, asked].find((one) => isOwnLink(one, site)) })).filter(({ link }) => link);
  const onHome = new Set(pages[0].seen.blocks.flatMap(sentencesIn));
  const own = ownGroupsOf(pages[0].seen, site, name);
  const plans = plansOn(pages.map(({ seen }) => seen));
  const all = linked.flatMap((page) => offersOn(page, { us, home: pages[0].seen, onHome, today, plans, own }))
    .map((offer) => ({ ...offer, isAsked: isAsked(offer.said), score: offer.score + (isAsked(offer.said) ? 8 : 0) }))
    .sort((one, other) => other.score - one.score);
  const best = new Map([...new Set(all.flatMap(({ groups }) => groups))].map((group) => [group, bestOf(all.filter(({ groups }) => groups.includes(group)), us.names)]));
  const offers = [];
  for (const offer of all) {
    const groups = offer.groups.filter((group) => best.get(group) === offer);
    if (!groups.length || offers.length === MOST.offers) continue;
    const terms = termsFor(offer.terms, offer);
    // A sentence for more groups than one offer may have is two offers.
    for (let from = 0; from < groups.length && offers.length < MOST.offers; from += MOST.groups) offers.push({ groups: groups.slice(from, from + MOST.groups), said: offer.said, ...(terms && { terms }), link: offer.link });
  }
  return offers;
}
