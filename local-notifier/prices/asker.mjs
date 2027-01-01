import { rulesFrom } from './rules.mjs';

/** One look asks at most this often, counted over everything: rules and pages. */
export const MOST_CALLS = 12;

const NOTHING = { status: 0, url: '', type: '', text: '', cut: false };

/**
 * Asks for pages on behalf of one look. It counts every call, and it knows the rules of each host it has met.
 * @param {import('./look.mjs').Get} get
 */
export function makeAsker(get, most = MOST_CALLS) {
  let asked = 0;
  const hosts = new Map();

  async function ask(url) {
    if (asked >= most) return { ...NOTHING, url };
    asked += 1;
    try {
      const { status, url: end, type, text, cut } = await get(url);
      return { status: Number(status) || 0, url: URL.canParse(end) ? end : url, type: String(type ?? ''), text: String(text ?? ''), cut: cut === true };
    } catch {
      return { ...NOTHING, url };
    }
  }

  /** What the host of an address answered about its rules, and the address where that answer stood. Asked once for each host. */
  function rulesOf(url) {
    const { host } = new URL(url);
    if (!hosts.has(host)) {
      hosts.set(host, ask(`https://${host}/robots.txt`).then((page) => {
        const rules = { isThere: page.status !== 0, mayRead: rulesFrom(page), end: page.url };
        // 'name.com' often sends on to 'www.name.com', for its rules as well. Then those are known already.
        const end = new URL(page.url);
        if (end.host !== host && end.pathname === '/robots.txt' && !hosts.has(end.host)) hosts.set(end.host, Promise.resolve(rules));
        return rules;
      }));
    }
    return hosts.get(host);
  }

  return {
    ask,
    rulesOf,
    /** True when the rules of that host are known, so that asking for them costs nothing. */
    knows: (url) => hosts.has(new URL(url).host),
    left: () => most - asked
  };
}
