import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { AnimatePresence } from 'motion/react';
import type { AppView } from '../../core/theme/ThemeContext';
import { Overlay } from '../../core/ui/Dialog';
import { Notice } from '../../core/ui/Notice';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useSay } from '../../core/ui/useSay';
import { monthsOf } from '../../domain/finance/find';
import type { Account } from '../../domain/finance/types';
import { toIsoDate } from '../../domain/reminders/schedule';
import { AccountsView } from './AccountsView';
import { useSave } from './change';
import { EmptyPage } from './EmptyPage';
import { FinanceTop } from './FinanceTop';
import { ImportWindow } from './ImportWindow';
import { MonthChooser } from './MonthChooser';
import { MonthView } from './MonthView';
import { KINDS } from './readFile';
import { useReading, type NotRead, type Reading } from './reading';
import { RestoreQuestion } from './RestoreQuestion';
import { ALL, forNewMonth, pick } from './shown';
import { useFinance } from './store';
import { Unreadable } from './Unreadable';
import { useDrop } from './useDrop';
import { useGoesOn } from './useGoesOn';
import { spanOf, useImport, withFile, type Found } from './useImport';
import { count, monthOf } from './words';
import './finance.css';

export interface FinancePageProps {
  /** Goes to another page of the app, for example to the reminders. */
  onShow: (view: AppView) => void;
}

const NOT_READ: Record<NotRead, string> = {
  offline: 'No internet. Companies and categories are still missing.',
  unsaved: 'Companies and categories could not be saved on this device.',
  failed: 'Companies and categories could not be read.'
};

/** The line at the bottom that says what was saved must not lie on a field somebody writes in. */
function keepClear({ target }: FocusEvent) {
  if (target.matches('input:not([type=file])')) target.scrollIntoView?.({ block: 'nearest' });
}

/** Statements somebody imported, what they spent on, and what comes back every month. */
export function FinancePage({ onShow }: FinancePageProps) {
  const { data, loaded, unreadable } = useFinance();
  const say = useSay();
  const save = useSave(say);
  const today = toIsoDate(new Date());
  /** The accounts and their files stand in place of the month. */
  const [isOnAccounts, setIsAccounts] = useState(false);
  const isAccounts = isOnAccounts && !unreadable;
  const [chosen, setChosen] = useState('');
  const [shown, setShown] = useState(ALL);
  const chooser = useRef<HTMLInputElement>(null);
  const { found, backup, problem, isBusy, open, close, forgetProblem } = useImport();
  // Nothing can be saved over what cannot be read, so no file is taken in either.
  const isOver = useDrop((file) => { if (!unreadable) void open(file); }) && !unreadable;
  const reading = useReading(data, loaded);
  const page = useRef<HTMLElement>(null);
  const goesOn = useGoesOn();
  /** For what goes away with its answer: a line at the top, or the empty page. */
  const toPage = () => goesOn(() => page.current);
  const andOn = (answer: () => void) => () => {
    answer();
    toPage();
  };

  useEffect(() => {
    document.title = 'Finance | Productivity Hub';
  }, []);

  const months = useMemo(() => monthsOf(data.rows), [data.rows]);
  const newest = months[0] ?? '';
  // The chosen month can go, when its import is removed.
  const month = months.includes(chosen) ? chosen : newest;
  const toMonth = (next: string) => {
    setChosen(next);
    setShown(forNewMonth);
  };

  const importFile = async (taken: Found, account: Account) => {
    const isSaved = await save(
      (now) => withFile(now, taken, account, Date.now()).data,
      (before, after) => `Imported ${count(after.rows.length - before.rows.length, 'line')}`,
      true
    );
    if (!isSaved) return false;
    close();
    setIsAccounts(false);
    setShown(ALL);
    setChosen(monthOf(spanOf(taken).to));
    return true;
  };
  const choose = () => chooser.current?.click();
  const isEmpty = data.rows.length === 0;

  return (
    <section ref={page} tabIndex={-1} className="page one-column finance area-5" aria-label="Finance" onFocus={keepClear}>
      <FinanceTop
        data={data}
        loaded={loaded && !unreadable}
        isAccounts={isAccounts}
        shown={() => pick(data.rows, month, shown)}
        onAccounts={setIsAccounts}
        onChoose={choose}
      />
      <input
        ref={chooser}
        type="file"
        accept={KINDS}
        className="hidden"
        aria-label="Statement file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void open(file);
        }}
      />
      {problem && <Notice error role="alert" className="finance-problem" onClose={andOn(forgetProblem)}>{problem}</Notice>}
      {backup && <RestoreQuestion backup={backup} data={data} save={save} onClose={andOn(close)} />}
      <div key={String(isAccounts)} className="fade-in">
        <ScrollPlace name={isAccounts ? 'finance-accounts' : 'list'} />
        {isAccounts && <AccountsView data={data} save={save} />}
        {unreadable && <Unreadable onDeleted={toPage} />}
        {!isAccounts && !unreadable && loaded && isEmpty && (
          <EmptyPage data={data} isBusy={isBusy} onChoose={choose} onMoved={toPage} />
        )}
        {!isAccounts && !isEmpty && (
          <>
            <div className="finance-top">
              <MonthChooser months={months} month={month} onMonth={toMonth} />
              <HowItGoes isBusy={isBusy} reading={reading} />
            </div>
            <MonthView
              data={data}
              newest={newest}
              month={month}
              onMonth={toMonth}
              shown={shown}
              onShown={setShown}
              today={today}
              save={save}
              onShow={onShow}
            />
          </>
        )}
      </div>
      {isOver && <p className="finance-drop" role="status">Let go to read this file on your device</p>}
      <Overlay>
        <AnimatePresence>
          {found && <ImportWindow key={found.fresh.id} found={found} data={data} onClose={close} onImport={importFile} />}
        </AnimatePresence>
      </Overlay>
    </section>
  );
}

/** What is being read right now, or what is missing and how to get it. */
function HowItGoes({ isBusy, reading }: { isBusy: boolean; reading: Reading }) {
  const { many, isLoading, notRead, tryAgain } = reading;
  const isMissing = !isBusy && !many && notRead !== null;
  const place = useRef<HTMLParagraphElement>(null);
  const goesOn = useGoesOn();
  return (
    <>
      <p ref={place} className="finance-quiet" role="status" tabIndex={-1}>
        {isBusy && 'Reading the file…'}
        {!isBusy && many > 0 && (isLoading ? 'Loading our model onto this device…' : `Reading ${count(many, 'line')} on this device…`)}
        {isMissing && NOT_READ[notRead]}
      </p>
      {isMissing && (
        <button
          type="button"
          className="btn plain is-strong"
          onClick={() => {
            tryAgain();
            goesOn(() => place.current);
          }}
        >
          Try again
        </button>
      )}
    </>
  );
}
