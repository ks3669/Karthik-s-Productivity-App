import type { Named } from './lineName';
import { MEMO_WORDS } from './words';

const ZELLE = /^(?:ONLINE )?ZELLE\b\s*(?:INSTANT PMT|PAYMENT|MONEY|TRANSFER|DEBIT|CREDIT|PMT)?\s*(?:SENT|RECEIVED)?\s*(?:TO|FROM)?\b\s*|^ZEL\s*\*\s*/;
/** 'ONLINE TRANSFER TO KATHERINE WALKER'. Transfers between own accounts are taken out before. */
const TRANSFER = /^(?:(?:ONLINE|BANKING|INTERNET|MOBILE|RECURRING|SCHEDULED|MONEY|WIRE)\s+)*TRANSFER (?:TO|FROM)\s+/;
const WALLET = /\b(?:VENMO|CASH APP|SQC)\s*\*\s*|\bPAYPAL(?: INST XFER| ?\*)\s*(?=[A-Z'-]+,[A-Z'-]+)/;

/** Everything behind the name: a memo, a reference, a day, or a city behind a card payment. */
function untilMark(text: string): { name: string; cut: boolean } {
  const marked = text
    .replace(/^CONF#?\s*\w+\s*;?\s*/, '')
    .split(/\s+FOR\s+["“]|\s*\bMEMO:|\s+-\s+|;|\s+ON \d\d\/\d\d|\s+REF\s*#|\s+CONF#|\*/)[0] ?? '';
  const words = marked.trim().split(/\s+/);
  const reference = words.findIndex(word => /\d/.test(word));
  const name = reference < 0 ? words : words.slice(0, reference);
  return { name: name.join(' '), cut: reference > 0 || marked.length < text.length };
}

/** 'WALKER,KATHERINE' and 'KATHERINE WALKER' are the same person. */
function nameWords(text: string, cut: boolean): string[] {
  const [last, first] = text.split(/\s*,\s*/);
  const words = (first ? `${first} ${last}` : text).replace(/[^A-Z' -]/g, ' ').trim().split(/\s+/).filter(Boolean);
  // without a mark between the name and the memo, the name ends where the memo begins, and at the latest after two words
  const memo = words.findIndex((word, at) => at > 0 && MEMO_WORDS.has(word));
  if (!cut && memo > 0) return words.slice(0, memo);
  return words.slice(0, cut || words.length < 4 ? 4 : 2);
}

/** Money sent to somebody, or from somebody. Null when the line is no such transfer. */
export function personLine(line: string): Named | null {
  const zelle = ZELLE.test(line) || TRANSFER.test(line);
  const wallet = zelle ? null : WALLET.exec(line);
  if (!zelle && !wallet) return null;
  const { name, cut } = untilMark(wallet ? line.slice(wallet.index + wallet[0].length) : line.replace(ZELLE, '').replace(TRANSFER, ''));
  const words = nameWords(name, cut || !!wallet);
  if (!words.length) return { kind: 'nobody', name: zelle ? 'ZELLE' : 'WALLET' };
  return { kind: 'person', name: words.join(' ') };
}
