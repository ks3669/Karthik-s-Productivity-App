import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { askForDay } from '../../core/bridge/playgroundBridge';
import type { AppView } from '../../core/theme/ThemeContext';
import { Drawer } from '../../core/ui/Drawer';
import { isStill } from '../../core/ui/isStill';
import { byAccount, findDoubles, findHigh, findSeries, linesBegin, lookOf, stretchSum, type OneAccount } from '../../domain/finance/find';
import type { FinanceData, Stretch, Transaction } from '../../domain/finance/types';
import { accountWords } from './accountNames';
import { ByAccount, besideOf, besideSentence } from './Accounts';
import type { Save } from './change';
import { ChartCard } from './charts/card/ChartCard';
import { ComesBack } from './charts/ComesBack';
import { ThisMonthSum } from './charts/ThisMonthSum';
import { Found } from './Found';
import { Lines } from './Lines';
import { useHasOffers } from './links';
import { ALL, type Only, type Shown } from './shown';
import type { Held } from './useHeld';
import { monthName, monthOf } from './words';

interface MonthViewProps {
  /** All accounts and all lines. */
  data: FinanceData;
  /** The account the page is about, or nothing for all of them. */
  only: OneAccount;
  onOnly: (only: OneAccount) => void;
  /** The lines as they count for this account, or for all. */
  rows: Transaction[];
  /** The newest month that has lines. */
  newest: string;
  /** The time the page shows. */
  stretch: Stretch;
  shown: Shown;
  onShown: (shown: Shown) => void;
  today: string;
  save: Save;
  onShow: (view: AppView) => void;
  held: Held;
}

/** One stretch of time: what came in and went out, what to look at, the chart card, what comes back, and all its lines. */
export function MonthView({ data, only, onOnly, rows, newest, stretch, shown, onShown, today, save, onShow, held }: MonthViewProps) {
  const accounts = useMemo(() => (only ? data.accounts.filter(({ id }) => id === only) : data.accounts), [data.accounts, only]);
  const looked = useMemo(() => ({ ...data, rows }), [data, rows]);
  const sums = useMemo(() => byAccount(data, stretch), [data, stretch]);
  const look = lookOf(data, only);
  const beside = useMemo(() => besideOf(sums.filter(({ account }) => !only || account.id === only)), [sums, only]);
  const cards = data.accounts.filter(({ kind }) => kind === 'card').length;
  const month = stretch.months.at(-1) ?? newest;
  const [isOpen, setIsOpen] = useState(false);
  const sum = useMemo(() => stretchSum(rows, stretch), [rows, stretch]);
  const begin = useMemo(() => linesBegin(rows, stretch), [rows, stretch]);
  const series = useMemo(() => findSeries(rows, today), [rows, today]);
  const found = useMemo(() => ({ doubles: findDoubles(rows), highs: findHigh(rows) }), [rows]);

  // Whatever stands here belongs to the time that is shown. Reminders are about the time to come, so they stand in the newest.
  const here = useMemo(
    () => new Set(rows.filter(({ date }) => stretch.months.includes(monthOf(date))).map(({ id }) => id)),
    [rows, stretch]
  );
  const doubles = found.doubles.filter(({ rowIds }) => rowIds.some((id) => here.has(id)));
  const highs = found.highs.filter(({ rowId }) => here.has(rowId));
  const isNewest = month === newest;
  const hasOffers = useHasOffers(series, data.series, today) && isNewest;

  // Whatever leads to lines goes down to them, and the keyboard goes along.
  const heading = useRef<HTMLHeadingElement>(null);
  const card = useRef<HTMLElement>(null);
  const [led, setLed] = useState(0);
  const leadTo = useCallback((to: Only | null) => {
    onShown({ ...ALL, only: to });
    if (to) setLed((times) => times + 1);
  }, [onShown]);
  useEffect(() => {
    if (!led) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'start', behavior: isStill() ? 'auto' : 'smooth' });
  }, [led]);

  return (
    <>
      <ThisMonthSum
        sum={sum}
        stretch={stretch}
        begin={begin}
        today={today}
        onLead={leadTo}
        look={look}
        paid={beside.paid}
        cards={only ? 1 : cards}
        beside={accounts.length === 1 ? besideSentence(beside, look === 'card', cards) : undefined}
        isMissingBank={lookOf(data) === 'card'}
      />
      {accounts.length > 1 && <ByAccount accounts={accounts} sums={sums} stretch={stretch} onOnly={onOnly} />}
      <Found
        data={looked}
        doubles={doubles}
        highs={highs}
        series={series}
        hasOffers={hasOffers}
        isNewest={isNewest}
        today={today}
        save={save}
        onLead={leadTo}
        after={card}
        held={held}
      />
      <ChartCard
        ref={card}
        card={look === 'card' ? (accounts.length === 1 ? accountWords(accounts[0]!) : 'Credit cards') : undefined}
        rows={rows}
        stretch={stretch}
        today={today}
        shown={shown}
        onLead={leadTo}
        onDay={(day) => {
          askForDay(day);
          onShow('calendar');
        }}
      />
      <Drawer label={`Repeating charges in ${monthName(month)}`} open={isOpen} onToggle={() => setIsOpen(!isOpen)}>
        <ComesBack rows={rows} marks={data.series} month={month} today={today} onLead={leadTo} />
      </Drawer>
      <Lines
        rows={rows}
        accounts={accounts}
        stretch={stretch}
        shown={shown}
        onShown={onShown}
        onLead={leadTo}
        save={save}
        onShow={onShow}
        heading={heading}
        isHeld={held !== null}
      />
    </>
  );
}
