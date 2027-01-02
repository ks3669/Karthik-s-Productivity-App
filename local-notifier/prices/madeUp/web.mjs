import { readFileSync } from 'node:fs';

const file = (name) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

/**
 * A small made-up internet. No company, page or price in it is real.
 * @param {Record<string, { page?: string, text?: string, status?: number, to?: string, type?: string }>} places
 *   What stands at each address: a file beside this one or a text. `to` sends on to another address.
 *   A host that is named nowhere does not exist, and everything else on a host that is named is a 404.
 */
export function makeWeb(places) {
  const asked = [];
  const reached = [];
  const hosts = new Set(Object.keys(places).map((url) => new URL(url).host));
  const answer = (url) => {
    const place = places[url];
    if (!place) return { status: hosts.has(new URL(url).host) ? 404 : 0, url, type: '', text: '' };
    const text = place.page ? file(place.page) : place.text ?? '';
    return { status: place.status ?? 200, url, type: place.type ?? (url.endsWith('/robots.txt') ? 'text/plain' : 'text/html; charset=utf-8'), text };
  };
  return {
    /** Every address that was asked for, and every one that was really reached, also those that a site sent on to. */
    asked, reached,
    /** Like the real one: it follows nobody before `mayFollow` has said yes, and without it follows nobody at all. */
    get: async (url, { mayFollow } = {}) => {
      asked.push(url);
      let at = url;
      reached.push(at);
      for (let hops = 0; places[at]?.to; hops++) {
        const { to } = places[at];
        if (hops === 5 || !mayFollow) return { status: 0, url: at, type: '', text: '' };
        if (!(await mayFollow(to))) return { status: 0, url: to, type: '', text: '', forbidden: true };
        at = to;
        reached.push(at);
      }
      return answer(at);
    }
  };
}
