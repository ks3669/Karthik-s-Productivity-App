/**
 * The rules a site gives to programs in its robots.txt, read the way search engines read them:
 * the lines stand in groups, each under one or more names of programs. A group for our own name counts alone,
 * otherwise the groups for everybody ('*') count. In an address a star stands for anything and a dollar sign for the end.
 * Of two rules that fit, the longer one wins, and 'allow' wins when both are equally long.
 */

/** Our name as sites see it, without the version behind it. */
export const CLIENT = 'price-page-check';

/**
 * Anybody can write such a file, also one that is made to keep the server busy. So only its first part is read, as much
 * as the standard for these files (RFC 9309) asks for at least. The longest of 122 real files had 17,000 letters and
 * 531 rules, and a rule at most five stars. Each star cuts a rule in two parts, and every part is held against every
 * address. Where there are far more parts than that, they cannot be checked in time, and nothing is asked there.
 */
const MOST_LETTERS = 500_000;
const MOST_PARTS = 5_000;

/** One way of writing for the same address: '%7e' is '~', and letters outside of English are written as codes. */
function spell(path) {
  return path
    .replace(/%([0-9a-f]{2})/gi, (code, hex) => {
      const letter = String.fromCharCode(parseInt(hex, 16));
      return /[a-z0-9._~-]/i.test(letter) ? letter : code.toUpperCase();
    })
    .replace(/[^\0-\x7f]+/g, (letters) => encodeURIComponent(letters.toWellFormed()));
}

/** True for the address of the rules themselves, and for nothing that only looks like it: '/robots.txt?a' is another page. */
export const isRulesFile = (url) => {
  const { pathname, search, href } = new URL(url);
  return pathname === '/robots.txt' && !search && !href.split('#')[0].endsWith('?');
};

/** A rule cut at its stars, so that this is done once and not again for every address. */
function partsOf(rule) {
  const toEnd = rule.endsWith('$');
  return { toEnd, parts: (toEnd ? rule.slice(0, -1) : rule).replace(/\*{2,}/g, '*').split('*') };
}

/** True when an address begins with what the rule says. It walks once through the address, however many stars there are. */
function fits({ toEnd, parts }, path) {
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  if (parts.length === 1) return !toEnd || at === path.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts.at(-1);
  return toEnd ? path.length - last.length >= at && path.endsWith(last) : path.indexOf(last, at) >= 0;
}

/** The groups of a robots.txt: for whom, and what. Lines that are neither, like 'Sitemap', change nothing. */
function groupsIn(text) {
  const groups = [];
  let open = null;
  for (const line of text.replace(/^(?:\uFEFF|\u00EF\u00BB\u00BF)+/, '').split(/\r\n?|\n/)) {
    const rule = line.split('#', 1)[0];
    const colon = rule.indexOf(':');
    const kind = colon < 0 ? '' : rule.slice(0, colon).trim().toLowerCase();
    const value = rule.slice(colon + 1).trim();
    // Some write the name of the line without its stroke. It is clear what they want.
    if (/^user[ -]?agents?$/.test(kind)) {
      if (!open || open.rules.length || open.isClosed) groups.push(open = { names: [], rules: [], isClosed: false });
      open.names.push(value.startsWith('*') ? '*' : /^[a-z_-]*/i.exec(value)[0].toLowerCase());
    } else if (open && (kind === 'allow' || kind === 'disallow')) {
      // 'Disallow:' with nothing behind it forbids nothing, but the group has begun and the next name opens a new one.
      // Some leave out the stroke at the front, and mean the same.
      if (value) open.rules.push({ allows: kind === 'allow', rule: spell(/^[/*]/.test(value) ? value : `/${value}`) });
      else open.isClosed = true;
    }
  }
  return groups;
}

/**
 * Reads a robots.txt and gives a function that says whether an address of that site may be asked.
 * @param {string} text
 * @returns {(url: string) => boolean}
 */
export function readRules(text) {
  const groups = groupsIn(text);
  const isFor = (name) => groups.filter(({ names }) => names.includes(name));
  const ours = isFor(CLIENT);
  const all = (ours.length ? ours : isFor('*')).flatMap((group) => group.rules);
  if (all.reduce((sum, { rule }) => sum + rule.split('*').length, 0) > MOST_PARTS) return isRulesFile;
  // The longest first, and of two that are equally long the one that allows: so the first that fits decides.
  const rules = all.toSorted((one, other) => other.rule.length - one.rule.length || Number(other.allows) - Number(one.allows))
    .map(({ allows, rule }) => ({ allows, ...partsOf(rule) }));
  const known = new Map();
  const mayRead = (url) => {
    if (isRulesFile(url)) return true;
    const { pathname, search } = new URL(url);
    const path = spell(pathname + search);
    return rules.find((rule) => fits(rule, path))?.allows ?? true;
  };
  return (url) => {
    if (!known.has(url)) known.set(url, mayRead(url));
    return known.get(url);
  };
}

/**
 * The same from what the site answered when it was asked for its rules. A site without rules forbids nothing. One that
 * is in trouble or did not answer may have rules we cannot see, so nothing is asked there.
 * @param {import('./look.mjs').Page} page
 * @returns {(url: string) => boolean}
 */
export function rulesFrom({ status, text, cut }) {
  if (status >= 200 && status < 300) {
    const first = text.slice(0, MOST_LETTERS);
    // Of a file that was cut off, the last line may be half a rule.
    return readRules(cut || text.length > MOST_LETTERS ? first.slice(0, Math.max(first.lastIndexOf('\n'), first.lastIndexOf('\r'), 0)) : first);
  }
  const isUnknown = status === 0 || status === 429 || status >= 500;
  return () => !isUnknown;
}
