import { MOST } from './answer.mjs';
import { besideOthers, isForOthers, othersIn, pricesIn } from './compare.mjs';
import { dayIn, timeOf } from './dates.mjs';
import { IS_WORK, isDoubtful, isPaidTo } from './doubt.mjs';
import { headsAbove } from './neighbours.mjs';
import { HAS_TO_PROVE, isAgainst, mayName, sentencesIn } from './sentences.mjs';
import { isToAll, shapeOf } from './shape.mjs';

/**
 * Price lists. In a table nobody says 'students pay less': one row has 'Adults' and '$20', another 'Students with ID'
 * and '$12'. So a row that names a group is an offer when another row of the same list has a dearer price for other
 * people, or when the list stands below a heading like 'Discounts'. The same goes for the plans of a company, where the
 * ordinary plan can also stand on another page.
 *
 * @typedef {{ at: number, head: string, text: string, price: import('./compare.mjs').Price }} Cell  `at` is its column.
 * @typedef {{ label: string, cells: Cell[], said: string, list: string, block: number, last: number, who?: string[], told?: string, isSaid?: boolean }} Entry  One row with who pays and what. `who` are
 *   the groups, where the label is the name of a plan and the words behind the price say who may have it. `told` is the row without that name,
 *   and `isSaid` is true when it comes from a sentence and not from a list.
 */

/** So much of a page is looked at. The fullest real price list had some forty rows. */
const MOST_ROWS = 80;
const MOST_COLUMNS = 12;

const A_PRICE = '(?:(?:from|only|just|now|at|for) )?[$€£]\\s?\\d[\\d,]*(?:\\.\\d\\d)?(?:\\s?usd)?(?:\\s?\\/\\s?[a-z]+|,? (?:an?|per|each|every|monthly|annually|yearly|weekly|billed|paid|for)\\b[^$€£%]{0,40})?|free(?: (?:admission|entry|of charge))?|no (?:charge|cost)|on the house|complimentary|waived';
/** '$10, or $0 with a $1,500 balance': what it costs without more. */
const OR_ELSE = '(?:,? \\(?(?:or|waived) [^.;:]{3,60})?';
const IS_PRICE = new RegExp(`^(?:${A_PRICE})${OR_ELSE}[.*†]*$`, 'i');
/** A label can begin with an age: '60+', '65 to 79'. */
const AN_AGE = '\\d\\d ?(?:\\+|(?:to|and|or|&|[-–—]) ?(?:\\d|over|older|up|above))';
/** 'Seniors (60+): $33' has both in one line. */
const IN_ONE = new RegExp(`^((?:\\p{L}|${AN_AGE})[^$€£%:]{0,58}?)(?: ?[:–—|-])? (${A_PRICE})[.*†]*$`, 'iu');
const LONGEST = 120;
/** 'Ages 65 to 79' is written without the word as well. */
const AGE_RANGE = /^(?:age[sd]? )?(?:5[05]|6\d) ?(?:to|[-–—]) ?[6-9]\d$/i;

/** What a cell costs, or undefined when it holds no price. Nothing to pay is a price as well. */
/** 'Free with school ID' in the row of the students. */
const FREE_WITH_ID = /^free with (?:(?:an?|your|valid|current|their) ){0,2}(?:(?:school|student|college|photo|work|military|employee) ){0,2}(?:ids?|cards?|badges?)[.*†]*$/i;
const priceIn = (text = '') => {
  if (FREE_WITH_ID.test(text)) return { money: 0, per: '' };
  if (text.length > LONGEST || !IS_PRICE.test(text)) return undefined;
  return /^[^$€£]*$/.test(text) ? { money: 0, per: '' } : pricesIn(text)[0];
};
/** 'Haircut ........ $28' */
const DOTS = /\s*\.{2,}\s*/g;
const IS_LABEL = new RegExp(`^(?:\\p{L}|${AN_AGE})[^$€£%]*$`, 'iu');
/** 'People on Medicaid, or earning less than $30,000 a year': that money is theirs, and no price. */
const THEIR_INCOME = /,? ?(?:(?:or|and) )?(?:earning|making|who (?:earn|make)|(?:with )?(?:an? )?(?:household |yearly |annual )?incomes? (?:of|at|below|under)) (?:less than |under |below |up to |at or below )?(?:\$\d[\d,]*|\d+% [a-z ]{3,40})(?: (?:or less|a year|per year|or under))*/i;
const isLabel = (text = '') => text.length > 1 && text.length <= 90 && IS_LABEL.test(text.replace(THEIR_INCOME, '')) && text.replace(THEIR_INCOME, '').length <= 70;

/** The rows of all lists and tables of a page, each with its cells from left to right. */
function tablesOf({ blocks, rows }) {
  const lists = new Map();
  for (const [block, at] of rows.entries()) {
    if (!at) continue;
    if (!lists.has(at.list)) lists.set(at.list, new Map());
    const list = lists.get(at.list);
    if (!list.has(at.row) && list.size >= MOST_ROWS) continue;
    if (!list.has(at.row)) list.set(at.row, { block, last: block, parts: [] });
    const row = list.get(at.row);
    row.last = block;
    if (row.parts.length < MOST_COLUMNS) row.parts.push({ text: blocks[block], cell: at.cell });
  }
  return [...lists].map(([list, all]) => ({ list: `t${list}`, rows: [...all.values()].map(({ parts, ...place }) => ({ ...place, cells: cellsOf(parts) })) }));
}

