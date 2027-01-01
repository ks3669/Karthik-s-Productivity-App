import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveUserScopeId } from '../../core/storage/scope';
import { uid } from '../../core/utils/uid';
import { addStatement, readBackup, readPages, readStatement, span, type Added, type Check } from '../../domain/finance/read';
import type { Account, FinanceData, StatementFile } from '../../domain/finance/types';
import { isBackup, readFile } from './readFile';

/** A file that was read and waits for a yes. */
export interface Found {
  fileName: string;
  /** A PDF comes with what its own balances say about its lines. */
  file: StatementFile & { check?: Check };
  /** The account that is made for it when the person chooses a new one. */
  fresh: Account;
}

/** What the file calls its account: 'Chase checking'. */
export function suggestedName({ account }: StatementFile): string {
  if (account.name?.trim()) return account.name.trim();
  const kind = account.kind && account.kind !== 'other' ? account.kind : 'account';
  const words = [account.bank?.trim(), kind].filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The account this file belongs to, when it was there before: the same digits, or the same name when a file has none.
 * A file that names neither its bank nor its account could be from anywhere, so nothing is chosen for it.
 */
export function knownAccount(accounts: readonly Account[], { account }: StatementFile, name: string): Account | undefined {
  const { lastDigits, kind } = account;
  if (lastDigits) return accounts.find((one) => one.lastDigits === lastDigits && (!kind || one.kind === kind));
  if (!account.bank?.trim() && !account.name?.trim()) return undefined;
  return accounts.find((one) => one.name.toLowerCase() === name.toLowerCase());
}

/** A name that no account has yet: 'Account', then 'Account 2'. */
export function freeName(accounts: readonly Account[], name: string): string {
  const taken = new Set(accounts.map((one) => one.name.toLowerCase()));
  let free = name;
  for (let number = 2; taken.has(free.toLowerCase()); number += 1) free = `${name} ${number}`;
  return free;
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
    const { kind = 'other', lastDigits } = file.account;
    setFound({ fileName: chosen.name, file, fresh: { id: uid(), name: suggestedName(file), kind, ...(lastDigits ? { lastDigits } : {}) } });
  }, []);

  return { found, backup, problem, isBusy, open, close, forgetProblem: useCallback(() => setProblem(''), []) };
}

export const spanOf = ({ file }: Found) => span(file.lines);
