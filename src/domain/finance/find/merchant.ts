import type { Transaction } from '../types';
import { LONGEST, nameWords, readName } from './lineName';
import type { Named } from './lineName';
import { SHORT_FORMS } from './words';

/**
 * So many letters of a name count. Banks cut names off, some after 14 letters. On the made-up lines of the lab,
 * 12 letters put twice as many different shops together, and 18 or more gain nothing.
 */
const KEY_LETTERS = 14;
/** With these in front, the end of the name says which office it is, so more of it counts. */
const OFFICES = /^(?:CITY|STATE|COUNTY|TOWN|VILLAGE|UNIVERSITY) OF /;

const LONG_FORMS = new RegExp(Object.keys(SHORT_FORMS).sort((a, b) => b.length - a.length).join('|'), 'g');
const LONG_WORDS = Object.keys(SHORT_FORMS).filter(word => word.length > 6);
/** The last word is often cut off: 'UNIVERSI' is still a university. */
function shortOfCut(word: string): string {
  const long = word.length > 3 ? LONG_WORDS.find(whole => whole.startsWith(word)) : undefined;
  return long ? SHORT_FORMS[long] ?? word : word;
}

/** The letters of a name in one piece, because banks also lose spaces: 'STARLITELANES'. */
function squeeze(name: string): string {
  const words = nameWords(name);
  const last = words.pop() ?? '';
  return [...words, shortOfCut(last)].join('').replace(LONG_FORMS, word => SHORT_FORMS[word] ?? word)
    .slice(0, OFFICES.test(name) ? 2 * KEY_LETTERS : KEY_LETTERS);
}

function keyOfName({ kind, name }: Named): string {
  if (kind === 'company') return squeeze(name) || 'NOBODY';
  // both ways to write a name, 'WALKER,KATHERINE' and 'KATHERINE WALKER', give the same key
  if (kind === 'person') return 'PERSON ' + name.split(' ').sort().join(' ');
  return `${kind === 'bank' ? 'BANK' : 'NOBODY'} ${name}`.trim();
}

/**
 * The one spelling all lines of a merchant share, whatever the bank put around it:
 * 'SQ *STARLITE LANES 0423 AUSTIN TX' and 'STARLITE LANES AUSTIN TX 9981' both give 'STARLITELANES'.
 * A person begins with 'PERSON ', a line of the bank itself with 'BANK ', and a line that names nobody with 'NOBODY'.
 */
export const merchantKey = (description: string): string => keyOfName(readName(description));

/** What a key is about. Companies have no mark, because nearly all keys are companies. */
export function kindOfKey(key: string): Named['kind'] {
  if (key.startsWith('PERSON ')) return 'person';
  if (key.startsWith('BANK ')) return 'bank';
  return key === 'NOBODY' || key.startsWith('NOBODY ') ? 'nobody' : 'company';
}

/** All the bank wrote about a line. Some files have the shop in one text and the kind of payment in the other. */
export const bankWords = ({ description, memo }: Pick<Transaction, 'description' | 'memo'>): string =>
  (memo ? `${description.slice(0, LONGEST)} ${memo.slice(0, LONGEST)}` : description.slice(0, LONGEST));

interface Kept { description: string; company: string | undefined; key: string }
/** Working out a key takes a moment, and every finder needs all of them. They go when the rows go. */
const kept = new WeakMap<object, Kept>();

/** The key a line counts by: its company when somebody knows it, or else what the bank wrote. */
export function keyOf(row: Pick<Transaction, 'description' | 'company'>): string {
  const before = kept.get(row);
  if (before && before.description === row.description && before.company === row.company) return before.key;
  const key = (row.company && squeeze(row.company.toUpperCase())) || merchantKey(row.description);
  kept.set(row, { description: row.description, company: row.company, key });
  return key;
}

const BANK_NAMES: Readonly<Record<string, string>> = {
  FEE: 'Bank fee', 'ATM FEE': 'ATM fee', 'WIRE FEE': 'Wire fee', 'ATM WITHDRAWAL': 'ATM withdrawal', 'ATM DEPOSIT': 'ATM deposit',
  'OWN TRANSFER': 'Transfer between own accounts', 'CARD PAYMENT': 'Credit card payment'
};
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
/** 'STARLITE' becomes 'Starlite', while 'BMW' and 'CVS' stay: a word without a vowel is said letter by letter. */
const titled = (word: string): string => (/[AEIOUY]/.test(word) || word.length > 4 ? sentence(word) : word);

/** A name a person can read, for a line whose company nobody knows: 'Starlite Lanes'. */
export function plainName(description: string): string {
  const { kind, name } = readName(description);
  if (kind === 'bank') return BANK_NAMES[name] ?? sentence(name);
  if (kind === 'nobody') return name ? sentence(name) : description.replace(/\s+/g, ' ').trim() || 'No name';
  // banks lose the sign in 'TRADER JOE'S'
  const words = name.replace(/\.(?:COM|NET|ORG)\b(?!\/)/g, '').replace(/(?<=[A-Z]{2}) S(?= |$)/g, "'S").split(/[\s*]+/).filter(word => /[A-Z0-9]/.test(word));
  while (words.length > 1 && /^(?:INC|LLC|LLP|LTD|CORP)\.?$/.test(words[words.length - 1] ?? '')) words.pop();
  // 'AT&T' and 'H&M' stay as they are, and both parts of 'WAL-MART' begin with a capital
  return words.map(word => (word.includes('&') && word.length < 5 ? word : word.replace(/[A-Z0-9']+/g, titled))).join(' ');
}
