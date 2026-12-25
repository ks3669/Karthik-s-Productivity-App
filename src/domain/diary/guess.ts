import { GUESSES, type DiaryDetails } from './actions';

/** For each word a digit for every category, in the order of GUESSES. 3 says nothing, 6 a lot, 0 a lot against it. */
export interface GuessTable { step: number; digits: ReadonlyMap<string, string> }

/** Opens the table as it is saved: "dentist2036231 milk2264332", all words in one text. */
export function openGuessTable({ step, words }: { step: number; words: string }): GuessTable {
  const at = -GUESSES.length;
  return { step, digits: new Map(words.split(' ').map((entry) => [entry.slice(0, at), entry.slice(at)])) };
}

/** Other forms of a word in the table: "groceries" is "grocery", and "parked" is "park". */
const ENDINGS = [['ies', 'y'], ['s', ''], ['es', ''], ['ing', ''], ['ed', '']] as const;

/**
 * What a task is most likely about, from the words of its title, and how sure that is, in tens of
 * percent. Each word adds its points once. Without a word from the table there is no guess.
 */
export function guessCategory(title: string, { step, digits }: GuessTable): Pick<DiaryDetails, 'guess' | 'sure'> {
  const known = new Set<string>();
  for (const [found] of title.toLowerCase().matchAll(/[a-z][a-z']+/g)) {
    const word = found.replace(/'s?$/, '');
    const forms = ENDINGS.filter(([end]) => word.endsWith(end)).map(([end, instead]) => word.slice(0, -end.length) + instead);
    const form = [word, ...forms].find((one) => digits.has(one));
    if (form) known.add(form);
  }
  if (!known.size) return {};
  const shares = GUESSES.map((_, at) =>
    Math.exp([...known].reduce((points, word) => points + (Number(digits.get(word)![at]) - 3) * step, 0)));
  const most = Math.max(...shares);
  const sure = most / shares.reduce((sum, share) => sum + share, 0);
  return { guess: GUESSES[shares.indexOf(most)], sure: Math.round(sure * 10) * 10 };
}
