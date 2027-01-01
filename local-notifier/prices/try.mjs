/**
 * Tries the price check by hand from this computer: the real function, the real pages of the company.
 *
 *   node local-notifier/prices/try.mjs "Spotify"
 *
 * Every run asks up to 14 pages of somebody else's website, so it is part of no test. Do not run it in a loop.
 */
import handler from '../../api/price-check.js';

const name = process.argv[2];
if (!name) {
  console.log('Say which company: node local-notifier/prices/try.mjs "Spotify"');
  process.exit(1);
}

const began = Date.now();
const res = {
  setHeader: () => {},
  status: (status) => {
    console.log(`${status} after ${((Date.now() - began) / 1000).toFixed(1)} s`);
    return res;
  },
  json: (answer) => { console.log(JSON.stringify(answer, null, 2)); }
};
await handler({ method: 'POST', headers: {}, body: { name } }, res);
