import { MOST, isOwnLink } from './answer.mjs';
import { offersUnderHeading } from './about.mjs';
import { bestOf } from './bigger.mjs';
import { lettersOf } from './names.mjs';
import { offerIn, rowsIn, sentencesIn, tellingOf, termsFor } from './sentences.mjs';

/**
 * The offers of one page.
 * @param {import('./html.mjs').Seen} seen
 * @param {string} link
 * @param {Set<string>} onHome  The sentences of the front page.
 */
function offersOn(seen, link, onHome) {
  const sentences = [...new Set([...seen.blocks.flatMap(sentencesIn), ...rowsIn(seen.blocks)])];
  // A page about a group says it best, so it goes before a front page that says the same.
  const isAbout = /student|military|veteran|teacher|educat|senior|discount|college/i.test(new URL(link).pathname) ? 3 : 0;
  return [...tellingOf(sentences).map(offerIn).filter(Boolean), ...offersUnderHeading(seen, onHome)].map((offer) => ({ ...offer, score: offer.score + isAbout, link, sentences }));
}

/**
 * One offer for each group: the clearest sentence of all pages, or the bigger percentage when two pages name different
 * ones. A sentence that is the best for several groups is one offer with all of them.
 * @param {{ url: string, asked: string, seen: import('./html.mjs').Seen }[]} pages  The front page first. `asked` is
 *   the address a page was asked at, `url` where it ended.
 * @param {string} site
 * @param {string} [name]  What was asked for. A company sells many things, so a sentence about this one goes first.
 */
export function offersFrom(pages, site, name = '') {
  const wanted = lettersOf(name);
  const isAsked = (said) => wanted.length > 3 && !site.startsWith(`${wanted}.`) && lettersOf(said).includes(wanted);
  // Some sites send on to an address too long to show. The one that was asked leads to the same page.
  const linked = pages.map(({ url, asked, seen }) => ({ seen, link: [url, asked].find((one) => isOwnLink(one, site)) })).filter(({ link }) => link);
  const onHome = new Set(pages[0].seen.blocks.flatMap(sentencesIn));
  const all = linked.flatMap(({ link, seen }) => offersOn(seen, link, onHome))
    .map((offer) => ({ ...offer, isAsked: isAsked(offer.said), score: offer.score + (isAsked(offer.said) ? 8 : 0) }))
    .sort((one, other) => other.score - one.score);
  const best = new Map([...new Set(all.flatMap(({ groups }) => groups))].map((group) => [group, bestOf(all.filter(({ groups }) => groups.includes(group)))]));
  const offers = [];
  for (const offer of all) {
    const groups = offer.groups.filter((group) => best.get(group) === offer);
    if (!groups.length || offers.length === MOST.offers) continue;
    const terms = termsFor(offer.sentences, offer);
    offers.push({ groups, said: offer.said, ...(terms && { terms }), link: offer.link });
  }
  return offers;
}
