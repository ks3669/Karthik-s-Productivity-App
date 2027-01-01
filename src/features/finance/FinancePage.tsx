import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { AnimatePresence } from 'motion/react';
import type { AppView } from '../../core/theme/ThemeContext';
import { Overlay } from '../../core/ui/Dialog';
import { Notice } from '../../core/ui/Notice';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useSay } from '../../core/ui/useSay';
import { monthsOf, stretchOf, type OneAccount } from '../../domain/finance/find';
import type { Account, Period } from '../../domain/finance/types';
import { toIsoDate } from '../../domain/reminders/schedule';
import { AccountsRow } from './Accounts';
import { AccountsView } from './AccountsView';
import { useSave } from './change';
import { useRemembered } from './charts/card/remembered';
import { EmptyPage } from './EmptyPage';
import { FinanceTop } from './FinanceTop';
import { ImportWindow } from './ImportWindow';
import { MonthChooser, PeriodSwitch } from './MonthChooser';
import { MonthView } from './MonthView';
import { KINDS } from './readFile';
import { useReading, type NotRead, type Reading } from './reading';
import { RestoreQuestion } from './RestoreQuestion';
import { ALL, forNewStretch, pick } from './shown';
import { Still } from './Still';
import { useFinance } from './store';
import { Unreadable } from './Unreadable';
import { useDrop } from './useDrop';
import { useGoesOn } from './useGoesOn';
import { useHeld, type Held } from './useHeld';
import { spanOf, useImport, withFile, type Found } from './useImport';
import { useLook } from './useLook';
import { count, monthOf } from './words';
import './finance.css';

export interface FinancePageProps {
  /** Goes to another page of the app, for example to the reminders. */
  onShow: (view: AppView) => void;
}

const PERIODS: readonly Period[] = ['month', '3m', '6m', 'year'];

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
  const { data: saved, loaded, unreadable } = useFinance();
  const { data, only, rows, lookAt } = useLook(saved);
  const say = useSay();
  const save = useSave(say);
  const today = toIsoDate(new Date());
  /** The accounts and their files stand in place of the month. */
  const [isOnAccounts, setIsAccounts] = useState(false);
  const isAccounts = isOnAccounts && !unreadable;
  const [chosen, setChosen] = useState('');
  const [period, setPeriod] = useRemembered('workspace.finance.period', PERIODS, 'month');
  const [shown, setShown] = useState(ALL);
  const chooser = useRef<HTMLInputElement>(null);
  const { found, backup, problem, isBusy, open, close, forgetProblem } = useImport();
  // Nothing can be saved over what cannot be read, so no file is taken in either.
  const isOver = useDrop((file) => { if (!unreadable) void open(file); }) && !unreadable;
  const reading = useReading(data, loaded);
  const [held, letGo] = useHeld(data, reading.many);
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

  // The months of all accounts, so that going from one to the other never leaves the month that is open.
  const months = useMemo(() => monthsOf(data.rows), [data.rows]);
  const newest = months[0] ?? '';
  // The chosen month can go, when its import is removed.
  const month = months.includes(chosen) ? chosen : newest;
  /** The time that everything on the page is about. It ends with the chosen month. */
  const stretch = useMemo(() => stretchOf(month, period), [month, period]);
  const toMonth = (next: string) => {
    letGo();
    setChosen(next);
    setShown(forNewStretch);
  };
  const toPeriod = (next: Period) => {
    letGo();
    setPeriod(next);
    setShown(forNewStretch);
  };

  const toAccount = (next: OneAccount) => {
    letGo();
    lookAt(next);
    setShown(forNewStretch);
  };
  /** From the name of an account further down. That part goes away with it, and the keyboard goes on in the row above. */
  const fromName = (next: OneAccount) => {
    toAccount(next);
    goesOn(() => page.current?.querySelector('.finance-which > [aria-pressed=true]'));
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
    // What came in is on the page, also when another account was open.
    lookAt((before) => (before === account.id ? before : undefined));
    setChosen(monthOf(spanOf(taken).to));
    return true;
  };
  const choose = () => chooser.current?.click();
  const isEmpty = data.rows.length === 0;

  return (
    <section ref={page} tabIndex={-1} className="page one-column finance area-5" aria-label="Finance" onFocus={keepClear}>
      <FinanceTop
        data={saved}
        loaded={loaded && !unreadable}
        isAccounts={isAccounts}
        shown={() => pick(rows, stretch, shown)}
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
        {isAccounts && <AccountsView data={saved} save={save} />}
        {unreadable && <Unreadable onDeleted={toPage} />}
        {!isAccounts && !unreadable && loaded && isEmpty && (
          <EmptyPage data={data} isBusy={isBusy} onChoose={choose} onMoved={toPage} />
        )}
        {!isAccounts && !isEmpty && (
          <div className={held ? 'finance-held' : undefined}>
            <div className="finance-top">
              <MonthChooser months={months} month={month} period={period} onMonth={toMonth} />
              <PeriodSwitch period={period} onPeriod={toPeriod} />
            </div>
            <AccountsRow accounts={data.accounts} only={only} onOnly={toAccount} />
            <HowItGoes isBusy={isBusy} reading={reading} held={held} />
            <Still when={data.imports.filter(({ read }) => read).length}>
              <MonthView
                data={data}
                only={only}
                onOnly={fromName}
                rows={rows}
                newest={newest}
                stretch={stretch}
                shown={shown}
                onShown={setShown}
                today={today}
                save={save}
                onShow={onShow}
                held={held}
              />
            </Still>
          </div>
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
function HowItGoes({ isBusy, reading, held }: { isBusy: boolean; reading: Reading; held: Held }) {
  const { many, isLoading, notRead, tryAgain } = reading;
  const isMissing = !isBusy && !many && notRead !== null;
  const place = useRef<HTMLParagraphElement>(null);
  const goesOn = useGoesOn();
  return (
    <div className="finance-goes">
      <p ref={place} className="finance-quiet" role="status" tabIndex={-1}>
        {isBusy && 'Reading the file…'}
        {!isBusy && many > 0 && (isLoading ? 'Loading our model onto this device…' : `Reading ${count(many, 'line')} on this device…`)}
        {isMissing && NOT_READ[notRead]}
        {!isBusy && !isMissing && held === 'read' && 'All lines are read.'}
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
    </div>
  );
}
