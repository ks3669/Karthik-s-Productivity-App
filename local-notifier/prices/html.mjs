/**
 * Reads the source of a web page into what a person sees of it: pieces of text, links, and the names it gives itself.
 * It walks through the source once from the front to the end, so that no page, however odd, can keep it busy for long.
 *
 * @typedef {{ href: string, words: string }} Link
 * @typedef {{ list: number, row: number, cell: number }} Place
 * @typedef {{ title: string, names: string[], links: Link[], blocks: string[], levels: number[], struck: Map<number, string>, rows: (Place | null)[], head: { from: number, to: number } | null, kinds: string[] }} Seen
 *   `names` is what the page says it is called, beside its title. A block is the text of one paragraph, heading or
 *   button; a line break inside of it is '\n'. `levels` has a number for each block: 1 to 6 for a heading of that size,
 *   7 for a question or a term that opens what follows, and 0 for plain text. `struck` has what is struck out in or
 *   right before a block, like an old price. `rows` has for each block its place in a list or a table, or null: the
 *   number of that list, the number of the row, and the number of the cell. `head` says which blocks are the first
 *   main heading. `kinds` is what the page says it is to search engines, like 'NewsArticle'.
 */

/**
 * Anybody can own a website and have it looked at, so a page may be made to keep the server busy. These are the most
 * that is read of one page. Each is about twice what the fullest of 384 real pages had, so no honest page is cut by them.
 */
const MOST_READ = { letters: 1_600_000, tags: 45_000, links: 2_000, blocks: 3_200, block: 10_000, text: 125_000, title: 300, name: 120, names: 20, href: 2_000, tag: 8_000 };

/** What nobody reads on the page. Everything up to its end is left out. */
const UNSEEN = new Set(['script', 'style', 'noscript', 'svg', 'textarea', 'iframe', 'select', 'object', 'video', 'audio', 'canvas', 'math', 'pre']);
/** What is not shown, or struck out because it is no longer so. Other parts can stand in it, so its end is counted. */
const NOT_SHOWN = new Set(['template', 'datalist', 'del', 's', 'strike']);
const STRUCK = new Set(['del', 's', 'strike']);
/** These have no end, so nothing stands in them. */
const EMPTY = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
/** Their end may be missing in the source. It is where the next one begins, unless that one stands in a list or a table of its own. */
const MAY_STAY_OPEN = new Set(['li', 'dt', 'dd', 'tr', 'td', 'th', 'option']);
const HOLDS_MORE = new Set(['ul', 'ol', 'dl', 'table', 'menu']);
/** What begins a new row in one of them, and what begins a new cell. A term and what is said about it are one row. */
const ROW = new Set(['li', 'tr', 'dt']);
const CELL = new Set(['td', 'th', 'dd']);
/** No table of a price list is wider. */
const MOST_CELLS = 40;
/** So many lists inside of each other are told apart. */
const MOST_DEEP = 50;
/** The end of one of these leaves everything open that stands in it. */
const ENDS_NOTHING = new Set(['form', 'body', 'html']);
/** What stands inside of a sentence. Everything else begins a new piece of text. */
const INLINE = new Set(['a', 'abbr', 'acronym', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins', 'kbd',
  'label', 'mark', 'nobr', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'wbr']);

const SIGNS = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', zwnj: '', zwj: '', shy: '',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', minus: '−', hellip: '…', bull: '•', middot: '·',
  reg: '®', trade: '™', copy: '©', cent: '¢', pound: '£', euro: '€', yen: '¥', times: '×', dagger: '†', Dagger: '‡',
  frac12: '½', frac14: '¼', eacute: 'é', egrave: 'è', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', dollar: '$', percnt: '%',
  num: '#', ast: '*', plus: '+', lpar: '(', rpar: ')', comma: ',', period: '.', colon: ':', excl: '!', quest: '?', sol: '/'
};

const fromCode = (code) => (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '');

