import { useMemo, useRef, useState } from 'react';
import { ignoreSecond } from '../../core/ui/pressed';
import { removeImport } from '../../domain/finance/read';
import type { Account, FinanceData, ImportRecord } from '../../domain/finance/types';
import { accountName, KIND_NAMES, withKind, withKinds } from './accountNames';
import type { Save } from './change';
import { KindField } from './KindField';
import { useDraft } from './useDraft';
import { useGoesOn } from './useGoesOn';
import { count, dayAndYear, spanWords } from './words';
import { toIsoDate } from '../../domain/reminders/schedule';

interface AccountsViewProps {
  data: FinanceData;
  save: Save;
}

/** Each account with its name, its kind and the files that were taken in for it. One of them can be taken out again, with its lines. */
export function AccountsView({ data, save }: AccountsViewProps) {
  const whole = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  const rows = () => [...(whole.current?.querySelectorAll<HTMLElement>('.finance-check') ?? [])];
  const remove = async (taken: ImportRecord, row: HTMLElement | null) => {
    const at = row ? rows().indexOf(row) : 0;
    const words = (before: FinanceData, after: FinanceData) => `Removed ${count(before.rows.length - after.rows.length, 'line')}`;
    if (!(await save((now) => withoutImport(now, taken), words))) return;
    // The next file, or the last one, or the words that there is none.
    goesOn(() => (rows()[at] ?? rows().at(-1))?.querySelector('button') ?? whole.current);
  };
  // A line that two files have goes only with the last of them.
  const shared = useMemo(() => new Set(data.rows.flatMap(({ importId, alsoIn }) => (alsoIn ? [importId, ...alsoIn] : []))), [data.rows]);
  const known = useMemo(() => withKinds(data), [data]);
  return (
    <div ref={whole} role="group" aria-label="Imports and accounts" tabIndex={-1} className="finance-accounts">
      {!data.accounts.length && <p className="empty">No statement was imported yet.</p>}
      {known.accounts.map((account) => (
        <AccountPart
          key={account.id}
          account={account}
          isGuessed={!data.accounts.includes(account)}
          imports={data.imports.filter(({ accountId }) => accountId === account.id).sort((a, b) => b.at - a.at)}
          shared={shared}
          save={save}
          onRemove={remove}
        />
      ))}
    </div>
  );
}

type Remove = (taken: ImportRecord, row: HTMLElement | null) => Promise<void>;

interface AccountPartProps {
  account: Account;
  /** Neither its file nor the person has said what kind it is. */
  isGuessed: boolean;
  imports: ImportRecord[];
  /** The imports with lines that another file has as well. */
  shared: ReadonlySet<string>;
  save: Save;
  onRemove: Remove;
}

function AccountPart({ account, isGuessed, imports, shared, save, onRemove }: AccountPartProps) {
  const change = (next: (one: Account) => Account, words?: string) =>
    save((now) => ({ ...now, accounts: now.accounts.map((one) => (one.id === account.id ? next(one) : one)) }), words);
  const shownName = accountName(account);
  const name = useDraft(shownName, (words) => change((one) => ({ ...one, name: words })));
  return (
    <section className="finance-account" aria-label={shownName}>
      <div className="finance-account-fields">
        <label className="field-label">
          <span>Account{account.lastDigits && ` ··${account.lastDigits}`}</span>
          <input
            className="field"
            autoComplete="off"
            maxLength={60}
            value={name.value}
            onChange={(event) => name.change(event.target.value)}
            onBlur={name.done}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
        </label>
        <KindField
          kind={account.kind}
          onKind={(kind) => void change((one) => withKind(one, kind), `Changed to ${KIND_NAMES[kind].toLowerCase()}`)}
          hint={isGuessed ? 'Our guess from its lines.' : undefined}
        />
      </div>
      <div className="rows" role="list">
        {imports.map((one) => (
          <ImportRow key={one.id} taken={one} isShared={shared.has(one.id)} onRemove={onRemove} />
        ))}
      </div>
    </section>
  );
}

/** Without the file and its lines. An account that has no other file goes too, or it would be offered at every import. */
function withoutImport(data: FinanceData, taken: ImportRecord): FinanceData {
  const left = removeImport(data, taken.id);
  if (left === data || left.imports.some(({ accountId }) => accountId === taken.accountId)) return left;
  return { ...left, accounts: left.accounts.filter(({ id }) => id !== taken.accountId) };
}

function ImportRow({ taken, isShared, onRemove }: { taken: ImportRecord; isShared: boolean; onRemove: Remove }) {
  const [isAsking, setIsAsking] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  /** The question begins on the answer that changes nothing, and that one leads back to where it was asked. */
  const ask = (isOpen: boolean) => {
    // The answers come up under the finger. A double tap was not meant for them.
    ignoreSecond();
    setIsAsking(isOpen);
    goesOn(() => row.current?.querySelector<HTMLElement>('[data-first]'));
  };
  const { fileName, lines, from, to, at } = taken;
  return (
    <div ref={row} className="row finance-check" role="listitem">
      <div className="row-line finance-line">
        <span className="row-words">
          <span className="row-title">{fileName}</span>{' '}
          <span className="row-info">
            <span>{count(lines, 'line')} {spanWords(from, to)}</span>
            <span>imported {dayAndYear(toIsoDate(new Date(at)))}</span>
          </span>
        </span>
      </div>
      {isAsking ? (
        <div className="finance-answers" role="group" aria-label={`Remove ${fileName}?`}>
          <span>Remove its lines and what you wrote about them?{isShared && ' Lines that another file also has stay.'}</span>
          <button type="button" className="btn btn-danger" onClick={() => void onRemove(taken, row.current)}>Remove</button>
          <button type="button" className="btn btn-ghost" data-first onClick={() => ask(false)}>Keep</button>
        </div>
      ) : (
        <button type="button" className="btn plain" data-first aria-label={`Remove this import: ${fileName}`} onClick={() => ask(true)}>
          Remove this import
        </button>
      )}
    </div>
  );
}
