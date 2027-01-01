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
  const hosts = new Set(Object.keys(places).map((url) => new URL(url).host));
  const answer = (url) => {
    const place = places[url];
    if (place?.to) return answer(place.to);
    if (!place) return { status: hosts.has(new URL(url).host) ? 404 : 0, url, type: '', text: '' };
    const text = place.page ? file(place.page) : place.text ?? '';
    return { status: place.status ?? 200, url, type: place.type ?? (url.endsWith('/robots.txt') ? 'text/plain' : 'text/html; charset=utf-8'), text };
  };
  return {
    asked,
    get: async (url) => {
      asked.push(url);
      return answer(url);
    },
    /** Where an address leads in the end. */
    endOf: (url) => answer(url).url
  };
}

/** What the open company list answers about one name: entries with their websites. */
export function makeList(name, entries) {
  const api = 'https://www.wikidata.org/w/api.php?format=json';
  const json = (data) => ({ text: JSON.stringify(data), type: 'application/json' });
  return {
    [`${api}&action=wbsearchentities&language=en&uselang=en&type=item&limit=7&search=${encodeURIComponent(name)}`]:
      json({ search: entries.map(({ id, label, description, aliases }) => ({ id, label, description, aliases })) }),
    ...Object.fromEntries(entries.map(({ id, sites = [] }) => [`${api}&action=wbgetclaims&property=P856&entity=${id}`, json({
      claims: sites.length ? { P856: sites.map((site) => ({ rank: 'normal', mainsnak: { datavalue: { value: site.url ?? site } }, ...site.more })) } : {}
    })]))
  };
}