/** In a table each part has its own cell. In a plain list the parts of one row follow each other. */
function cellsOf(parts) {
  if (parts.every(({ cell }) => cell === 0)) return parts.map(({ text }) => text);
  const cells = [];
  for (const { text, cell } of parts) cells[cell] = cells[cell] ? `${cells[cell]} ${text}` : text;
  // A row can begin with its second cell.
  return Array.from(cells, (text) => text ?? '');
}

const join = (label, text) => `${label} ${text}`;
/** How a row with several prices is written down: 'Senior (60+): Before 4 p.m. $7.75, After 4 p.m. $10.25'. */
const written = (label, cells) => (cells.length === 1 ? join(label, cells[0].text) : `${label.replace(/:$/, '')}: ${cells.map(({ head, text }) => (head ? join(head.replace(/:$/, ''), text) : text)).join(', ')}`);

/** Several prices in a row only tell something when each has a name above it. */
function entryFrom(label, cells, place) {
  return isLabel(label) && cells.length && (cells.length === 1 || cells.every(({ head }) => head)) ? [{ label, cells, said: written(label, cells), ...place }] : [];
}

const priced = (texts, heads) => texts.flatMap((text, at) => {
  const price = priceIn(text);
  return price && at > 0 ? [{ at, head: heads[at] ?? '', text, price }] : [];
});

/** 'For students ages 16 to 24. No minimum balance.' without what stands around the people. */
const whoIn = (text) => (/^(?:for |only for |open to |available to )?([^.]{3,70})(?:\.|$)/i.exec(text ?? '') ?? [])[1];
const one = (first, second) => (first.length ? first : second);
/** The column that says who may have the plan of a row: 'Students with proof of enrollment' in one row, 'Most people' in another. */
const columnOfWho = (rows) => (rows[0]?.cells ?? []).findIndex((_, at) => at > 0 && rows.every(({ cells }) => !priceIn(cells[at])) && rows.some(({ cells }) => (cells[at] ?? '').length <= LONGEST && payersIn(whoIn(cells[at]) ?? '')));
/** On top of the names in a table where each row is something for one person. */
const IS_OF_PLANS = /^(?:plans?|accounts?|pass(?:es)?|memberships?|tiers?|levels?|tickets?|licen[sc]es?|subscriptions?)$/i;
/** 'Campus', '$7.50 a month', 'Students with proof of enrollment': not the name of the plan says who may have it. */
function entryFor({ cells, block, last }, { list, heads, column }) {
  const own = column > 0 ? priced(cells, heads) : [];
  if (!own.length || !isLabel(cells[0]) || (own.length > 1 && !own.every(({ head }) => head))) return [];
  const who = whoIn(cells[column]) ?? '';
  const place = { list, block, last, ofPlans: IS_OF_PLANS.test(heads[0] ?? '') };
  if (!payersIn(who)) return [{ label: cells[0], cells: own, said: written(cells[0], own), ofWhom: who, ...place }];
  const prices = own.length === 1 ? `${own[0].text}${own[0].head ? ` (${own[0].head.toLowerCase()})` : ''}` : own.map(({ head, text }) => join(head.replace(/:$/, ''), text)).join(', ');
  return [{ label: who, cells: own, said: `${cells[0]}: ${prices}. ${cells[column]}`, told: cells[column], ...place }];
}

/** The entries of one table. Who pays stands in front of each row, or on top of each column. */
function entriesIn({ list, rows }) {
  const isHead = ({ cells }) => cells.length > 1 && cells.every((text) => !text || !priceIn(text));
  const [first] = rows;
  const heads = first && isHead(first) ? first.cells : [];
  const body = rows.slice(heads.length ? 1 : 0);
  const column = columnOfWho(body);
  if (heads.slice(1).some((text) => groupsIn(text))) {
    return heads.flatMap((label, column) => entryFrom(label, body.flatMap(({ cells }, at) => (column && priceIn(cells[column]) ? [{ at, head: cells[0] ?? '', text: cells[column], price: priceIn(cells[column]) }] : [])), { list, block: first.block, last: rows.at(-1).last }));
  }
  return body.flatMap(({ cells, block, last }) => (cells.length === 1 ? inOneLine(cells[0], { list, block, last }) : one(entryFor({ cells, block, last }, { list, heads, column }), entryFrom(cells[0], priced(cells, heads), { list, block, last }))));
}

