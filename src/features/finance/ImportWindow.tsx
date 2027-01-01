import { useMemo, useState } from 'react';
import { Dialog } from '../../core/ui/Dialog';
import { Notice } from '../../core/ui/Notice';
import type { Account, FinanceData } from '../../domain/finance/types';
import { accountWords, withKind } from './accountNames';
import { COULD_NOT_SAVE } from './change';
import { Checked, ReadLines } from './CheckedLines';
import { KindField } from './KindField';
import { freeName, knownAccount, spanOf, withFile, type Found } from './useImport';
import { count, spanWords } from './words';

interface ImportWindowProps {
  found: Found;
  data: FinanceData;
  onClose: () => void;
  /** Gives false when it could not be saved. */
  onImport: (found: Found, account: Account) => Promise<boolean>;
}

const NEW = 'new';
/** So many rows that were left out are named, and no more. */
const NAMED = 5;

interface AnswersProps {
  added: number;
  /** The balances of a PDF do not prove its lines. */
  isDoubtful: boolean;
  isSaving: boolean;
  onClose: () => void;
  onImport: () => void;
}

/** Yes or no, with the strong button on the right. In doubt that is the no. */
function Answers({ added, isDoubtful, isSaving, onClose, onImport }: AnswersProps) {
  if (!added) return <button type="button" className="btn btn-lg btn-ghost" onClick={onClose}>Close</button>;
  const lines = count(added, 'line');
  return isDoubtful ? (
    <>
      <button type="button" className="btn btn-lg btn-ghost" aria-disabled={isSaving} onClick={onImport}>Import {lines} anyway</button>
      <button type="button" className="btn btn-lg btn-primary" onClick={onClose}>Cancel</button>
    </>
  ) : (
    <>
      <button type="button" className="btn btn-lg btn-ghost" onClick={onClose}>Cancel</button>
      <button type="submit" className="btn btn-lg btn-primary" aria-disabled={isSaving}>Import {lines}</button>
    </>
  );
}

/** Says what was found in a file, before anything is saved, and asks for the account. */
export function ImportWindow({ found, data, onClose, onImport }: ImportWindowProps) {
  const { file, fresh, isGuessed } = found;
  const { check } = file;
  const [accountId, setAccountId] = useState(() => knownAccount(data.accounts, file, fresh.name)?.id ?? NEW);
  const [kind, setKind] = useState(fresh.kind);
  /** What the person wrote. Until then the name goes along with the kind. */
  const [own, setOwn] = useState<string | null>(null);
  const suggested = freeName(data.accounts, withKind(fresh, kind).name);
  const name = own ?? suggested;
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  const chosen = data.accounts.find(({ id }) => id === accountId);
  // The name does not change what is new in the file, so typing does not count it again.
  const { added, already } = useMemo(() => withFile(data, found, chosen ?? fresh, 0), [data, found, chosen, fresh]);
  const { from, to } = spanOf(found);
  const account = chosen ?? { ...fresh, kind, name: name.trim() || suggested };
  const isDoubtful = check !== undefined && !check.fits;

  const takeIn = () => {
    if (isSaving || !added) return;
    setIsSaving(true);
    setHasFailed(false);
    void onImport(found, account).then((isSaved) => {
      if (isSaved) return;
      setIsSaving(false);
      setHasFailed(true);
    });
  };

  return (
    <Dialog title="Import statement" onClose={onClose} className="finance-import">
      <p className="dialog-text">
        {count(file.lines.length, 'line')} {spanWords(from, to)}. {file.format}.
      </p>
      {check && <Checked check={check} />}
      {already > 0 && (
        <p className="dialog-text">
          {added === 0 ? 'All of them are already here.' : `${already.toLocaleString('en-US')} of them ${already === 1 ? 'is' : 'are'} already here.`}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          // Enter in the name is a yes only when nothing speaks against it
          if (!isDoubtful) takeIn();
        }}
      >
        {data.accounts.length > 0 && (
          <label className="field-label">
            Account
            <select className="field" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              {data.accounts.map((one) => (
                <option key={one.id} value={one.id}>{accountWords(one)}</option>
              ))}
              <option value={NEW}>A new account</option>
            </select>
          </label>
        )}
        {/* Only where the file leaves it open. All other files bring no question. */}
        {!chosen && isGuessed && (
          <KindField kind={kind} onKind={setKind} hint="The file does not say. This is our guess from its lines." />
        )}
        {!chosen && (
          <label className="field-label">
            Name of the account
            <input className="field" autoComplete="off" maxLength={60} value={name} onChange={(event) => setOwn(event.target.value)} />
          </label>
        )}
        {/* Below the account, so the keyboard begins with what has to be answered. */}
        {check && <ReadLines lines={file.lines} isOpen={!check.fits} />}
        {file.skipped.length > 0 && (
          <details className="finance-skipped">
            <summary>{count(file.skipped.length, 'row')} left out</summary>
            <ul>
              {file.skipped.slice(0, NAMED).map(({ row, why }) => (
                <li key={`${row} ${why}`}>{check ? why : `Row ${row}: ${why}`}</li>
              ))}
              {file.skipped.length > NAMED && <li>And {file.skipped.length - NAMED} more</li>}
            </ul>
          </details>
        )}
        <p className="hint">Stays in this browser. Not saved to your account.</p>
        {hasFailed && <Notice error role="alert">{COULD_NOT_SAVE}</Notice>}
        <div className="dialog-actions">
          <Answers added={added} isDoubtful={isDoubtful} isSaving={isSaving} onClose={onClose} onImport={takeIn} />
        </div>
      </form>
    </Dialog>
  );
}