/** '&amp;' and the like as the signs they stand for. */
export const decode = (text) => text.replace(/&(?:#x([0-9a-f]{1,8})|#(\d{1,8})|([a-z]{2,8}\d{0,2}));?/gi, (whole, hex, number, name) => {
  if (hex) return fromCode(parseInt(hex, 16));
  if (number) return fromCode(Number(number));
  return Object.hasOwn(SIGNS, name) ? SIGNS[name] : whole;
});

/** Spaces of every kind as one plain space, and signs that nobody can see taken out. */
export const tidy = (text) => text.replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '').replace(/\s+/g, ' ').trim();

/** Where a tag ends. A '>' inside of quotes does not end it. */
function endOfTag(html, from) {
  let isValue = false;
  for (let at = from; at < html.length; at++) {
    const sign = html[at];
    if (sign === '>') return at;
    if (isValue && (sign === '"' || sign === "'")) {
      at = html.indexOf(sign, at + 1);
      if (at < 0) return html.length;
    }
    // Spaces may stand between the '=' and the quote.
    if (sign === '=') isValue = true;
    else if (sign > ' ') isValue = false;
  }
  return html.length;
}

function attributesIn(tag) {
  const all = {};
  for (const [, name, double, single, bare] of tag.slice(0, MOST_READ.tag).matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    all[name.toLowerCase()] ??= decode(double ?? single ?? bare ?? '');
  }
  return all;
}

const ORGANISATION = /(?:Organization|Corporation|Business|Store|Restaurant|Club|Gym|Location|Airline|WebSite|Brand|Service)$/;

/** The names of the business itself in the data that a page carries for search engines, and what kind of page it says it is. */
function inData(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { names: [], kinds: [] };
  }
  const top = [data].flat().flatMap((one) => [one, one?.['@graph'] ?? []].flat());
  const named = [...top, ...top.map((one) => one?.publisher)].flat()
    .filter((one) => one && typeof one === 'object' && [one['@type']].flat().some((type) => ORGANISATION.test(type)));
  return {
    names: named.flatMap((one) => [one.name, one.alternateName].flat()).filter((name) => typeof name === 'string').map((name) => tidy(decode(name))),
    kinds: top.flatMap((one) => one?.['@type'] ?? []).filter((kind) => typeof kind === 'string')
  };
}

/**
 * Some pages write a line twice, once for the eye and once for a program that reads aloud. What people see comes last,
 * and only that is kept: 'Save 50%. Has footnote 1Save 50%.¹' becomes 'Save 50%.¹'.
 */
function onlyOnce(text) {
  const again = text.length > 30 ? text.indexOf(text.slice(0, 15), 15) : -1;
  if (again < 0) return text;
  const second = text.slice(again);
  // A last sign or two can differ: the number of a footnote.
  return second.length >= text.length / 3 && text.startsWith(second.slice(0, -2)) ? second : text;
}

/** Stands where nobody can tell what a number is: '5' and '10' side by side can be '510', and a raised '12' cents or a footnote. */
export const UNCLEAR = '\ufffc';
/** Two raised digits behind a price are its cents when they are a usual ending. Others can be the number of a footnote. */
const CENTS = /^\.?(00|25|49|50|75|79|85|89|9\d)(?!\d)\s*[*†‡§]*/;
const WHOLE_PRICE = /[$€£]\s?\d[\d,]*\s*$/;
const FOOTNOTE = /^[\d*†‡§,\s()[\]]{1,6}$/;

/** Collects the text of the page piece by piece. */
class Text {
  blocks = [];
  levels = [];
  rows = [];
  /** The lists and tables that are open, each with the row and the cell it is at. */
  lists = [];
  /** How many lists and rows there were. */
  counted = 0;
  /** What was struck out, for each block that has such a thing. It is no part of its text. */
  struck = new Map();
  strikes = '';
  /** How many letters all blocks have together. */
  size = 0;
  piece = '';
  link = null;
  /** True just after '</span>', when nothing has come since. */
  isJustClosed = false;
  /** True just after any tag inside of a sentence, when nothing has come since. */
  isAfterTag = false;
  raised = null;
  /** What has come since the last link ended, or null when there was none in this piece. */
  sinceLink = null;
  /** The size of the heading that is open, or 0. */
  level = 0;
  /** Where the first main heading with words in it stands among the blocks. */
  head = null;
  headFrom = -1;
  /** How many of each kind stand open around what comes next. */
  open = new Map();
  /** What is open of a part that is not shown: its name, and how many of each kind stand open in it. */
  hidden = null;

