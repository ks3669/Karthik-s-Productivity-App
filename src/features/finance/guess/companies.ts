import { CATEGORIES, type Category } from '../../../domain/finance/types';
import { key } from './text';

export interface Company {
  /** The spelling it is looked up in: 'WHOLE FOODS MARKET'. */
  key: string;
  /** As people write it: 'Whole Foods Market'. */
  name: string;
  /** What kind of spending it is, when all sources of the list agree. */
  category?: Category;
}

export interface CompanyFinder {
  /** Every company of the list whose name stands in the line word for word. */
  standing: (description: string) => Company[];
}

/**
 * One line of the file: 'HNetflix'. The first sign is the category, A for the first of `CATEGORIES`, B for the second
 * and so on, and '-' when nobody knows. The name follows right behind it.
 */
export function readCompany(row: string): Company {
  const name = row.slice(1);
  return { key: key(name), name, category: CATEGORIES[row.charCodeAt(0) - 'A'.charCodeAt(0)] };
}

/** Money sent to a person, or from one. There 'WENDY S' is somebody with the initial S, and not the restaurant. */
export const PERSON_PAID = /\b(?:ZELLE|ZEL|VENMO|CASH ?APP|SQC|TRANSFER (?:TO|FROM))\b/;

/**
 * The ways a line can be read when a name is looked for in it. `key` drops dots, which is right for 'U.S. BANK', but in
 * 'NETFLIX.COM' the dot stands between two words. And many banks lose the apostrophe: 'TRADER JOE S' is Trader Joe's.
 */
function spellings(description: string): Set<string> {
  const texts = [key(description), key(description.replaceAll('.', ' '))];
  if (texts.some((text) => PERSON_PAID.test(text))) return new Set(texts);
  return new Set([...texts, ...texts.map((text) => text.replace(/([A-Z]{2}) S(?= |$)/g, '$1S'))]);
}

export function companyFinder(list: string): CompanyFinder {
  const byFirstWord = new Map<string, Company[]>();
  for (const row of list.split('\n')) {
    if (!row) continue;
    const company = readCompany(row);
    const first = company.key.split(' ', 1)[0]!;
    const others = byFirstWord.get(first);
    if (others) others.push(company);
    else byFirstWord.set(first, [company]);
  }
  return {
    standing(description) {
      const found = new Set<Company>();
      for (const text of spellings(description)) {
        for (const word of new Set(text.split(' '))) {
          for (const company of byFirstWord.get(word) ?? []) if (` ${text} `.includes(` ${company.key} `)) found.add(company);
        }
      }
      return [...found];
    }
  };
}
