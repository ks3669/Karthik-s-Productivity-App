import type { AccountKind, FileAccount, FileProblem, StatementFile, StatementLine } from '../types';

/** No statement of a person has more lines, and more would only stop the page from answering. */
export const MOST_LINES = 50_000;

export const TOO_LONG =
  'This file has more than 50,000 lines. Download a shorter time from your bank, for example one year, and take in one file after the other.';

export const severalAccounts = (count: number) =>
  `This file holds ${count} accounts. Download each account as a file of its own, so that they stay apart.`;

/** For our own list as a file. One import goes under one account, so all money would count again there. */
export const mixedAccounts = (count: number) =>
  `This file holds the lines of ${count} accounts, which would all end up in one, so restore a backup (JSON) instead: it brings everything back.`;

/** The words of a payment are never longer, whoever wrote the file. What looks at them later would take too long. */
export const LONGEST_WORDS = 1_000;
/** No other text is longer than this, also not what a person wrote. A backup with a longer one would be refused. */
export const LONGEST_TEXT = 20_000;

/** A text of the file on one line and without signs that nobody can see. Everything else stays as the bank wrote it. */
export const oneLine = (text: string) => text.slice(0, LONGEST_WORDS).replace(/[\t\n\r\p{Zl}\p{Zp}]+/gu, ' ').replace(/\p{Cc}/gu, '').trim();

/** The second text of a line, without the advertising that US Bank puts in front of it in every file. */
export const memoText = (text: string) => oneLine(text).replace(/^download from usbank\.com\.?\s*/i, '');

/** At most the last four digits of an account number, or nothing when there are too few to tell accounts apart. */
export function lastDigitsOf(number: string): string | undefined {
  const digits = number.slice(-40).replace(/\D/g, '').slice(-4);
  return digits.length >= 3 ? digits : undefined;
}

/** The number of a check, or nothing for the zeros some banks write when there was no check. */
export const checkOf = (number: string) => (/[1-9a-z]/i.test(number) ? number.trim().slice(0, 40) : undefined);

const KIND_WORDS: Record<AccountKind, string> = { checking: ' checking', savings: ' savings', card: ' card', other: '' };

/** For the person: 'Chase card, CSV'. */
export function formatOf({ bank, kind }: FileAccount, written: string): string {
  if (!bank) return written;
  return `${bank}${/card$/i.test(bank) || !kind ? '' : KIND_WORDS[kind]}, ${written}`;
}

/** Banks list the newest line first or last. Here the oldest comes first, and lines of one day keep the order they happened in. */
export function oldestFirst(lines: readonly StatementLine[]): StatementLine[] {
  let falls = 0;
  lines.forEach(({ date }, at) => {
    const before = lines[at - 1]?.date ?? date;
    if (date < before) falls += 1;
    if (date > before) falls -= 1;
  });
  const inOrder = falls > 0 ? [...lines].reverse() : [...lines];
  return inOrder.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

type Skipped = StatementFile['skipped'];

/** The finished file, or a problem when not one line could be read. */
export function finish(format: string, account: FileAccount, lines: readonly StatementLine[], skipped: Skipped): StatementFile | FileProblem {
  const [first] = skipped;
  if (lines.length) return { format, account, lines: oldestFirst(lines), skipped };
  if (!first) return { problem: 'There are no payments in this file. Choose a longer time at your bank and download it again.' };
  return { problem: `No payment in this file could be read. Row ${first.row}: ${first.why}` };
}
