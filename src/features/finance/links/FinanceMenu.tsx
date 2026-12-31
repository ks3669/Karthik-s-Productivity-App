import { useState } from 'react';
import { Archive, FileDown, Trash2 } from 'lucide-react';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { Unfold } from '../../../core/ui/Unfold';
import { useSay } from '../../../core/ui/useSay';
import type { FinanceData, Transaction } from '../../../domain/finance/types';
import { deleteFinance } from '../store';
import { newestFirst, saveBackup, saveCsv } from './export';
import './links.css';

interface FinanceMenuProps {
  data: FinanceData;
  /** The lines that are on the page right now, after a search or a filter. */
  shown: readonly Transaction[];
  /** From `MoreMenu`. */
  close: () => void;
}

const lines = (count: number) => `${count} ${count === 1 ? 'line' : 'lines'}`;

/** Getting everything out as a file, and deleting it: for the More menu of the page. */
export function FinanceMenu({ data, shown, close }: FinanceMenuProps) {
  const say = useSay();
  const [isAsking, setIsAsking] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const { rows, accounts } = data;
  if (rows.length === 0 && accounts.length === 0 && data.imports.length === 0) return null;

  const save = (make: () => string) => {
    close();
    try {
      say(`Downloaded ${make()}`);
    } catch {
      say('The file could not be made. Try again');
    }
  };

  const deleteAll = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    const isGone = await deleteFinance();
    close();
    say(isGone ? 'All finance data is deleted' : 'That did not work. Nothing was deleted');
  };

  return (
    <>
      {shown.length > 0 && shown.length < rows.length && (
        <button type="button" className="menu-item" onClick={() => save(() => saveCsv(shown, accounts))}>
          <FileDown size={16} aria-hidden="true" />
          <span>{`Export the ${lines(shown.length)} shown (CSV)`}</span>
        </button>
      )}
      {rows.length > 0 && (
        <button type="button" className="menu-item" onClick={() => save(() => saveCsv(newestFirst(rows), accounts))}>
          <FileDown size={16} aria-hidden="true" />
          <span>{rows.length === 1 ? 'Export the line (CSV)' : `Export all ${lines(rows.length)} (CSV)`}</span>
        </button>
      )}
      <button type="button" className="menu-item" onClick={() => save(() => saveBackup(data))}>
        <Archive size={16} aria-hidden="true" />
        <span>Download a backup (JSON)</span>
      </button>
      {/* There is no copy online, so whoever stays away longer has only this file (`tidyDevice`). */}
      {getActiveUserScopeId() !== null && (
        <p className="hint finance-menu-hint">Statements are only on this device. They are removed when you have not used your account here for 30 days.</p>
      )}
      <button type="button" className="menu-item is-danger" aria-expanded={isAsking} onClick={() => setIsAsking(!isAsking)}>
        <Trash2 size={16} aria-hidden="true" />
        <span>Delete all finance data</span>
      </button>
      <Unfold open={isAsking}>
        <div className="finance-ask" role="group" aria-label="Delete all finance data?">
          <p>Every statement, category and account in Finance is deleted from this device. This cannot be undone. Reminders and notes stay.</p>
          <button type="button" className="btn btn-danger" onClick={() => void deleteAll()}>
            {isDeleting ? 'Deleting…' : 'Delete everything'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={isDeleting} onClick={() => setIsAsking(false)}>
            Keep it
          </button>
        </div>
      </Unfold>
    </>
  );
}
