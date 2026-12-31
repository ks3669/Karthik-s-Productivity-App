import type { Series, Transaction } from '../types';
import { keyOf, kindOfKey, plainName } from './merchant';

/** What stands in for a name that must stay on the device. */
const NO_NAME = 'Payment';
/** A digit of any script, or an address for mail. A word with one of them can be a number of an account or of a person. */
const PRIVATE = /[\p{N}@]/u;

/** Words that stood around a number and say nothing without it. */
const LEFT_OVER = /(?:(?:^| )(?:acct|account|autopay|card|conf|ref|id))+$/i;

/** A line, or a series as `findSeries` gives it. A series knows its company as well, although its type does not say so. */
type Nameable = Pick<Transaction, 'description' | 'company'> | (Pick<Series, 'key' | 'name'> & { company?: string });

/**
 * The only name that may leave Finance, as the title of a reminder or a note. Those go to the account of the person, and
 * the lines of a statement never do. It is the company when somebody knows it. Otherwise it is what the bank wrote about
 * the company, without any word that has a digit in it. People who got or sent money are not named: the page about
 * privacy promises that only the name of a company goes along.
 */
export function nameToShare(from: Nameable): string {
  if (from.company?.trim()) return from.company.trim();
  const [key, name] = 'key' in from ? [from.key, from.name] : [keyOf(from), plainName(from.description)];
  const kind = kindOfKey(key);
  if (kind === 'nobody' || kind === 'person') return NO_NAME;
  const words = name.split(/\s+/).filter(word => word && !PRIVATE.test(word)).join(' ').replace(LEFT_OVER, '');
  return /\p{L}.*\p{L}/u.test(words) ? words : NO_NAME;
}
