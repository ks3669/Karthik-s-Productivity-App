import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { askForDay } from '../../core/bridge/playgroundBridge';
import type { AppView } from '../../core/theme/ThemeContext';
import { Drawer } from '../../core/ui/Drawer';
import { isStill } from '../../core/ui/isStill';
import { findDoubles, findHigh, findSeries, stretchSum } from '../../domain/finance/find';
import type { FinanceData, Stretch } from '../../domain/finance/types';
import type { Save } from './change';
import { ChartCard } from './charts/card/ChartCard';
import { ComesBack } from './charts/ComesBack';
import { ThisMonthSum } from './charts/ThisMonthSum';
import { Lines } from './Lines';
import { ReminderOffers, useHasOffers } from './links';
import { ALL, type Only, type Shown } from './shown';
import { ToLookAt } from './ToLookAt';
import { monthName, monthOf } from './words';

interface MonthViewProps {
  data: FinanceData;
  /** The newest month that has lines. */
  newest: string;
  /** The time the page shows. */
  stretch: Stretch;
  shown: Shown;
  onShown: (shown: Shown) => void;
  today: string;
  save: Save;
  onShow: (view: AppView) => void;
}

/** One stretch of time: what came in and went out, what to look at, the chart card, what comes back, and all its lines. */
export function MonthView({ data, newest, stretch, shown, onShown, today, save, onShow }: MonthViewProps) {
  const { rows, accounts } = data;
  const month = stretch.months.at(-1) ?? newest;
  const [isOpen, setIsOpen] = useState(false);
  const sum = useMemo(() => stretchSum(rows, stretch), [rows, stretch]);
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
  const leadTo = useCallback((only: Only | null) => {
    onShown({ ...ALL, only });
    if (only) setLed((times) => times + 1);
  }, [onShown]);
  useEffect(() => {
    if (!led) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'start', behavior: isStill() ? 'auto' : 'smooth' });
  }, [led]);

  return (
    <>
      <ThisMonthSum sum={sum} stretch={stretch} today={today} onLead={leadTo} />
      {(doubles.length > 0 || highs.length > 0 || hasOffers) && (
        <div className="finance-head finance-part">
          <h2>To look at</h2>
        </div>
      )}
      <ToLookAt doubles={doubles} highs={highs} rows={rows} save={save} onLead={leadTo} after={card} />
      {/* It stays also when it has nothing to say: the Undo of its last answer belongs to it. */}
      {isNewest && <ReminderOffers series={series} marks={data.series} today={today} />}
      <ChartCard
        ref={card}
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
      <Drawer label={`What comes back in ${monthName(month)}`} open={isOpen} onToggle={() => setIsOpen(!isOpen)}>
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
      />
    </>
  );
}