  beginHead() {
    this.headFrom = this.blocks.length;
  }

  endHead() {
    if (!this.head && this.headFrom >= 0 && this.blocks.length > this.headFrom) this.head = { from: this.headFrom, to: this.blocks.length };
    this.headFrom = -1;
  }

  /** Links in a row, with nothing or only a stroke between them, are a menu and no sentence. */
  beginLink() {
    if (this.sinceLink !== null && /^[\s|•·/–—-]*$/.test(this.sinceLink)) this.endPiece();
  }

  add(text) {
    if (this.hidden) {
      // The words of a link still say where it leads: a menu is often hidden until somebody opens it.
      if (this.link && this.link.words.length < 1000) this.link.words += text;
      if (STRUCK.has(this.hidden.name) && this.strikes.length < 100) this.strikes += `${text} `;
      return;
    }
    if (this.piece.length > MOST_READ.block) return;
    if (this.raised !== null) this.raised += text;
    else {
      // Two labels side by side look apart on the page, though nothing stands between them in the source.
      if (this.isJustClosed && /[\p{L}\p{N}%][\p{L}\p{N}%]$/u.test(this.piece.slice(-4)) && /^[\p{L}\p{N}$]{2}/u.test(text)) this.piece += ' ';
      if (this.isAfterTag && /\d$/.test(this.piece.slice(-1)) && /^[\d%]/.test(text)) this.piece += /^%/.test(text) && !this.isFootnoteGone ? '' : UNCLEAR;
      this.piece += text;
      if (this.sinceLink !== null) this.sinceLink += text;
      if (this.link) this.link.words += text;
      this.isFootnoteGone = false;
    }
    this.isJustClosed = false;
    this.isAfterTag = false;
  }

  /** A raised number is the cents of a price, or the number of a footnote, which is no part of the sentence. */
  endRaised() {
    const text = tidy(this.raised ?? '');
    this.raised = null;
    const [cents, digits] = CENTS.exec(text) ?? [];
    if (digits && WHOLE_PRICE.test(this.piece.slice(-12))) {
      this.piece = this.piece.trimEnd();
      this.add(`.${digits}${text.slice(cents.length)}`);
    } else if (/^\d\d$/.test(text) && WHOLE_PRICE.test(this.piece.slice(-12))) this.add(UNCLEAR);
    else if (!FOOTNOTE.test(text)) this.add(text);
    // '1<sup>5</sup>%' is no one percent.
    else this.isFootnoteGone = /\d$/.test(this.piece.slice(-1)) && /^\d/.test(text);
  }

  /** True when the number of a footnote was left out right behind a digit. */
  isFootnoteGone = false;

  endPiece() {
    if (this.raised !== null) this.endRaised();
    // So long a piece is no text that somebody wrote.
    if (this.piece.length > MOST_READ.block) this.piece = '';
    const lines = this.piece.split('\n').map(tidy).filter(Boolean).map(onlyOnce);
    if (lines.length) {
      this.blocks.push(lines.join('\n'));
      this.levels.push(this.level);
      const { list, row, cell } = this.lists.at(-1) ?? {};
      this.rows.push(row ? { list, row, cell } : null);
      this.size += this.blocks.at(-1).length;
      if (this.strikes.trim()) this.struck.set(this.blocks.length - 1, this.strikes);
      this.strikes = '';
    }
    this.piece = '';
    this.isJustClosed = false;
    this.isAfterTag = false;
    this.isFootnoteGone = false;
    this.sinceLink = null;
  }

