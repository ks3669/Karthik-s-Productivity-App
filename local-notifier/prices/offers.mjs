import { MOST, isOwnLink } from './answer.mjs';
import { offerIn, sentencesIn, tellingOf, termsFor } from './sentences.mjs';

/**
 * The offers of one page.
 * @param {import('./html.mjs').Seen} seen
 * @param {string} link
 */
function offersOn(seen, link) {
  const sentences = [...new Set(seen.blocks.flatMap(sentencesIn))];
  // A page about a group says it best, so it goes before a front page that says the same.
  const isAbout = /student|military|veteran|teacher|educat|senior|discount|college/i.test(new URL(link).pathname) ? 3 : 0;
  return tellingOf(sentences).map(offerIn).filter(Boolean).map((offer) => ({ ...offer, score: offer.score + isAbout, link, sentences }));
}

/**
 * One offer for each group: the clearest sentence of all pages. A sentence that is the best for several groups is one
 * offer with all of them.
 * @param {{ url: string, seen: import('./html.mjs').Seen }[]} pages
 * @param {string} site
 */
export function offersFrom(pages, site) {
  const all = pages.filter(({ url }) => isOwnLink(url, site)).flatMap(({ url, seen }) => offersOn(seen, url))
    .sort((one, other) => other.score - one.score);
  const offers = [];
  const has = new Set();
  for (const offer of all) {
    const groups = offer.groups.filter((group) => !has.has(group));
    if (!groups.length || offers.length === MOST.offers) continue;
    groups.forEach((group) => has.add(group));
    const terms = termsFor(offer.sentences, offer);
    offers.push({ groups, said: offer.said, ...(terms && { terms }), link: offer.link });
  }
  return offers;
}
