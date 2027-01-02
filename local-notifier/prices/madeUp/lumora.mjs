import { lookFor } from '../look.mjs';
import { makeWeb } from './web.mjs';

/** The made-up company Lumora, for tests that look at single sentences. The day is the first of January 2027. */
export const TODAY = '2027-01-01';
export const SITE = 'https://lumora.example';
export const MENU = '<p>Home, about us, find a shop near you, help and contact, our stories, buy a gift card</p>';
export const page = (title, body) => ({ text: `<!doctype html><html><head><title>${title}</title></head><body>${MENU}${body}</body></html>` });

/** What is shown of a company with these pages beside its front page. `today: null` gives no day at all. */
export async function offersOf(pages, { home = '<h1>Lumora</h1>', today = TODAY, front = 'Lumora' } = {}) {
  const places = { [`${SITE}/robots.txt`]: { text: 'User-agent: *\nDisallow:' }, [`${SITE}/`]: page(front, home) };
  for (const [path, body] of Object.entries(pages)) places[`${SITE}${path}`] = typeof body === 'string' ? page('Lumora | Prices', body) : body;
  const { offers = [] } = await lookFor({ site: 'lumora.example' }, { get: makeWeb(places).get, today: today ?? undefined });
  return offers;
}
/** The sentences that are shown of a page with this on it. */
export const saidOn = async (body, more) => (await offersOf({ '/student': `<h1>Info</h1>${body}` }, more)).map(({ said }) => said);
/** True when one sentence, alone on a page, is shown. */
export const shows = async (sentence, more) => (await saidOn(`<p>${sentence}</p>`, more)).length > 0;
