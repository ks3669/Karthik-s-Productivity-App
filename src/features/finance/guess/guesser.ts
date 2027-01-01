import { CATEGORIES, type Cents, type Guess } from '../../../domain/finance/types';
import { companyFinder, type Company } from './companies';
import { CHOOSER_LINE, CHOOSER_NAME, LINE_PLACES, closeness, makeChooser, makeReader } from './network';
import { LONGEST_LINE, letterNumbers, lineText, modelText } from './text';
import { readWeights } from './weights';

/** What the guesser needs of a line: the bank's words and the amount (only its sign is read). */
export interface LineToGuess {
  description: string;
  amount: Cents;
}

/** The three files as they were downloaded. */
export interface GuesserFiles {
  reader: ArrayBuffer;
  names: ArrayBuffer;
  companies: ArrayBuffer;
}

export type Guesser = (lines: readonly LineToGuess[], onLine?: (done: number) => void) => Guess[];

/** Works something out once for each text and remembers it. */
function once<T>(work: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    if (!known.has(text)) known.set(text, work(text));
    return known.get(text)!;
  };
}

/**
 * Where the reader is less sure than this, a company of the list may say what kind of spending it is. 0 switches it
 * off, and then only the reader counts. It is off: with 0.6 it helped on the open half of our exam (93 right, 2 wrong
 * of 100) but on the hidden half, scored once, it was worse than the reader alone (89 right, 6 wrong against 90 and 4).
 */
export const LIST_CATEGORY_BELOW = 0;

/**
 * An office of the state is the exception. The reader never learned names like USCIS and guessed anything for them, also
 * Health. So where it is less sure than this, the list says Government & Taxes. Above it the reader keeps the last word:
 * in 'RIVER RIDGE ESTA' it knows the rent of an estate, and the list would see the travel permit ESTA.
 */
const OFFICE_BELOW = 0.8;

/** Only for money that goes out, for an office pays salaries too. And no city: it also sends bills for water and has a zoo. */
const isPaidOffice = ({ key, category }: Company, amount: Cents) => category === 'Government & Taxes' && amount < 0 && !key.startsWith('CITY OF ');

/**
 * Puts the parts together: the list proposes the companies that stand in a line, the chooser takes the closest one, and
 * the reader says what kind of spending the line is. `bar` is how sure the reader has to be before its answer counts.
 */
export function makeGuesser(files: GuesserFiles, bar: number, listBelow = LIST_CATEGORY_BELOW): Guesser {
  const startReading = makeReader(readWeights(files.reader));
  const choose = makeChooser(readWeights(files.names));
  const finder = companyFinder(new TextDecoder().decode(files.companies));
  const nameNumbers = once((name) => choose(letterNumbers(name, CHOOSER_NAME), CHOOSER_NAME));

  function pick(standing: Company[], line: () => Float32Array): Company | undefined {
    let best: Company | undefined;
    // Below zero a line has less in common with the name than with any other: 'KING COUNTY METRO' is not the shop Metro.
    // So also the only name that stands there can be refused. Not every wrong one is: 'ZELLE TO SAM TARGET' gets the shop.
    let most = 0;
    for (const one of standing) {
      const close = closeness(line(), nameNumbers(one.key));
      if (close >= most) [best, most] = [one, close];
    }
    return best;
  }

  return (lines, onLine) => {
    // Kept for one call only, so nothing of the lines stays.
    const read = startReading();
    const readerSays = once((text) => {
      const shares = read(letterNumbers(text, LINE_PLACES));
      const sure = Math.max(...shares);
      return { sure, category: CATEGORIES[shares.indexOf(sure)] };
    });
    const lineNumbers = once((text) => choose(letterNumbers(text, CHOOSER_LINE), CHOOSER_LINE));

    return lines.map(({ description: all, amount }, i) => {
      const description = all.slice(0, LONGEST_LINE);
      const text = modelText(description, amount);
      const company = pick(finder.standing(description), () => lineNumbers(lineText(text)));
      const { sure, category } = readerSays(text);
      // The list only proposes. The chooser can refuse every name, also the only one, so a model decides each company.
      // The category of the list is switched off as shipped (`LIST_CATEGORY_BELOW`). Then only the reader says one, but for offices.
      const guess: Guess = company ? { company: company.name, companyBy: 'model' } : {};
      const below = company && isPaidOffice(company, amount) ? Math.max(listBelow, OFFICE_BELOW) : listBelow;
      if (company?.category && sure < below) Object.assign(guess, { category: company.category, categoryBy: 'model' });
      else if (category && category !== 'Unclear' && sure >= bar) Object.assign(guess, { category, categoryBy: 'model' });
      onLine?.(i + 1);
      return guess;
    });
  };
}
