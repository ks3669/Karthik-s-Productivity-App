import { amountsIn, type Amount } from './amounts';
import { dayAt, type Written } from './period';
import type { Piece } from './rows';
import { TOTAL } from './titles';

/** A check in a list of checks. */
export interface PaidCheck {
  number: string;
  day: Written;
  amount: Amount;
}

/** A star says that some checks are missing in between, and a small letter how the bank keeps its picture. */
const CHECK = /^[#*]?\d{2,10}[*^]*[a-z]?$/;
const MARK = /^(?:[*^\u2020]+|[a-z])$/;
/** The number the bank gave to the payment. It is longer than the one of a check. */
const REFERENCE = /^\d{5,}$/;

/** What was found of one check so far, and the word behind it. */
interface Found extends Partial<PaidCheck> {
  to: number;
}

/** The check with the next word, or nothing when this word belongs to no check or to the next one. */
function withNext(found: Found, texts: readonly string[], amounts: ReadonlyMap<number, Amount>): Found | undefined {
  const { to, number, day, amount } = found;
  const text = texts[to] ?? '';
  const money = amounts.get(to);
  if (money) return amount ? undefined : { ...found, amount: money, to: money.to };
  const date = dayAt(texts, to);
  if (date) return day ? undefined : { ...found, day: date.day, to: date.to };
  if (number === undefined) return CHECK.test(text) ? { ...found, number: text.replace(/\D/g, ''), to: to + 1 } : undefined;
  const isReference = REFERENCE.test(text) && (!day || !amount || to + 1 === texts.length || CHECK.test(texts[to + 1] ?? ''));
  return isReference || MARK.test(text) ? { ...found, to: to + 1 } : undefined;
}

/**
 * The checks of a row. They can stand side by side, each with its number, day and amount in any order, and the total can
 * stand behind the last one. Nothing when the row holds anything else.
 */
export function checksIn(words: readonly Piece[]): PaidCheck[] {
  const texts = words.map(({ text }) => text);
  const amounts = new Map(amountsIn(words).map((amount) => [amount.from, amount]));
  const checks: PaidCheck[] = [];
  for (let at = 0; at < words.length;) {
    let found: Found = { to: at };
    for (let next: Found | undefined = found; next; next = found.to < words.length ? withNext(found, texts, amounts) : undefined) found = next;
    const { number, day, amount, to } = found;
    if (!number || !day || !amount) return checks.length && TOTAL.test(texts.slice(at).join(' ')) ? checks : [];
    checks.push({ number, day, amount });
    at = to;
  }
  return checks;
}
