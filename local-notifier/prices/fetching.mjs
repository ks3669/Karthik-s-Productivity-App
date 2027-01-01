/**
 * Asks pages of the open internet for the look at price pages, and never an address inside a network.
 *
 * @returns {import('./look.mjs').Get}  Asks one address. It never throws: no answer is `status` 0.
 */
export function makeGet() {
  // A stand-in until the real one is written: nothing is asked.
  return async (url) => ({ status: 0, url, type: '', text: '' });
}
