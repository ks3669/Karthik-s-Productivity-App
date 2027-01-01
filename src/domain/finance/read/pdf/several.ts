import { amountsIn } from './amounts';
import { NO_ACCOUNT } from './kind';
import { dayAt } from './period';
import { cellsOf, type PaperRow } from './rows';

/** What a few words call an account: its kind, its number, or both. */
interface Name {
  kind?: 'checking' | 'savings';
  number?: string;
}

/** A name is short. Anything longer is a sentence about some other account. */
const LONGEST_NAME = 8;
const MOST_LETTERS = 100;
/** An account that only helps out this one, or a card of it. */
const OTHER = /\b(?:overdraft|protection|linked|transfers?|from|to|card|phone|call)\b/i;
const PHONE = /\b\d{3}[-.]\d{3}[-.]\d{4}\b/;
/** 'Checking activity, October 2026' has no number. */
const YEAR = /(?:[/,]|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?)\s*(?:19|20)\d{2}$/i;
const AMOUNT_ON = /[\s$]*-?[\d,]*\.\d{2}.*$/;

function nameIn(all: string): Name {
  if (all.length > MOST_LETTERS) return {};
  const text = all.replace(NO_ACCOUNT, ' ').trim();
  if (text.split(' ').length > LONGEST_NAME || OTHER.test(text) || PHONE.test(text)) return {};
  const [isChecking, isSavings] = [/\bchecking\b|\bshare draft\b/i.test(text), /\bsavings\b|\bmoney market\b|\bcertificate\b/i.test(text)];
  const kind = isChecking === isSavings ? undefined : isChecking ? 'checking' as const : 'savings' as const;
  const named = text.replace(AMOUNT_ON, '');
  const number = (kind || /\b(?:account|acct)\b/i.test(text)) && !YEAR.test(named) ? /\d{4}$/.exec(named)?.[0] : undefined;
  return { ...(kind ? { kind } : {}), ...(number ? { number } : {}) };
}

/** The names of one sort that stand above some lines, since the lines before them. */
class Named {
  private readonly seen = new Map<string, number>();
  private now = new Set<string>();
  private last?: string;
  /** All that have lines below them. */
  readonly withLines = new Set<string>();
  /** Two were named one after the other, and it is open to which of them the lines belong. */
  isOpen = false;

  add(name: string | undefined) {
    if (!name) return;
    this.seen.set(name, (this.seen.get(name) ?? 0) + 1);
    this.now.add(name);
    this.last = name;
  }

  takeLine() {
    if (!this.last) return;
    // a list of all accounts stands on top, and the one whose lines follow is named once more
    if (this.now.size > 1 && this.seen.get(this.last) === 1) this.isOpen = true;
    this.withLines.add(this.last);
    this.now = new Set();
  }
}

/**
 * How many accounts the lines belong to, by the names that stand above them, and whether that is open. `rows` are all rows
 * of the paper, and `lines` are the ones where a payment begins. Those of the payments have no words here.
 */
export function accountsNamed(rows: readonly PaperRow[], lines: ReadonlySet<number>): { many: number; isOpen: boolean } {
  const [kinds, numbers] = [new Named(), new Named()];
  /** The accounts that have an amount of their own, as in a list of all accounts. */
  let listed = new Set<string>();
  let isListOnly = false;
  rows.forEach((row, at) => {
    if (lines.has(at)) {
      kinds.takeLine();
      numbers.takeLine();
      isListOnly ||= listed.size > 1;
      return;
    }
    const texts = row.words.map(({ text }) => text);
    if (!texts.length || dayAt(texts, 0)) return;
    const hasAmount = amountsIn(row.words).length > 0;
    for (const { text } of hasAmount ? [row] : cellsOf(row)) {
      const { kind, number } = nameIn(text);
      if (!kind && !number) continue;
      if (hasAmount) listed.add(number ?? kind ?? '');
      else {
        kinds.add(kind);
        numbers.add(number);
        // from here on the lines have a name of their own
        listed = new Set();
      }
    }
  });
  const many = Math.max(1, kinds.withLines.size, numbers.withLines.size, isListOnly ? listed.size : 1);
  return { many, isOpen: many === 1 && (kinds.isOpen || numbers.isOpen) };
}