  hide(name) {
    this.hidden = { name, open: new Map([[name, 1]]) };
  }

  opens(name) {
    if (!EMPTY.has(name)) this.open.set(name, (this.open.get(name) ?? 0) + 1);
  }

  closes(name) {
    if (!this.open.get(name)) return;
    this.open.set(name, this.open.get(name) - 1);
    // Where the ends are mixed up, this list may be over already.
    const at = HOLDS_MORE.has(name) ? this.lists.findLastIndex((one) => one.name === name) : -1;
    if (at >= 0) this.lists.length = at;
  }

  /** Keeps count of where in a list or a table the next words stand. */
  placeAt(name, tag) {
    if (tag.endsWith('/')) return;
    const at = this.lists.at(-1);
    if (HOLDS_MORE.has(name)) {
      if (this.lists.length < MOST_DEEP) this.lists.push({ name, list: ++this.counted, row: 0, cell: 0, wide: 1 });
    }
    else if (at && ROW.has(name)) Object.assign(at, { row: ++this.counted, cell: 0, wide: name === 'tr' ? 0 : 1 });
    else if (at && CELL.has(name)) {
      at.cell = Math.min(at.cell + at.wide, MOST_CELLS);
      at.wide = name === 'dd' ? 0 : Number(/\bcolspan\s*=\s*["']?(\d{1,2})/i.exec(tag)?.[1]) || 1;
    }
  }

  /** Counts what opens in a part that is not shown. False when that part is over, because its own end was left out. */
  staysHiddenAt(name) {
    const { name: own, open } = this.hidden;
    const isNext = MAY_STAY_OPEN.has(own) && name === own && ![...HOLDS_MORE].some((holder) => open.get(holder));
    if (isNext || (own === 'p' && !INLINE.has(name))) this.hidden = null;
    else if (!EMPTY.has(name)) open.set(name, (open.get(name) ?? 0) + 1);
    return this.hidden !== null;
  }

  /**
   * The same for what closes. What was never opened in it is the end of something around it, if that is open, and
   * otherwise nothing: a '</p>' too many closes no '<div hidden>'.
   */
  closeHidden(name) {
    const { name: own, open } = this.hidden;
    const inside = open.get(name) ?? 0;
    if (inside > 0) {
      open.set(name, inside - 1);
      if (name === own && inside === 1) this.hidden = null;
    } else if (this.open.get(name) && !INLINE.has(name) && !ENDS_NOTHING.has(name) && (name !== 'p' || INLINE.has(own))) this.hidden = null;
  }
}

/**
 * Pages built with React send some of their normal text in a hidden part, and a script on the page moves it into view
 * at once. The script names the part in one of three orders: '$RC("B:0","S:0")', '$RR("B:0","S:0",[…])' and '$RS("S:0","P:0")'
 * all show the one with the id 'S:0'. All ids that are shown this way.
 */
const idIn = (kind) => `["']${kind}:[\\da-f]{1,8}["']`;
const ORDERS = new RegExp(`\\$R(?:C\\(${idIn('B')},(${idIn('S')})\\)|R\\(${idIn('B')},(${idIn('S')}),|S\\((${idIn('S')}),${idIn('P')}\\))`, 'g');
/** The words in a script, and the notes in it: an order that stands in one of them is none. */
const WORDS_AND_NOTES = /"(?:[^"\\\n]|\\.)*(?:"|\n|$)|'(?:[^'\\\n]|\\.)*(?:'|\n|$)|`(?:[^`\\]|\\[^])*(?:`|$)|\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)/g;
const IS_ID = /^["'][BSP]:[\da-f]{1,8}["']$/;
const CAN_RUN = /^(?:|module|(?:text|application)\/(?:java|ecma)script)$/i;
/** React writes a short script for each order. A long one is the program of the page itself. */
const LONGEST_ORDER = 20_000;

/** The ids of all parts that a script of the page moves into view. Most pages have no such order, and are not looked through. */
function shownLater(html) {
  const shown = new Set();
  if (!/\$R[CRS]\(/.test(html)) return shown;
  for (let open = html.indexOf('<'); open >= 0;) {
    const name = /^<([a-z][a-z0-9-]*)/i.exec(html.slice(open, open + 40))?.[1].toLowerCase();
    if (!name) {
      open = html.indexOf('<', afterNoTag(html, open));
      continue;
    }
    const end = endOfTag(html, open);
    let next = end + 1;
    if (UNSEEN.has(name) || name === 'title') {
      const part = skip(html, name, next);
      next = part.next;
      if (name === 'script' && part.text.length <= LONGEST_ORDER && CAN_RUN.test(attributesIn(html.slice(open + name.length + 1, end)).type?.trim() ?? '')) {
        const orders = part.text.replace(WORDS_AND_NOTES, (words) => (IS_ID.test(words) ? words : ' '));
        for (const [, ...ids] of orders.matchAll(ORDERS)) shown.add(ids.find(Boolean).slice(1, -1));
      }
    }
    open = html.indexOf('<', next);
  }
  return shown;
}

/** What can take a part of a page out of sight. */
const HIDES = /(?:^|;)\s*(display|visibility|content-visibility|opacity|font-size|overflow|(?:max-)?(?:height|width)|position|clip|clip-path|left|right|top|bottom|text-indent|margin-left|margin-top)\s*:([^;!]{0,60})[^;!]*(!\s*important)?/g;
/** What the own style of a tag says, each thing once: the last one counts, unless an earlier one is 'important'. */
function styleIn(style) {
  const all = new Map();
  for (const [, name, value, important] of style.toLowerCase().replace(/\/\*[^]*?(?:\*\/|$)/g, ' ').matchAll(HIDES)) {
    if (important || !all.get(name)?.important) all.set(name, { value: value.trim(), important });
  }
  return (name) => all.get(name)?.value ?? '';
}

const IS_NOTHING = /^[0.]+(?:px|r?em|%|pt|vh|vw)?$/;
const isNothing = (size) => IS_NOTHING.test(size);
/** One point is as good as nothing. People who listen to a page get such parts read out. */
const isTiny = (size) => isNothing(size) || size === '1px';
const IS_FAR = /^-(?:\d{4,}(?:\.\d+)?px|\d{3,}(?:\.\d+)?r?em)$/;
const isOutside = (style) => ['text-indent', 'margin-left', 'margin-top'].some((name) => IS_FAR.test(style(name))) ||
  (/^(?:absolute|fixed|relative)$/.test(style('position')) && ['left', 'right', 'top', 'bottom'].some((name) => IS_FAR.test(style(name))));

/** True when nobody sees what has this style. `seen` learns when it is only see-through. */
function isUnseen(text, seen) {
  const style = styleIn(text);
  if (style('display') === 'none' || /^(?:hidden|collapse)$/.test(style('visibility')) || style('content-visibility') === 'hidden') return true;
  if (isNothing(style('font-size')) || isOutside(style)) return true;
  if (isNothing(style('opacity')) && !seen.isFadedIn) return seen.fades = true;
  // An answer that grows when somebody presses its question is like a closed <details>: everybody can open it.
  const isOpened = /\btransition(?:-property)?\s*:[^;]*\bheight\b/i.test(text);
  if (/^(?:hidden|clip)/.test(style('overflow')) && [...(isOpened ? [] : ['height', 'max-height']), 'width', 'max-width'].some((name) => isTiny(style(name)))) return true;
  return /^(?:absolute|fixed)$/.test(style('position')) && (/^rect\((?:\s*[01](?:px)?[\s,]*){4}\)$/.test(style('clip')) || /^inset\((?:[5-9]\d|100)%/.test(style('clip-path')));
}

/** True for a tag whose part of the page is not shown. Only what the tag itself says is known, and not what a style sheet does. */
function isHiddenBy(name, tag, seen) {
  if (NOT_SHOWN.has(name)) return true;
  // A page that hides all of itself lets a script show it at once, or nobody would ever see anything there.
  if (name === 'body' || name === 'html') return false;
  if (name !== 'dialog' && !/hidden|style\s*=/i.test(tag)) return false;
  const all = attributesIn(tag);
  const isHidden = 'hidden' in all && !(name === 'div' && seen.shown.has(all.id));
  return isHidden || (name === 'dialog' && !('open' in all)) || Boolean(all.style && isUnseen(all.style, seen));
}

/** What the head of a page says about itself goes into `seen`. */
function readMeta(tag, seen) {
  const { property, name, content } = attributesIn(tag);
  if (content && /^(?:og:site_name|application-name)$/i.test(property ?? name ?? '')) seen.names.push(tidy(content));
}

const LEVELS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6, summary: 7, dt: 7, legend: 7, caption: 7 };

function openLink(tag, text, seen) {
  text.beginLink();
  const { href, 'aria-label': label } = attributesIn(tag);
  text.link = href === undefined || href.length > MOST_READ.href || seen.links.length >= MOST_READ.links ? null : { href: href.trim(), words: '', label: label ?? '' };
  if (text.link) seen.links.push(text.link);
}

function openTag(name, tag, text, seen) {
  if (text.hidden && text.staysHiddenAt(name)) {
    if (name === 'a') openLink(tag, text, seen);
    return;
  }
  if (!EMPTY.has(name) && !tag.endsWith('/') && isHiddenBy(name, tag, seen)) {
    if (!INLINE.has(name)) text.endPiece();
    text.hide(name);
    if (name === 'a') openLink(tag, text, seen);
    return;
  }
  if (!tag.endsWith('/')) text.opens(name);
  if (name === 'meta') readMeta(tag, seen);
  else if (name === 'br') text.piece += '\n';
  else if (!INLINE.has(name)) text.endPiece();
  text.placeAt(name, tag);
  text.isAfterTag = true;
  if (LEVELS[name] || name === 'dd') text.level = LEVELS[name] ?? 0;
  if (name === 'h1') text.beginHead();
  if (name === 'a') openLink(tag, text, seen);
  else if (name === 'sup' && text.raised === null) text.raised = '';
}

function closeTag(name, text) {
  if (text.hidden) {
    const own = text.hidden.name;
    text.closeHidden(name);
    if (name === 'a') text.link = null;
    // The end of something around it still counts for what stands there.
    if (text.hidden || name === own) return;
  }
  // The last words of a table stand in it, so they end before it does.
  if (!INLINE.has(name)) text.endPiece();
  text.closes(name);
  if (name === 'a') {
    text.link = null;
    text.sinceLink = '';
  }
  if (name === 'sup' && text.raised !== null) text.endRaised();
  if (name === 'span') text.isJustClosed = true;
  text.isAfterTag = true;
  if (LEVELS[name]) text.level = 0;
  if (name === 'h1') text.endHead();
}

/** Goes past a part that nobody reads, and gives where it ends. Its text comes back for the two kinds that say a name. */
function skip(html, name, from) {
  const end = new RegExp(`</${name}[\\s/>]`, 'gi');
  end.lastIndex = from;
  const found = end.exec(html);
  const stop = found ? found.index : html.length;
  return { text: html.slice(from, stop), next: found ? endOfTag(html, stop) + 1 : html.length };
}

/** Where to go on behind a '<' that begins no tag: after a note of the page's makers, or right behind it. */
function afterNoTag(html, open) {
  if (html.startsWith('<!--', open)) {
    const end = html.indexOf('-->', open + 4);
    return end < 0 ? html.length : end + 3;
  }
  return html[open + 1] === '!' || html[open + 1] === '?' ? endOfTag(html, open) + 1 : open + 1;
}

/** Reads a part that is left out of the text, when the page or the company is named in it. Gives where to go on. */
function readUnseen(html, name, tag, from, seen) {
  if (tag.endsWith('/') && name !== 'script') return from;
  const { text, next } = skip(html, name, from);
  if (name === 'title') seen.title ||= tidy(decode(text.slice(0, MOST_READ.title)));
  else if (name === 'script' && /ld\+json/i.test(tag)) {
    const { names, kinds } = inData(text);
    seen.names.push(...names);
    seen.kinds.push(...kinds);
  }
  return next;
}

/** Walks through the page. Gives false when it stopped before the end, because there was too much of everything. */
function walk(html, text, seen, most) {
  let at = 0;
  for (let tags = 0; at < html.length; tags++) {
    if (tags >= MOST_READ.tags || text.blocks.length >= most.blocks || text.size > most.text) return false;
    const open = html.indexOf('<', at);
    const plain = html.slice(at, open < 0 ? html.length : open);
    // A line break in the source is only a space. Those of the page itself come from '<br>'.
    // And so long a piece without any tag is nothing that somebody wrote.
    if (plain.length > MOST_READ.block * 4) text.piece = ' '.repeat(MOST_READ.block + 1);
    else if (plain) text.add(decode(plain.replace(/\n/g, ' ')));
    if (open < 0) return true;
    const name = /^<\/?([a-z][a-z0-9-]*)/i.exec(html.slice(open, open + 40))?.[1].toLowerCase();
    if (!name) {
      at = afterNoTag(html, open);
      if (at === open + 1) text.add('<');
      continue;
    }
    const end = endOfTag(html, open);
    const tag = html.slice(open + name.length + 1, end);
    at = end + 1;
    if (html[open + 1] === '/') closeTag(name, text);
    else if (UNSEEN.has(name) || name === 'title') at = readUnseen(html, name, tag, at, seen);
    else openTag(name, tag, text, seen);
  }
  return true;
}

/**
 * @param {string} source
 * @param {boolean} [isCut]  True when the source ends in the middle, because the page was too long. Then its last piece
 *   of text may be half a sentence, and is left out.
 * @param {{ text: number, blocks: number }} [left]  So many letters and pieces of text may still be taken, when many pages
 *   share what one look examines. A single page never gives more than `MOST_READ` says.
 * @returns {Seen}
 */
export function readHtml(source, isCut = false, left = MOST_READ) {
  const html = source.slice(0, MOST_READ.letters).replace(/\r/g, '');
  const more = { shown: shownLater(html), fades: false, most: { text: Math.min(left.text, MOST_READ.text), blocks: Math.min(left.blocks, MOST_READ.blocks) } };
  const seen = readAll(html, isCut, more);
  // Some pages are see-through as a whole until a script has run. With nothing else on them, that script surely runs.
  return more.fades && !holdsWords(seen) ? readAll(html, isCut, { ...more, isFadedIn: true }) : seen;
}

/** One walk through the page. `more` has the parts that a script shows, and learns whether a part is only see-through. */
function readAll(html, isCut, more) {
  const seen = Object.assign(more, { title: '', names: [], links: [], kinds: [] });
  const text = new Text();
  const isWhole = walk(html, text, seen, more.most);
  text.endPiece();
  if (isCut || !isWhole) {
    for (const one of [text.blocks, text.levels, text.rows]) one.pop();
  }
  return {
    title: seen.title,
    names: [...new Set(seen.names.filter((one) => one && one.length <= MOST_READ.name))].slice(0, MOST_READ.names),
    links: seen.links.map(({ href, words, label }) => ({ href, words: tidy((words || label).slice(0, 1000)).slice(0, 120) })),
    blocks: text.blocks,
    levels: text.levels,
    struck: text.struck,
    rows: text.rows,
    head: text.head,
    kinds: [...new Set(seen.kinds)].slice(0, MOST_READ.names)
  };
}

/**
 * Pages that scripts draw in a browser come as an empty shell, at most with 'Loading' or 'Please turn on JavaScript'.
 * Real pages say more than that, also the short ones: a menu and a line at the bottom are longer.
 */
const LEAST_TEXT = 80;
/**
 * True when a page holds words that a person could read on it.
 * @param {Seen} seen
 */
export const holdsWords = ({ blocks }) => blocks.join(' ').trim().length >= LEAST_TEXT;
