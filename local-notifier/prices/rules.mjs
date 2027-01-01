/**
 * The rules a site gives to programs in its robots.txt, read the way search engines read them:
 * the lines stand in groups, each under one or more names of programs. A group for our own name counts alone,
 * otherwise the groups for everybody ('*') count. In an address a star stands for anything and a dollar sign for the end.
 * Of two rules that fit, the longer one wins, and 'allow' wins when both are equally long.
 */

/** Our name as sites see it, without the version behind it. */
export const CLIENT = 'price-page-check';

/** One way of writing for the same address: '%7e' is '~', and letters outside of English are written as codes. */
function spell(path) {
  return path
    .replace(/%([0-9a-f]{2})/gi, (code, hex) => {
      const letter = String.fromCharCode(parseInt(hex, 16));
      return /[a-z0-9._~-]/i.test(letter) ? letter : code.toUpperCase();
    })
    .replace(/[^\0-\x7f]+/g, (letters) => encodeURIComponent(letters.toWellFormed()));
}

/** True when an address begins with what the rule says. It walks once through the address, however many stars there are. */
function fits(rule, path) {
  const toEnd = rule.endsWith('$');
  const parts = (toEnd ? rule.slice(0, -1) : rule).split('*');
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
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const [, key, value] = /^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i.exec(line.split('#')[0]) ?? [];
    const kind = key?.toLowerCase();
    if (kind === 'user-agent') {
      if (!open || open.rules.length || open.isClosed) groups.push(open = { names: [], rules: [], isClosed: false });
      open.names.push(value.startsWith('*') ? '*' : /^[a-z_-]*/i.exec(value)[0].toLowerCase());
    } else if (open && (kind === 'allow' || kind === 'disallow')) {
      // 'Disallow:' with nothing behind it forbids nothing, but the group has begun and the next name opens a new one.
      if (value) open.rules.push({ allows: kind === 'allow', rule: spell(value) });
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
  const rules = (ours.length ? ours : isFor('*')).flatMap((group) => group.rules);
  return (url) => {
    const { pathname, search } = new URL(url);
    if (pathname === '/robots.txt') return true;
    const path = spell(pathname + search);
    const [first] = rules.filter(({ rule }) => fits(rule, path))
      .sort((one, other) => other.rule.length - one.rule.length || Number(other.allows) - Number(one.allows));
    return !first || first.allows;
  };
}

/**
 * The same from what the site answered when it was asked for its rules. A site without rules forbids nothing. One that
 * is in trouble or did not answer may have rules we cannot see, so nothing is asked there.
 * @param {import('./look.mjs').Page} page
 * @returns {(url: string) => boolean}
 */
export function rulesFrom({ status, text, cut }) {
  // Of a file that was cut off, the last line may be half a rule.
  if (status >= 200 && status < 300) return readRules(cut ? text.slice(0, Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r'), 0)) : text);
  const isUnknown = status === 0 || status === 429 || status >= 500;
  return () => !isUnknown;
}
