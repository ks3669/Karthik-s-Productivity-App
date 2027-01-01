import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppView } from '../../core/theme/ThemeContext';
import { Drawer } from '../../core/ui/Drawer';
import { isStill } from '../../core/ui/isStill';
import { scrollPageToTop } from '../../core/ui/ScrollPlace';
import { findDoubles, findHigh, findSeries, thisMonth, whereItWent } from '../../domain/finance/find';
import type { FinanceData } from '../../domain/finance/types';
import type { Save } from './change';
import { ThisMonthSum } from './charts/ThisMonthSum';
import { WhereItWent } from './charts/WhereItWent';
import { Lines } from './Lines';
import { ReminderOffers, useHasOffers } from './links';
import { MoreCharts } from './MoreCharts';
import { ALL, type Only, type Shown } from './shown';
import { ToLookAt } from './ToLookAt';
import { monthOf } from './words';

interface MonthViewProps {
  data: FinanceData;
  /** The newest month that has lines. */
  newest: string;
  month: string;
  onMonth: (month: string) => void;
  shown: Shown;
  onShown: (shown: Shown) => void;
  today: string;
  save: Save;
  onShow: (view: AppView) => void;
}

/** One month: what came in and went out, what to look at, where it went, its lines, and more charts behind a heading. */
export function MonthView({ data, newest, month, onMonth, shown, onShown, today, save, onShow }: MonthViewProps) {
  const { rows, accounts } = data;
  const [isOpen, setIsOpen] = useState(false);
  const sum = useMemo(() => thisMonth(rows, month), [rows, month]);
  const slices = useMemo(() => whereItWent(rows, month), [rows, month]);
  const series = useMemo(() => findSeries(rows, today), [rows, today]);
  const found = useMemo(() => ({ doubles: findDoubles(rows), highs: findHigh(rows) }), [rows]);

  // Whatever stands here belongs to the month that is open. Reminders are about the time to come, so they stand in the newest.
  const here = useMemo(() => new Set(rows.filter(({ date }) => monthOf(date) === month).map(({ id }) => id)), [rows, month]);
  const doubles = found.doubles.filter(({ rowIds }) => rowIds.some((id) => here.has(id)));
  const highs = found.highs.filter(({ rowId }) => here.has(rowId));
  const isNewest = month === newest;
  const hasOffers = useHasOffers(series, data.series, today) && isNewest;

  // A bar or a point leads down to its lines, and the keyboard goes along.
  const heading = useRef<HTMLHeadingElement>(null);
  const where = useRef<HTMLHeadingElement>(null);
  const [led, setLed] = useState(0);
  const lead = useCallback((to: Partial<Shown>) => {
    onShown({ ...ALL, ...to });
    setLed((times) => times + 1);
  }, [onShown]);
  const leadTo = useCallback((only: Only) => lead({ only }), [lead]);
  useEffect(() => {
    if (!led) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: 'start', behavior: isStill() ? 'auto' : 'smooth' });
  }, [led]);

  return (
    <>
      <ThisMonthSum sum={sum} onLead={leadTo} />
      {(doubles.length > 0 || highs.length > 0 || hasOffers) && (
        <div className="finance-head finance-part">
          <h2>To look at</h2>
        </div>
      )}
      <ToLookAt doubles={doubles} highs={highs} rows={rows} save={save} onLead={leadTo} after={where} />
      {/* It stays also when it has nothing to say: the Undo of its last answer belongs to it. */}
      {isNewest && <ReminderOffers series={series} marks={data.series} today={today} />}
      <WhereItWent slices={slices} shown={shown} onLead={(to) => (to ? lead(to) : onShown(ALL))} heading={where} />
      <Lines
        rows={rows}
        accounts={accounts}
        month={month}
        shown={shown}
        onShown={onShown}
        onLead={leadTo}
        save={save}
        onShow={onShow}
        heading={heading}
      />
      <Drawer label="More charts" open={isOpen} onToggle={() => setIsOpen(!isOpen)}>
        <MoreCharts
          rows={rows}
          marks={data.series}
          newest={newest}
          month={month}
          today={today}
          onMonth={(next) => {
            onMonth(next);
            scrollPageToTop();
          }}
          onLead={leadTo}
        />
      </Drawer>
    </>
  );
}
