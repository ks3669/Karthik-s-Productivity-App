/**
 * Reads the source of a web page into what a person sees of it: pieces of text, links, and the names it gives itself.
 * It walks through the source once from the front to the end, so that no page, however odd, can keep it busy for long.
 *
 * @typedef {{ href: string, words: string }} Link
 * @typedef {{ title: string, names: string[], links: Link[], blocks: string[], head: { from: number, to: number } | null }} Seen
 *   `names` is what the page says it is called, beside its title. A block is the text of one paragraph, heading or
 *   button; a line break inside of it is '\n'. `head` says which blocks are the first main heading.
 */

/**
 * Anybody can own a website and have it looked at, so a page may be made to keep the server busy. These are the most
 * that is read of one page. Each is about twice what the fullest of 384 real pages had, so no honest page is cut by them.
 */
const MOST_READ = { letters: 1_600_000, tags: 45_000, links: 2_000, blocks: 4_000, block: 10_000, title: 300, name: 120, names: 20, href: 2_000 };

/** What nobody reads on the page. Everything up to its end is left out. */
const UNSEEN = new Set(['script', 'style', 'noscript', 'svg', 'template', 'textarea', 'iframe', 'select', 'object', 'video', 'audio', 'canvas', 'math']);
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
  let quote = '';
  for (let at = from; at < html.length; at++) {
    const sign = html[at];
    if (quote) {
      if (sign === quote) quote = '';
    } else if (sign === '>') return at;
    else if ((sign === '"' || sign === "'") && html[at - 1] === '=') quote = sign;
  }
  return html.length;
}

function attributesIn(tag) {
  const all = {};
  for (const [, name, double, single, bare] of tag.matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    all[name.toLowerCase()] ??= decode(double ?? single ?? bare ?? '');
  }
  return all;
}

const ORGANISATION = /(?:Organization|Corporation|Business|Store|Restaurant|Club|Gym|Location|Airline|WebSite|Brand|Service)$/;

/** The names of the business itself in the data that a page carries for search engines. */
function namesInData(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const top = [data].flat().flatMap((one) => [one, one?.['@graph'] ?? []].flat());
  const named = [...top, ...top.map((one) => one?.publisher)].flat()
    .filter((one) => one && typeof one === 'object' && [one['@type']].flat().some((type) => ORGANISATION.test(type)));
  return named.flatMap((one) => [one.name, one.alternateName].flat()).filter((name) => typeof name === 'string').map((name) => tidy(decode(name)));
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

/** Collects the text of the page piece by piece. */
class Text {
  blocks = [];
  piece = '';
  link = null;
  /** True just after '</span>', when nothing has come since. */
  isJustClosed = false;
  raised = null;
  /** What has come since the last link ended, or null when there was none in this piece. */
  sinceLink = null;
  /** Where the first main heading with words in it stands among the blocks. */
  head = null;
  headFrom = -1;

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
    if (this.piece.length > MOST_READ.block) return;
    if (this.raised !== null) this.raised += text;
    else {
      // Two labels side by side look apart on the page, though nothing stands between them in the source.
      if (this.isJustClosed && /[\p{L}\p{N}%][\p{L}\p{N}%]$/u.test(this.piece.slice(-4)) && /^[\p{L}\p{N}$]{2}/u.test(text)) this.piece += ' ';
      this.piece += text;
      if (this.sinceLink !== null) this.sinceLink += text;
      if (this.link) this.link.words += text;
    }
    this.isJustClosed = false;
  }

  /** A raised number is the cents of a price, or the number of a footnote, which is no part of the sentence. */
  endRaised() {
    const text = tidy(this.raised ?? '');
    this.raised = null;
    if (/^\d\d$/.test(text) && /[$€£]\s?\d+$/.test(this.piece.slice(-12))) this.add(`.${text}`);
    else if (!/^[\d*†‡§,\s()[\]]{1,6}$/.test(text)) this.add(text);
  }

  endPiece() {
    if (this.raised !== null) this.endRaised();
    // So long a piece is no text that somebody wrote.
    if (this.piece.length > MOST_READ.block) this.piece = '';
    const lines = this.piece.split('\n').map(tidy).filter(Boolean).map(onlyOnce);
    if (lines.length) this.blocks.push(lines.join('\n'));
    this.piece = '';
    this.isJustClosed = false;
    this.sinceLink = null;
  }
}

/** What the head of a page says about itself goes into `seen`. */
function readMeta(tag, seen) {
  const { property, name, content } = attributesIn(tag);
  if (content && /^(?:og:site_name|application-name)$/i.test(property ?? name ?? '')) seen.names.push(tidy(content));
}

function openTag(name, tag, text, seen) {
  if (name === 'meta') readMeta(tag, seen);
  else if (name === 'br') text.piece += '\n';
  else if (!INLINE.has(name)) text.endPiece();
  if (name === 'h1') text.beginHead();
  if (name === 'a') {
    text.beginLink();
    const { href, 'aria-label': label } = attributesIn(tag);
    text.link = href === undefined || href.length > MOST_READ.href || seen.links.length >= MOST_READ.links ? null : { href: href.trim(), words: '', label: label ?? '' };
    if (text.link) seen.links.push(text.link);
  } else if (name === 'sup' && text.raised === null) text.raised = '';
}

function closeTag(name, text) {
  if (name === 'a') {
    text.link = null;
    text.sinceLink = '';
  }
  if (name === 'sup' && text.raised !== null) text.endRaised();
  if (!INLINE.has(name)) text.endPiece();
  else if (name === 'span') text.isJustClosed = true;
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
  else if (name === 'script' && /ld\+json/i.test(tag)) seen.names.push(...namesInData(text));
  return next;
}

/** Walks through the page. Gives false when it stopped before the end, because there was too much of everything. */
function walk(html, text, seen) {
  let at = 0;
  for (let tags = 0; at < html.length; tags++) {
    if (tags >= MOST_READ.tags || text.blocks.length >= MOST_READ.blocks) return false;
    const open = html.indexOf('<', at);
    const plain = html.slice(at, open < 0 ? html.length : open);
    // A line break in the source is only a space. Those of the page itself come from '<br>'.
    if (plain) text.add(decode(plain.replace(/\n/g, ' ')));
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
 * @returns {Seen}
 */
export function readHtml(source, isCut = false) {
  const html = source.slice(0, MOST_READ.letters).replace(/\r/g, '');
  const seen = { title: '', names: [], links: [] };
  const text = new Text();
  const isWhole = walk(html, text, seen);
  text.endPiece();
  if (isCut || !isWhole) text.blocks.pop();
  return {
    title: seen.title,
    names: [...new Set(seen.names.filter((one) => one && one.length <= MOST_READ.name))].slice(0, MOST_READ.names),
    links: seen.links.map(({ href, words, label }) => ({ href, words: tidy((words || label).slice(0, 1000)).slice(0, 120) })),
    blocks: text.blocks,
    head: text.head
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
