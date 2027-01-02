import { keyOf, kindOfKey, merchantKey, nameToShare } from '../../../domain/finance/find';
import type { Transaction } from '../../../domain/finance/types';
import { isName } from './types';

/** Whether the bank itself says that this line is about a company. Somebody can have written a name of their own on any line. */
const isOfCompany = ({ description }: Transaction): boolean => !['person', 'bank'].includes(kindOfKey(merchantKey(description)));

/**
 * The company that all these lines are about, by the only name that may leave Finance. Null when there are several, when
 * it is a person or the bank itself, and when nothing was paid to it: then there is no price to look for.
 */
export function companyOf(lines: readonly Transaction[]): string | null {
  const first = lines.find(({ company }) => company) ?? lines[0];
  if (!first) return null;
  const key = keyOf(first);
  if (kindOfKey(key) !== 'company' || !lines.every((line) => keyOf(line) === key && isOfCompany(line))) return null;
  if (!lines.some(({ amount }) => amount < 0)) return null;
  const name = nameToShare(first);
  return name !== 'Payment' && isName(name) ? name : null;
}
