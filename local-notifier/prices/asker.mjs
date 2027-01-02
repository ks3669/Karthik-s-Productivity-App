import { isRulesFile, rulesFrom } from './rules.mjs';

/** One look asks at most this often, counted over everything: rules and pages. */
export const MOST_CALLS = 12;

const NOTHING = { status: 0, url: '', type: '', text: '', cut: false, forbidden: false };
const isWeb = (url) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);

/**
 * Asks for pages on behalf of one look. It counts every call, and it knows the rules of each host it has met.
 * @param {import('./look.mjs').Get} get
 */
export function makeAsker(get, most = MOST_CALLS) {
  let asked = 0;
  const hosts = new Map();
  /** The hosts whose rules have arrived. */
  const settled = new Set();

  async function ask(url, mayFollow = async (to) => (await rulesOf(to)).mayRead(to)) {
    if (asked >= most) return { ...NOTHING, url };
    asked += 1;
    // A site that sends on to an address where we have just been goes round in a circle. That is no answer, and no refusal.
    const been = new Set([url]);
    let isCircle = false;
    const mayGoOn = (to) => {
      isCircle = been.has(to);
      been.add(to);
      return !isCircle && mayFollow(to);
    };
    const { status, url: end, type, text, cut, forbidden } = await get(url, { mayFollow: mayGoOn });
    return { status: Number(status) || 0, url: isWeb(end) ? end : url, type: String(type ?? ''), text: String(text ?? ''), cut: cut === true, forbidden: forbidden === true && !isCircle };
  }

  /**
   * Whether the question for the rules of `host` may be sent on. On the same host it may, wherever that leads: the
   * standard (RFC 9309) says so, and it is that host's own answer. To the rules of another host it may as well, when it
   * is exactly their address: what stands at '/robots.txt?a' is not what that host tells programs. To any
   * other page of another host only when the rules of that one allow it, and they are read first. `isFar` is true when
   * this is already the second host in a row. Then nothing more is asked, and rules that are still on their way are not
   * waited for: two hosts that send on to each other would wait for ever.
   */
  const mayFollowForRules = (host, isFar) => async (to) => {
    const next = new URL(to);
    if (isRulesFile(to) || next.host === host) return true;
    if (isFar || (hosts.has(next.host) && !settled.has(next.host))) return false;
    return (await rulesOf(to, true)).mayRead(to);
  };

  /** What the host of an address answered about its rules, and the address where that answer stood. Asked once for each host. */
  function rulesOf(url, isFar = false) {
    const { host } = new URL(url);
    if (!hosts.has(host)) {
      hosts.set(host, ask(`https://${host}/robots.txt`, mayFollowForRules(host, isFar)).then((page) => {
        const rules = { isThere: page.status !== 0, mayRead: rulesFrom(page), end: page.url };
        // 'name.com' often sends on to 'www.name.com', for its rules as well. Then those are known already.
        const end = new URL(page.url);
        if (end.host !== host && isRulesFile(page.url) && !hosts.has(end.host)) {
          hosts.set(end.host, Promise.resolve(rules));
          settled.add(end.host);
        }
        settled.add(host);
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