/** 'Premium Student is $5.99 a month.' is a sentence, and no row with the name 'Premium Student is'. */
const IS_SAID = / (?:is|are|was|were|costs?|pays?|charges?|starts?|runs?|comes?|of|to|and|or|by|gets?|saves?)$/i;
/** 'Students: $5' as an entry, in its own words. */
function inOneLine(line, place) {
  // 'Plus for teachers: $40. Bring your badge.' is a row with a word more about it.
  // With a second price behind it, like 'Adult ticket: $18', it is no row but a small list.
  const [first = '', ...rest] = /^[^.]{3,60}[$€£]/.test(line) ? sentencesIn(line) : [];
  const row = !IN_ONE.test(line) && rest.length && !/[$€£%]|\bfree\b/i.test(rest.join(' ')) ? first : line;
  const [, label, text] = (row.length <= LONGEST && IN_ONE.exec(row)) || [];
  return label && isLabel(label) && !IS_SAID.test(label) ? [{ label, cells: [{ at: 1, head: '', text, price: priceIn(text) }], said: row, ...place }] : [];
}

/** 'General $13 | Member $8 | Student $9' are three rows in one line. */
const BARS = / [|•·●▪◦/] /;
const partsOfLine = (line) => (line.length < 400 && line.split(BARS).filter((part) => /[$€£]\s?\d/.test(part)).length > 1 ? line.split(BARS) : [line]);
/** Lines like 'Adults: $20' that follow each other outside of any list. */
function entriesInLines({ blocks, rows }) {
  let run = 0;
  return blocks.flatMap((text, block) => (rows[block] ? [] : text.split('\n').flatMap(partsOfLine).flatMap((line) => {
    const found = inOneLine(line.replace(/^[\s•·*–—-]+/, ''), { list: `l${run}`, block, last: block });
    if (!found.length) run++;
    return found;
  })));
}

/** So many pieces of text below its name, the price of a plan stands at the latest. */
const NEAR = 3;
/** Cards: a heading with the name of a plan, and its price right below. Those below the same larger heading are one list. */
function entriesInCards({ blocks, levels }) {
  const above = [];
  return blocks.flatMap((label, block) => {
    const level = levels[block];
    if (!level) return [];
    above.length = Math.min(above.length, level);
    above[level] = block;
    let end = block + 1;
    while (end <= block + NEAR && end < blocks.length && !(levels[end] && levels[end] <= level) && !priceIn(blocks[end])) end++;
    const price = end <= block + NEAR && !(levels[end] && levels[end] <= level) ? priceIn(blocks[end]) : undefined;
    const list = `c${level}-${above.slice(0, level).findLast((one) => one !== undefined) ?? -1}`;
    if (!price) return inParagraph(label, blocks[block + 1], { list, block: block + 1, last: block + 1 }, levels[block + 1]);
    // '$1 for 6 months' and 'Then $16 every 4 weeks': the second one is what it costs.
    const [, then] = /^then ([$€£]\s?\d[^.;,]{0,40}?(?:\.\d\d[^.;,]{0,40}?)?)(?=[.;,]|$)/i.exec(blocks[end + 1] ?? '') ?? [];
    const text = then ?? blocks[end];
    return entryFrom(label, [{ at: 1, head: '', text, price: then ? pricesIn(then)[0] : price }], { list, block, last: end });
  });
}

/** 'Senior Pass' above '$30 for residents age 62 and older.': the price opens the sentence below the name. */
const OPENS_WITH_PRICE = /^(?:(?:only|just|from) )?([$€£]\s?\d[\d,]*(?:\.\d\d)?|free)\b(?!-)([^.;!?]*)[.!]?$/i;
/** 'Free', 'Free admission', 'Free with ID', while free shipping below 'Military Discount' can be for all. */
const FREE_TO_ENTER = /^(?: (?:admission|entry|entrance|access|rides?|fares?|membership|checking))?(?: (?:with|for|to|on|every|all|any|in|at)\b.*)?$/i;
function inParagraph(label, text = '', place, level) {
  const first = level || text.length > 400 ? '' : sentencesIn(text)[0] ?? '';
  const [, money, rest] = (first.length <= LONGEST && OPENS_WITH_PRICE.exec(first.replace(/\bU\.S\./, 'US'))) || [];
  if (!money || !isLabel(label) || label.length > 50 || (money.toLowerCase() === 'free' && !FREE_TO_ENTER.test(rest))) return [];
  const { shape, groups } = shapeOf(first);
  const who = /^P (?:an? [a-z]+ )?(?:for|to) (?:[a-z-]+ ){0,2}G|^P\b[^GXOT]* (?:if|when|while|as long as) G/.test(shape.replace(/^F/, 'P')) && !/[XO]/.test(shape) ? { who: [...new Set(groups)] } : {};
  // 'Free entry for all shoppers today.' below 'Military Discount' is not for the military.
  if (!who.who && shapeOf(label).groups.length && isToAll(first)) return [];
  const price = money.toLowerCase() === 'free' ? { money: 0, per: '' } : pricesIn(`${money}${rest}`)[0];
  return [{ label, cells: [{ at: 1, head: '', text: first, price }], said: `${label}: ${first}`, told: first, ...place, ...who }];
}

