import { lookFor } from '../look.mjs';
import { page, TODAY } from './lumora.mjs';
import { makeWeb } from './web.mjs';

/** Small pieces of made-up pages, so that a test shows what stands on a page and not how it is written. */
export const h = (level, text) => `<h${level}>${text}</h${level}>`;
export const p = (...texts) => texts.map((text) => `<p>${text}</p>`).join('');
export const list = (...rows) => `<ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`;
export const table = (...rows) => `<table>${rows.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table>`;

/**
 * What is shown of one page of Lumora, as 'students: Students $5'. A page that is never read would show nothing as
 * well, and a test for 'not shown' would pass for no reason. So that is an error here.
 */
export async function shownOn(body, { title = 'Visit', front = 'Lumora', home = h(1, front), host = 'lumora.example', today = TODAY } = {}) {
  const site = `https://${host}`;
  const web = makeWeb({ [`${site}/robots.txt`]: { text: 'User-agent: *\nDisallow:' }, [`${site}/`]: page(front, `${home}<a href="/offers">Offers</a>`), [`${site}/offers`]: page(`${title} | ${front}`, body) });
  const { offers = [] } = await lookFor({ site: host }, { get: web.get, today });
  if (!web.asked.includes(`${site}/offers`)) throw new Error('The page was never read.');
  return offers.map(({ groups, said }) => `${groups.join(', ')}: ${said}`).sort();
}
