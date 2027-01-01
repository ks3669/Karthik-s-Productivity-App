import { List, Upload } from 'lucide-react';
import { MoreMenu } from '../../core/ui/MoreMenu';
import { PageHeader } from '../../core/ui/PageHeader';
import { useNarrow } from '../../core/ui/useNarrow';
import type { FinanceData, Transaction } from '../../domain/finance/types';
import { FinanceMenu } from './links';

interface FinanceTopProps {
  data: FinanceData;
  loaded: boolean;
  isAccounts: boolean;
  /** The lines on the page right now, for a download of only those. */
  shown: () => Transaction[];
  onAccounts: (isOpen: boolean) => void;
  /** Opens the file chooser, for a statement or a backup. */
  onChoose: () => void;
}

/** The top line of Finance: its name, the one strong button, and the menu for what is rarely used. */
export function FinanceTop({ data, loaded, isAccounts, shown, onAccounts, onChoose }: FinanceTopProps) {
  const isNarrow = useNarrow();
  if (isAccounts) return <PageHeader title="Imports and accounts" back={{ label: 'Finance', onClick: () => onAccounts(false) }} />;

  const isEmpty = data.rows.length === 0;
  return (
    <PageHeader title="Finance">
      {/* An empty page has this button in the middle, where the eye is. */}
      {!isEmpty && (
        <button type="button" className="btn btn-primary" aria-label="Import statement" onClick={onChoose}>
          {isNarrow ? 'Import' : 'Import statement'}
        </button>
      )}
      {loaded && (
        <MoreMenu label="More">
          {(close) => (
            <>
              {data.accounts.length > 0 && (
                <button type="button" className="menu-item" onClick={() => { close(); onAccounts(true); }}>
                  <List size={16} aria-hidden="true" />
                  <span>Imports and accounts</span>
                </button>
              )}
              <button type="button" className="menu-item" onClick={() => { close(); onChoose(); }}>
                <Upload size={16} aria-hidden="true" />
                <span>Restore a backup</span>
              </button>
              {!isEmpty && <div className="menu-line" />}
              <FinanceMenu data={data} shown={shown()} close={close} />
            </>
          )}
        </MoreMenu>
      )}
    </PageHeader>
  );
}
