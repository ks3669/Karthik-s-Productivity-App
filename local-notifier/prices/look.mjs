/**
 * Looks at a company's own pages for a lower price for a group of people, like students.
 * A plain program: it finds the company's website, picks a few pages about prices and reads their sentences.
 * No model, nothing saved, nothing written to a log.
 *
 * @typedef {{ status: number, url: string, type: string, text: string }} Page
 *   What one address gave. `status` 0 means no answer: the address was refused, or nothing came in time.
 *   `url` is where it ended after being sent on. `type` is the kind of content in small letters, like 'text/html'.
 * @typedef {(url: string) => Promise<Page>} Get  Asks one address. It never throws.
 *
 * @param {{ name?: string, site?: string }} ask  What `isAsk` in `answer.mjs` takes.
 * @param {{ get: Get }} tools  How pages are asked for. The server gives the real one, tests give saved pages.
 * @returns {Promise<object>}  What `isLooked` in `answer.mjs` takes. The server adds the moment it was read.
 */
export async function lookFor(ask, { get }) {
  // A stand-in until the reader is written: it asks nothing and finds nothing.
  return ask && get ? { state: 'no-site' } : { state: 'no-site' };
}