/** The words that can stand beside a group in a label. 'Student desk' and 'Senior portraits' are things, and nobody who pays. */
const BESIDE_GROUP = new Set(`and or other with w valid current photo id ids i.d only super college graduate grad undergraduate school employees staff fire active retired reserve their families family spouses dependents
  plan plans membership memberships member ticket tickets admission pass passes rate rates price prices pricing fare fares discount discounted premium plus pro basic standard individual digital all print monthly annual yearly weekly
  enrollment enrolment service age employment to driver vehicle one guest day single reduced concession concessions special enrolled active-duty k-12 age ages aged over up older above verified eligible proof of card full-time part-time per month year unlimited access subscription the a for our uniform in service each semester term required needed`.split(/\s+/));

/**
 * The groups of a label that only says who pays, or undefined.
 * @param {string} label
 * @param {string[]} [names]  How this company is called, in letters.
 */
export function groupsIn(whole, names = []) {
  const label = whole.replace(THEIR_INCOME, '');
  // In a list of prices 'College' is who pays, and no place.
  if (/^(?:college|university)(?: (?:pass|ticket|plan|membership|rate|admission|fare))?$/i.test(label)) return ['students'];
  if (AGE_RANGE.test(label)) return ['seniors'];
  const { shape, groups } = shapeOf(label);
  // 'SNAP benefits' are what somebody is given.
  if (!groups.length || /[XOTCPFN]/.test(shape) || /\b(?:benefits|programs?)$/i.test(label)) return undefined;
  const words = shape.replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}.'-]+/u).filter((word) => /^\p{Ll}/u.test(word));
  return words.every((word) => BESIDE_GROUP.has(word) || names.includes(word.replace(/[^\p{L}\p{N}]/gu, ''))) ? [...new Set(groups)] : undefined;
}

