import { useMemo } from 'react';
import { dayByDay, everySeries, monthByMonth, whatComesBack } from '../../domain/finance/find';
import type { FixedCost, SeriesMark, Transaction } from '../../domain/finance/types';
import { ComesBack } from './charts/ComesBack';
import { DayByDay } from './charts/DayByDay';
import { MonthByMonth } from './charts/MonthByMonth';
import type { Only } from './shown';

interface MoreChartsProps {
  rows: readonly Transaction[];
  marks: readonly SeriesMark[];
  /** The newest month that has lines. The chart of the months ends with it. */
  newest: string;
  month: string;
  today: string;
  onMonth: (month: string) => void;
  onLead: (only: Only) => void;
}

/** The three charts for somebody who wants to know more. Nothing of them is counted before they are opened. */
export function MoreCharts({ rows, marks, newest, month, today, onMonth, onLead }: MoreChartsProps) {
  // Twelve months end with the newest one, or with the chosen one when that is longer ago.
  const months = useMemo(() => {
    const last = monthByMonth(rows, newest);
    return last.some((sum) => sum.month === month) ? last : monthByMonth(rows, month);
  }, [rows, newest, month]);
  // Also the charges that are over by now: in an earlier month they still came.
  const series = useMemo(() => everySeries(rows, today), [rows, today]);
  const back = useMemo(() => whatComesBack(series, rows, month), [series, rows, month]);
  const days = useMemo(() => dayByDay(rows, month, today), [rows, month, today]);

  const leadToCost = ({ key, name }: FixedCost) => {
    const ids = series.find((one) => one.key === key)?.rowIds;
    if (ids) onLead({ by: 'rows', ids, name });
  };

  return (
    <>
      <MonthByMonth sums={months} month={month} onMonth={onMonth} />
      <ComesBack costs={back.costs} total={back.total} marks={marks} onLead={leadToCost} />
      <DayByDay key={month} days={days} month={month} onDay={(day) => onLead({ by: 'day', day })} />
    </>
  );
}
