import { guessKind, isBankName } from '../../domain/finance/read';
import type { Account, AccountKind, FileAccount, FinanceData } from '../../domain/finance/types';

/** How the page calls each kind of account. With 'other' nobody has said yet which kind it is. */
export const KIND_NAMES: Record<AccountKind, string> = { checking: 'Bank account', savings: 'Savings account', card: 'Credit card', other: 'Account' };

/** How a name that we made ends. The second word is from before the accounts had a row of their own: 'Chase checking'. */
const ENDINGS: Record<AccountKind, readonly string[]> = {
  checking: ['bank account', 'checking', 'account'], savings: ['savings account', 'savings', 'account'], card: ['credit card', 'card', 'account'], other: ['account']
};

/** 'Bank account ··4821', and without the digits the bank has to tell it from the others: 'Chase credit card'. */
export function madeName({ bank = '', kind = 'other', lastDigits }: Pick<FileAccount, 'bank' | 'kind' | 'lastDigits'>): string {
  const words = KIND_NAMES[kind];
  if (lastDigits) return `${words} ··${lastDigits}`;
  if (!bank.trim()) return words;
  // 'Apple Card' says it already, and 'US Bank account' is enough
  if (kind === 'card' && /card$/i.test(bank)) return bank;
  return `${bank} ${kind === 'checking' && /bank$/i.test(bank) ? 'account' : words.toLowerCase()}`;
}

/** What a name that we made is made of, or nothing for a name that a person or a bank has written. */
interface Parts {
  bank: string;
  number: string;
  /** The name itself says which kind it is. 'Account' does not. */
  saysKind: boolean;
}

function partsOf({ name, kind }: Pick<Account, 'name' | 'kind'>): Parts | undefined {
  const [, words = '', number = ''] = /^(.*?)( \d{1,2})?$/.exec(name.replace(/ ··\d{1,4}(?= \d{1,2}$|$)/, '')) ?? [];
  if (kind === 'card' && /card$/i.test(words) && isBankName(words)) return { bank: words, number, saysKind: true };
  for (const ending of ENDINGS[kind]) {
    if (!words.toLowerCase().endsWith(ending)) continue;
    const bank = words.slice(0, -ending.length).trim();
    if (!bank || isBankName(bank)) return { bank, number, saysKind: ending !== 'account' };
  }
  return undefined;
}

type Named = Pick<Account, 'name' | 'kind' | 'lastDigits'>;

/** The name as it would be for an account of this kind. */
function nameAs(account: Named, kind: AccountKind): string {
  const parts = partsOf(account);
  if (!parts) return account.name;
  // 'Chase checking 2' was the second one of its name. With its digits it needs no number any more.
  const number = account.lastDigits && !account.name.includes('··') ? '' : parts.number;
  return madeName({ ...account, kind, bank: parts.bank }) + number;
}

/**
 * The name of an account as the page shows it everywhere. The person's own name wins. A name that we made says the kind,
 * also when the account is from before we said it like this.
 */
export const accountName = (account: Named): string => nameAs(account, account.kind);

/** 'Everyday ··1234'. The digits are left out when the name has them already. */
export function accountWords(account: Named): string {
  const name = accountName(account);
  return account.lastDigits && !name.includes(account.lastDigits) ? `${name} ··${account.lastDigits}` : name;
}

const SAID_KINDS = ['checking', 'savings', 'card'] as const;

/**
 * What `accountWords` says about an account, the other way round: our own list as a file has nothing else of it. Without
 * the digits a later file of the bank would not find this account again. The kind is left open for a person's own name.
 */
export function fromWords(words: string): FileAccount & { name: string } {
  const kind = SAID_KINDS.find((one) => partsOf({ name: words, kind: one })?.saysKind);
  const [end, lastDigits] = / ··(\d{1,4})(?= \d{1,2}$|$)/.exec(words) ?? [];
  const isMade = partsOf({ name: words, kind: kind ?? 'other' }) !== undefined;
  return { name: end && !isMade ? words.replace(end, '') : words, ...(kind ? { kind } : {}), ...(lastDigits ? { lastDigits } : {}) };
}

/** The account as another kind. A name that we made goes along, and a name of the person stays. */
export const withKind = (account: Account, kind: AccountKind): Account => ({ ...account, kind, name: nameAs(account, kind) });

/**
 * The data with a kind for every account. Where neither the file nor the person has said one, it is guessed from the
 * lines. It is only for looking: nothing of it is saved before somebody says so.
 */
export function withKinds(data: FinanceData): FinanceData {
  if (data.accounts.every(({ kind }) => kind !== 'other')) return data;
  return {
    ...data,
    accounts: data.accounts.map((account) =>
      account.kind === 'other' ? { ...account, kind: guessKind(data.rows.filter(({ accountId }) => accountId === account.id)) } : account)
  };
}
