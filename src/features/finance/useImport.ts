import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveUserScopeId } from '../../core/storage/scope';
import { uid } from '../../core/utils/uid';
import { addStatement, guessKind, readBackup, readPages, readStatement, span, type Added, type Check } from '../../domain/finance/read';
import type { Account, AccountKind, FileAccount, FinanceData, StatementFile } from '../../domain/finance/types';
import { accountName, accountWords, fromWords, madeName } from './accountNames';
import { isBackup, readFile } from './readFile';

/** A file that was read and waits for a yes. */
export interface Found {
  fileName: string;
  /** A PDF comes with what its own balances say about its lines. */
  file: StatementFile & { check?: Check };
  /** The account that is made for it when the person chooses a new one. */
  fresh: Account;
  /** The file does not say if it is from a bank account or a credit card, so the kind of `fresh` is only guessed. */
  isGuessed: boolean;
}

/** What the file says about its account. Only our own list as a file has a name, and all it knows stands in there. */
const saidBy = ({ account }: StatementFile): FileAccount => (account.name?.trim() ? fromWords(account.name.trim()) : account);

/** The kind that the file itself names. */
const saidKind = ({ kind }: FileAccount): AccountKind | undefined => (kind === 'other' ? undefined : kind);

/** What the file calls its account, or the name we make for it: 'Bank account ··4821'. */
export function suggestedName(file: StatementFile, kind: AccountKind): string {
  const said = saidBy(file);
  return said.name ?? madeName({ ...said, kind });
}

/** Names are the same with other capitals, and with other spaces: a file keeps no line breaks. */
const plain = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The account with this name in our own list as a file. That is the name on the page, or in a list from before the one that
 * is saved: 'Chase checking' is now called 'Bank account ··4821'.
 */
function accountNamed(accounts: readonly Account[], name: string): Account | undefined {
  const words = plain(name);
  return accounts.find((one) => plain(accountWords(one)) === words) ?? accounts.find((one) => plain(one.name) === words);
}

/**
 * The account this file belongs to, when it was there before: the same digits, or the same name when a file has none.
 * A file that names neither its bank nor its account could be from anywhere, so nothing is chosen for it.
 */
export function knownAccount(accounts: readonly Account[], file: StatementFile, name: string): Account | undefined {
  const named = file.account.name?.trim() && accountNamed(accounts, file.account.name);
  if (named) return named;
  const said = saidBy(file);
  const kind = saidKind(said);
  // A person can have made savings of it, but a card and an account with the same digits are two.
  if (said.lastDigits) return accounts.find((one) => one.lastDigits === said.lastDigits && (!kind || (one.kind === 'card') === (kind === 'card')));
  if (!said.bank?.trim() && !said.name) return undefined;
  return accounts.find((one) => accountName(one).toLowerCase() === name.toLowerCase());
}

/** A name that no account has yet: 'Bank account', then 'Bank account 2'. */
export function freeName(accounts: readonly Account[], name: string): string {
  const taken = new Set(accounts.map((one) => accountName(one).toLowerCase()));
  let free = name;
  for (let number = 2; taken.has(free.toLowerCase()); number += 1) free = `${name} ${number}`;
  return free;
}

/** A file that was read, with the account that would be made for it. */
export function foundIn(file: Found['file'], fileName: string): Found {
  const account = saidBy(file);
  const { lastDigits } = account;
  const said = saidKind(account);
  const kind = said ?? guessKind(file.lines);
  return { fileName, file, isGuessed: !said, fresh: { id: uid(), name: suggestedName(file, kind), kind, ...(lastDigits ? { lastDigits } : {}) } };
}

/** The data with this file under this account. A new account comes along with its first file. */
export function withFile(data: FinanceData, { file, fileName }: Found, account: Account, now: number): Added {
  const isThere = data.accounts.some(({ id }) => id === account.id);
  return addStatement(isThere ? data : { ...data, accounts: [...data.accounts, account] }, file, account.id, fileName, now);
}

/** Taking in a file: it is read in the page, and nothing is saved before somebody says so. */
export function useImport() {
  const [found, setFound] = useState<Found | null>(null);
  /** A backup of ours that waits for a yes. */
  const [backup, setBackup] = useState<FinanceData | null>(null);
  const [problem, setProblem] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  // Only the file that was chosen last counts.
  const turn = useRef(0);
  const close = useCallback(() => {
    turn.current += 1;
    setFound(null);
    setBackup(null);
    setIsBusy(false);
  }, []);
  useEffect(() => () => { turn.current += 1; }, []);

  const open = useCallback(async (chosen: File) => {
    const mine = (turn.current += 1);
    const who = getActiveUserScopeId();
    setProblem('');
    setFound(null);
    setBackup(null);
    setIsBusy(true);
    const text = await readFile(chosen);
    // A large file holds up the page for a moment, so the words that say so are drawn first.
    await new Promise((resolve) => { setTimeout(resolve); });
    if (mine !== turn.current || who !== getActiveUserScopeId()) return;
    setIsBusy(false);
    if (typeof text === 'string' && isBackup(chosen)) {
      const saved = readBackup(text);
      return 'problem' in saved ? setProblem(saved.problem) : setBackup(saved);
    }
    const file = typeof text === 'string' ? readStatement(text, chosen.name) : 'problem' in text ? text : readPages(text);
    if ('problem' in file) return setProblem(file.problem);
    if (!file.lines.length) return setProblem('There are no lines in this file.');
    setFound(foundIn(file, chosen.name));
  }, []);

  return { found, backup, problem, isBusy, open, close, forgetProblem: useCallback(() => setProblem(''), []) };
}

export const spanOf = ({ file }: Found) => span(file.lines);