/** Beside a row for other people, more words can stand around a group: 'Reader 65+', 'U.S. military, past or present', 'Students 13 and older with school ID'. */
const WHO_PAYS = /^(?:[a-z.'-]+,? ){0,2}G(?:(?:,| \(| with\b| who\b| age| of any age\b| \d| and\b| or\b| &|\/).*)?$/;
const IS_COLLEGE = /^college (?:players?|golfers?|skiers?|riders?|visitors?|guests?|members?|readers?|adults?|climbers?|swimmers?|runners?)\b/i;
function payersIn(label, names) {
  if (IS_COLLEGE.test(label)) return ['students'];
  const { shape, groups } = shapeOf(label);
  return groupsIn(label, names) ?? (WHO_PAYS.test(shape) && !/[XOTCPFN?]/.test(shape) ? [...new Set(groups)] : undefined);
}

/** A plan for more than one person, one for children, or something on top says nothing about what one person pays. */
export const IS_NO_MEASURE = /\b(?:famil(?:y|ies)|duo|couples?|groups?|teams?|households?|part(?:y|ies)|two|three|four|pairs?|bundles?|business|enterprise|schools?|child(?:ren)?|kids?|youths?|infants?|toddlers?|teens?|juniors?|under|members?|add-?ons?|extra|additional|gifts?|trials?|lite|ads?|ad-supported)\b/i;

/** 'less' when every price of a row is at most as high as that of the other row beside it, and one is lower. */
function comparedWith(own, other) {
  const gains = own.cells.flatMap(({ at, price }) => {
    const beside = other.cells.find((cell) => cell.at === at)?.price;
    return beside && (!price.per || !beside.per || price.per === beside.per) ? [beside.money - price.money] : [];
  });
  if (!gains.length) return undefined;
  return gains.every((gain) => gain >= 0) && gains.some((gain) => gain > 0) ? 'less' : 'no less';
}

const hasPeriod = ({ cells }) => cells.every(({ price, head }) => price.per || /\b(?:month|year|week)/i.test(head));
const kindOf = (label) => /\b(pass|membership|plan|checking|account|admission|card)(?:es|s)?\b[^\p{L}]*$/iu.exec(label)?.[1].toLowerCase();
/** 'Annual for students' without the group is 'annual', and that is another row of the same list. */
const withoutGroup = (label) => shapeOf(label.replace(DOTS, ' ')).shape.replace(/G|\b(?:for|with|ids?|an?|the|rates?|price|only|working)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** What the label of each entry says, read once. A page can have many rows, and each is compared with all others. */
const READ = new WeakMap();
export function labelOf(entry) {
  if (!READ.has(entry)) READ.set(entry, { isOfGroup: shapeOf(entry.label).groups.length > 0 || Boolean(groupsIn(entry.label)), bare: withoutGroup(entry.label.replace(/\([^)]*\)/g, ' ')) });
  return READ.get(entry);
}

/** How 'Seniors 65+ haircut' compares with the row 'Haircut', whatever a skin fade costs. */
function besideThing(entry, all) {
  const low = entry.label.toLowerCase();
  const said = all.filter((one) => one.list === entry.list && one !== entry && !labelOf(one).isOfGroup && low.includes(` ${one.label.toLowerCase().replace(DOTS, '')}`)).map((row) => comparedWith(entry, row)).filter(Boolean);
  return said.includes('no less') ? 'no less' : said[0];
}

/** The groups of a row. `strict` are those of a label that says nothing else, and `beside` those of one that also names a thing. */
function whoPays(entry, all, names) {
  const strict = entry.who ?? groupsIn(entry.label, names);
  const beside = strict ? undefined : groupsBeside(entry, all, names);
  return { strict, beside, groups: strict ?? beside ?? payersIn(entry.label, names) };
}

/** 'Most people', 'People who keep more in checking': who an ordinary plan is for. */
const IS_MOST = /^(?:most|all|any|other) (?:people|customers|members|adults|drivers)\b|^(?:people|customers|members|adults|anyone) who\b/i;
/** What the other rows say together. One that is as low is enough to doubt it. */
export function besideRows(entry, all, names) {
  const verdictOf = (rows) => {
    const said = rows.map((row) => comparedWith(entry, row)).filter(Boolean);
    return said.includes('no less') ? 'no less' : said[0];
  };
  const beside = all.filter((one) => one !== entry && one.list === entry.list && !one.who && !labelOf(one).isOfGroup);
  const others = verdictOf(beside.filter(({ label, ofWhom }) => isForOthers(ofWhom || label) || IS_MOST.test(ofWhom ?? '')));
  if (others) return others;
  const { bare, isOfGroup } = labelOf(entry);
  const same = isOfGroup && bare ? verdictOf(beside.filter((one) => labelOf(one).bare === bare)) : undefined;
  if (same) return same;
  // Where all pay again and again and every usual plan is dearer, the one of the group is the cheapest, however the others are called.
  // The same goes for passes and accounts, which are for a year though nobody says so.
  const isLike = (one) => (entry.ofPlans && one.ofPlans) || (hasPeriod(entry) ? hasPeriod(one) : kindOf(one.label) !== undefined && kindOf(one.label) === kindOf(entry.label));
  const plans = beside.filter((one) => isLike(one) && !IS_NO_MEASURE.test(one.label));
  return verdictOf(plans) === 'less' ? 'less' : undefined;
}

/** What somebody does there, and no thing for them: a 'student desk' is a desk, and a 'student haircut' is the haircut of a student. */
const IS_DONE_FOR_THEM = /\b(?:hair ?cuts?|cuts?|trims?|shaves?|swims?|skat(?:e|ing)|rides?|sessions?|rounds?|buffets?|massages?|exams?|cleanings?|lessons?|visits?|entr(?:y|ies)|wash(?:es)?|games?|lanes?|greens fees?)$/i;
/** The names of the rows of each list that stand for everybody, worked out once for all of its rows. */
const THINGS = new WeakMap();
function thingsIn(all, list) {
  if (!THINGS.has(all)) {
    const lists = new Map();
    for (const one of all) {
      const label = one.label.toLowerCase().replace(DOTS, '');
      if (label.length > 2 && !labelOf(one).isOfGroup) lists.set(one.list, (lists.get(one.list) ?? new Set()).add(label));
    }
    THINGS.set(all, lists);
  }
  return [...(THINGS.get(all).get(list) ?? [])];
}
/** 'Seniors 65+ haircut' beside 'Haircut': the groups of a row that has the same thing as another row in its name. */
function groupsBeside(entry, all, names) {
  if (!mayName(entry.label)) return undefined;
  const low = entry.label.toLowerCase();
  // Its own name never stands behind a space in itself, so it need not be left out.
  const thing = thingsIn(all, entry.list).find((label) => low.includes(` ${label}`));
  if (!thing) return undefined;
  const rest = entry.label.replace(DOTS, '').replace(new RegExp(` ${thing.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![a-z])`, 'i'), '');
  const isPlain = /s\b|\d\d ?\+|\d\d (?:and|or|&)|\bids?\b/i.test(rest.replace(/^\P{L}+/u, '')) || IS_DONE_FOR_THEM.test(thing);
  return isPlain ? groupsIn(rest.trim(), names) : undefined;
}

/** What a list is about when it stands below such a heading. 'Savings account' is none. */
export const IS_SAVING = /\b(?:discount(?:s|ed)?|savings(?! (?:accounts?|bonds?|plans?|certificates?|rates?))|ways to save|for less|affordable (?:tickets?|fares?|admission|pricing|rates?|plans?|access)|offers|deals|concessions?|reduced (?:[a-z]+ )?(?:fares?|rates?|prices?|admission|fees?))\b/i;
/** True when the headings above a place, the nearest one or those around it, speak of saving. */
export const isBelowSaving = (seen, block) => headsAbove(seen, block).some((text) => text.length < 80 && IS_SAVING.test(text));

/** '60+' alone is an age only among people: below 'Who' or 'Age', or beside a row for adults or for students. It can be a score or a number of boxes as well. */
const IS_BARE_NUMBER = /^\d\d ?(?:\+|(?:and|or|&|to|[-–—]) ?(?:over|older|up|above|better|\d\d\+?))?$/i;
const OF_PEOPLE = /\b(?:who|age[sd]?|guests?|visitors?|riders?|passengers?|tickets?|fares?|admission|category|adults?|child(?:ren)?|kids?|youths?|everyone|members?|juniors?|infants?|general)\b/i;
const isAge = (label, others) => !IS_BARE_NUMBER.test(label) || others.some((text) => text !== label && (OF_PEOPLE.test(text) || shapeOf(text).groups.length > 0 && !IS_BARE_NUMBER.test(text)));

/** A name in one piece of text and its price in the next, again and again: 'General', '$16', 'Ages 60 and better', '$13'. */
function entriesInPairs({ blocks, levels, rows }) {
  const isFree = (at) => at < blocks.length && !levels[at] && !rows[at];
  const found = [];
  for (let block = 0, run = 0; block < blocks.length && found.length < MOST_ROWS; block++) {
    const price = isFree(block) && isFree(block + 1) && isLabel(blocks[block]) ? priceIn(blocks[block + 1]) : undefined;
    if (!price) { run++; continue; }
    found.push(...entryFrom(blocks[block], [{ at: 1, head: '', text: blocks[block + 1], price }], { list: `p${run}`, block, last: block + 1 }));
    block++;
  }
  return found.filter(({ list }) => found.filter((one) => one.list === list).length > 1);
}

/** All entries of a page. */
export const entriesOf = (seen) => [...tablesOf(seen).flatMap(entriesIn), ...entriesInLines(seen), ...entriesInCards(seen), ...entriesInPairs(seen)];

/** What is paid only when something went wrong, or what people spend, is no price: 'Late fees', 'Deposit', 'What people spend'. */
const IS_NO_PRICE_LIST = /\b(?:late|lost|fines?|penalt(?:y|ies)|deposits?|replacements?|spend(?:s|ing)?|average|(?<!\b(?:your|any|every|a|small|tight|tiny|student|low|right|family) )budgets?|(?<!\b(?:low|lower|limited|fixed|by)[- ])incomes?(?![- ](?:based|qualified|eligible|restricted|guidelines|limits))|earn\w*|salar\w+|wages?|pay (?:rates?|scale|range)|we pay|limits?|stipends?|scholarships?|awards?|grants?|loans?|surveys?|stat(?:s|istics))\b/i;
/** False below a heading, or on a page, where money is something else than the price of what is sold. */
export const isOfPrices = (seen, block) => ![...headsAbove(seen, block), seen.title].some((text) => text.length < 100 && IS_NO_PRICE_LIST.test(text));
/** 'Nurses' and '$80 an hour' is what they earn. And a price for next summer is none of today. */
const isOfNow = ({ label, cells, said }, day) => !isPaidTo(said) && !IS_WORK.test(said.toLowerCase()) && [label, ...cells.map(({ head }) => head)].every((text) => !['over', 'later'].includes(timeOf(text, day)));

/**
 * The offers in the price lists of a page. `plain` says of each whether the list itself shows that others pay more.
 * @param {import('./html.mjs').Seen} seen
 * @param {{ names: string[], today?: string, plans?: Entry[] }} about  `plans` are the entries of all pages.
 * @returns {(import('./sentences.mjs').Offer & { place: object })[]}
 */
export function offersInLists(seen, { names, today, plans = [] }) {
  const all = entriesOf(seen);
  return [...cutsInRows(seen, { names, today }), ...starredRows(seen, all, { today }), ...all.flatMap((entry) => {
    const { groups, strict, beside } = whoPays(entry, all, names);
    if (!groups || !isOfPrices(seen, entry.block) || entry.cells.some(({ head }) => IS_NO_PRICE_LIST.test(head)) || entry.said.length > MOST.said || !isOfNow(entry, dayIn(today))) return [];
    if (!isAge(entry.label, [...all.filter(({ list }) => list === entry.list).map(({ label }) => label), ...(entry.top ?? [])])) return [];
    const verdict = (beside ? besideThing(entry, all) : besideRows(entry, all, names)) ?? besidePlans(entry, plans, names);
    if (verdict === 'no less' || (!strict && verdict !== 'less')) return [];
    const isProven = verdict === 'less' || HAS_TO_PROVE.test(entry.label.toLowerCase()) || (entry.who?.includes('assistance') ?? false) || isBelowSaving(seen, entry.block);
    const own = entry.cells.map(({ price }) => price);
    return [{ groups, said: entry.said, plain: groups.map((group) => ({ group, own, isProven, isLess: verdict === 'less' })), isSettled: true, ...(entry.told && { told: entry.told }), score: 27 + Math.min(groups.length, 3) - entry.said.length / 60,
      place: { said: entry.said, block: entry.block, last: entry.last, isRow: true } }];
  })];
}

/** 'Warm Home Rate' is a program of this company. Any other name before a saving can be that of another one: 'Burger Barn'. */
const IS_PROGRAM_NAME = /\b(?:rates?|credits?|discounts?|programs?|plans?|pass(?:es)?|savings?|offers?|deals?|fares?|memberships?|waivers?|accounts?|tickets?|admission)$/i;

/** '15%' alone is a saving only below 'Discount' or 'You save'. */
const IS_SAVING_COLUMN = /\b(?:discounts?|savings?|you save|offers?|deals?|off)\b/i;
/** What a cell takes off, like '15% off' or '10% below the lowest fare', or undefined. */
function cutIn(text, head, { names, day }) {
  if (!text || text.length > LONGEST) return undefined;
  const { shape } = shapeOf(text);
  const isCut = /C/.test(shape) || (/^(?:up to )?N[.!*]*$/.test(shape) && IS_SAVING_COLUMN.test(head));
  return isCut && !/[GXOT?]/.test(shape) && !isAgainst(text, shape) && !isDoubtful(shape, text, names) && timeOf(text, day) === 'now' ? pricesIn(text).filter(({ percent }) => percent !== undefined) : undefined;
}

/**
 * Rows that name a group in one cell and what it saves in another: 'Students' and '15% off every order'. A row for
 * everybody with as much says that it is nobody's own.
 */
function cutsInRows(seen, { names, today }) {
  const day = dayIn(today);
  return tablesOf(seen).flatMap(({ list, rows }) => {
    const heads = rows[0].cells.every((text) => !text || /^[^$€£%\d]*$/.test(text)) ? rows[0].cells : [];
    const all = rows.slice(heads.length ? 1 : 0).flatMap(({ cells, block, last }) => {
      const at = cells.findIndex((text, column) => column > 0 && cutIn(text, heads[column] ?? '', { names, day }));
      // 'Warm Home Rate', 'Households that receive SNAP', '30% off delivery charges': the middle one says who.
      const who = at > 0 ? cells.findIndex((text, column) => column > 0 && column !== at && text && text.length <= LONGEST && payersIn(whoIn(text) ?? '', names)) : 0;
      return at > 0 && isLabel(cells[0]) ? [{ label: cells[0], who: who > 0 ? cells[who] : undefined, text: cells[at], cut: cutIn(cells[at], heads[at] ?? '', { names, day }), block, last }] : [];
    });
    const ofOthers = all.filter(({ label }) => isForOthers(label) || /O/.test(shapeOf(label).shape)).flatMap(({ cut }) => cut);
    return all.flatMap(({ label, who, text, cut, block, last }) => {
      const groups = who ? payersIn(whoIn(who), names) : groupsIn(label, names);
      const said = `${label.replace(/:$/, '')}: ${who ? `${who}: ` : ''}${text}`;
      if (!groups || !isAge(label, [heads[0] ?? '', ...rows.map(({ cells }) => cells[0] ?? '')]) || !isOfPrices(seen, block) || said.length > MOST.said || timeOf(label, day) !== 'now' || besideOthers(cut, ofOthers) === 'no less') return [];
      return [{ groups, said, plain: [], isSettled: true, ...(who && IS_PROGRAM_NAME.test(label) && { told: `${who}: ${text}` }), score: 28 + Math.min(groups.length, 3) - said.length / 60, place: { said, block, last, isRow: true, list } }];
    });
  });
}

/** 'Reduced monthly*' and '$65', with the small print below the list: '*Open to students, teachers and nurses.' */
const IS_REDUCED = /^(?:[a-z-]+ ){0,2}(?:reduced|discount(?:ed)?|concessions?|special|community|access)\b[^$€£%]*?(?<star>[*†‡]+)$/i;
const IS_NOTE = /^([*†‡]+) ?(\p{L}.*)$/su;
const SAYS_WHO = /^(?:(?:this (?:rate|price)|these (?:rates|prices)|rates?|prices?|discounts?|reduced (?:rates?|prices?)|proof|id)[a-z ]{0,20} )?(?:is |are )?(?:available |open |offered |only |valid )*(?:to|for)\b[^G]{0,30}G|^(?:[a-z-]+ ){0,3}G/;
function starredRows(seen, all, { today }) {
  const notes = seen.blocks.flatMap((text, block) => (text.length <= LONGEST * 2 ? [IS_NOTE.exec(text)] : []).filter(Boolean).map(([, star, said]) => ({ star, said, block })));
  return !notes.length ? [] : all.flatMap((entry) => {
    const { star } = IS_REDUCED.exec(entry.label)?.groups ?? {};
    const note = star && notes.find((one) => one.star === star && one.block > entry.block);
    if (!note) return [];
    const { shape, groups } = shapeOf(note.said);
    const isFine = SAYS_WHO.test(shape) && !/[CPFNTXO?]/.test(shape) && !isAgainst(note.said, shape) && timeOf(note.said, dayIn(today)) === 'now';
    const said = `${entry.said} ${star}${note.said}`;
    if (!isFine || said.length > MOST.said || !isOfPrices(seen, entry.block)) return [];
    return [{ groups: [...new Set(groups)], said, plain: [], isSettled: true, score: 24 - said.length / 60, place: { said: entry.said, block: entry.block, last: entry.last, isRow: true } }];
  });
}

/** The name of a plan without the group and without what every plan is called: 'premium' of 'Lumora Premium Student'. */
const USUAL = /^(?:plans?|memberships?|subscriptions?|pass(?:es)?|tickets?|the|an?|our|for|and|or|individual|standard|regular|monthly|annual|yearly|\d.*)$/;
function baseOf(label, names) {
  const words = shapeOf(label).shape.replace(/[A-Z]/g, ' ').split(/[^\p{L}\p{N}+]+/u);
  return words.filter((word) => word.length > 1 && !USUAL.test(word) && !names.includes(word));
}

const IS_PLAN = /\b(?:plan|membership|subscription|premium|plus|pro|basic|access)\b/i;

/** How the price of a plan for a group compares with the ordinary plan, on whatever page that stands. Both must be for a month, or both for a year. */
function besidePlans({ label, cells }, plans, names) {
  const base = baseOf(label, names);
  const own = cells.map(({ price }) => price).filter(({ per }) => per);
  const others = plans.filter((plan) => !plan.who && !labelOf(plan).isOfGroup && !IS_NO_MEASURE.test(plan.label) &&
    (isForOthers(plan.label) || (base.length > 0 && base.every((word) => plan.label.toLowerCase().includes(word)))));
  const pricesOf = (all) => all.flatMap((plan) => plan.cells.map(({ price }) => price)).filter(({ per }) => per);
  if (others.length || base.length || !IS_PLAN.test(label)) return besideOthers(own, pricesOf(others));
  // 'The student plan' alone does not say which plan it stands for. When every plan is dearer, so is that one.
  return besideOthers(own, pricesOf(plans.filter((plan) => !plan.who && !labelOf(plan).isOfGroup && !IS_NO_MEASURE.test(plan.label) && IS_PLAN.test(plan.label))));
}

/** 'Lumora Premium costs $9.99 a month', 'Get Premium Student for only $5.99/month': the name of a plan and its price. */
const SAYS_PRICE = /(?:^|\b(?:get|join|try|choose|enjoy|upgrade to) )((?:our |the )?\p{L}[^$€£%:;,.!?]{1,50}?) (?:is|are|costs?|starts at|for|at)(?: (?:just|only|now))? ([$€£]\s?\d[\d,]*(?:\.\d\d)?(?: ?\/ ?| (?:an?|per|each|every) )[a-z]+)/giu;
const plansSaid = (text) => [...text.matchAll(SAYS_PRICE)].map(([, label, price]) => ({ label, isSaid: true, cells: [{ at: 1, head: '', text: price, price: pricesIn(price)[0] }] }));

/** The name of a plan as it can stand in a sentence, or undefined. One short word is none. */
function nameOf({ label }) {
  const name = label.toLowerCase().replace(/[:*†]+$/, '').trim();
  return name.length > 7 && /[ -]/.test(name) ? name : undefined;
}

/** So many names of things with a price are held against a sentence. The fullest of 40 real sites had 17. */
const MOST_NAMED = 300;
/** The names that stand for everybody in the lists of a site, and their prices. They are worked out once for all sentences. */
const NAMED = new WeakMap();
function namedIn(plans) {
  if (NAMED.has(plans)) return NAMED.get(plans);
  const named = new Map();
  for (const plan of plans) {
    const name = plan.who || plan.isSaid ? undefined : nameOf(plan);
    if (!name || (!named.has(name) && named.size === MOST_NAMED) || labelOf(plan).isOfGroup || IS_NO_MEASURE.test(plan.label)) continue;
    const prices = plan.cells.filter(({ head }) => !/\b(?:reduced|discount\w*|concessions?|half)\b/i.test(head) && !shapeOf(head).groups.length).map(({ price }) => price);
    const all = named.get(name) ?? new Map();
    for (const price of prices) all.set(JSON.stringify(price), price);
    named.set(name, all);
  }
  const found = [...named].map(([name, prices]) => ({ name, prices: [...prices.values()] }));
  NAMED.set(plans, found);
  return found;
}

/**
 * True when a sentence names something that stands with a dearer price in a list of this site: 'Teachers pay $6 every
 * 4 weeks for All Digital Access' beside a card 'All Digital Access' with $16 every 4 weeks.
 * @param {string} said
 * @param {import('./compare.mjs').Price[]} own
 * @param {Entry[]} plans
 */
export function isCheaperThing(said, own, plans) {
  const low = said.toLowerCase();
  const others = namedIn(plans).filter(({ name }) => low.includes(name)).flatMap(({ prices }) => prices);
  const alike = others.filter((other) => own.some((one) => one.per === other.per));
  return alike.length > 0 && besideOthers(own, alike) === 'less';
}

/**
 * The plans with their prices on all pages of a site, as its lists and its sentences name them.
 * @param {import('./html.mjs').Seen[]} pages
 * @returns {Entry[]}
 */
export const plansOn = (pages) => pages.flatMap((seen) => [
  ...entriesOf(seen),
  ...seen.blocks.filter((text) => text.length < 1_000 && /[$€£]/.test(text)).slice(0, 200).flatMap(sentencesIn).flatMap((said) => [
    ...plansSaid(said),
    ...(shapeOf(said).groups.length ? [] : othersIn(said).filter(({ per }) => per).map((price) => ({ label: 'Regular', cells: [{ at: 1, head: '', text: '', price }] })))
  ])
]);

/**
 * True when a sentence names the plan of a group with its price, and the same site has the ordinary plan at a dearer one.
 * @param {string} said
 * @param {string} group
 * @param {{ plans: Entry[], names: string[] }} about
 */
export const isCheaperPlan = (said, group, { plans, names }) => {
  const named = plansSaid(said).filter(({ label }) => groupsIn(label, names)?.includes(group));
  return named.some((plan) => besidePlans(plan, plans, names) === 'less');
};
