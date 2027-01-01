import { useMemo, useState, type ReactNode } from 'react';
import { runningOf } from '../../../domain/finance/find';
import type { Cents, Follow, RunningDay, Stretch } from '../../../domain/finance/types';
import { linesOfDay } from '../shown';
import { dollars, inTime, monthName, monthOf, monthShort, timeWords, weekdayWords, yearOf } from '../words';
import { Choose } from './card/Choose';
import { InHead } from './card/InHead';
import { Reading } from './card/Reading';
import type { ChartProps } from './card/types';
import { Drawing, endsOf, placeOf, type AxisName, type Ends } from './Drawing';
import { lastPlace, useAlong } from './useAlong';
import './overTime.css';

const FOLLOWS: Array<{ value: Follow; name: string }> = [
  { value: 'out', name: 'Money out' }, { value: 'in', name: 'Money in' }, { value: 'left', name: 'What is left' }
];
const NOTHING: Record<Follow, string> = { out: 'Nothing went out', in: 'Nothing came in', left: 'Nothing came in or went out' };
/** 'Nothing came in during December 2026.' Two words 'in' beside each other would look like a mistake. */
const emptyWords = (follow: Follow, months: readonly string[]): string =>
  `${NOTHING[follow]} ${months.length > 1 ? inTime(months) : `during ${timeWords(months)}`}.`;

/** 'December', 'Oct to Dec', '2026', or 'Feb 2026 to Jan 2027' */
function shortTime(months: readonly string[]): string {
  const [first = '', last = ''] = [months[0], months.at(-1)];
  if (first === last) return monthName(first);
  if (months.length < 12) return `${monthShort(first)} to ${monthShort(last)}`;
  return first.endsWith('-01') ? yearOf(first) : `${monthShort(first)} ${yearOf(first)} to ${monthShort(last)} ${yearOf(last)}`;
}

/** What the two lines are called. The year before a year that does not begin in January would have a very long name. */
function lineNames({ months, before }: Stretch): { now: string; then: string } {
  const isOddYear = months.length === 12 && !months[0]?.endsWith('-01');
  return { now: shortTime(months), then: isOddYear ? 'The year before' : shortTime(before.months) };
}

/** Every seventh day in one month, and the first day of each month when there are more. */
function namesOf(days: readonly RunningDay[], { period }: Stretch): AxisName[] {
  return days.flatMap(({ day }, index) => {
    const date = Number(day.slice(8));
    if (date !== 1 && (period !== 'month' || date % 7 !== 1)) return [];
    const words = period === 'month' ? String(date) : monthShort(monthOf(day));
    return [{ at: index / Math.max(days.length - 1, 1), words, isMiddle: period === 'month' && index > 0 }];
  });
}

/** Months before the first statement would only be a long flat line at zero, so the line begins with the first month that has something. */
function beginOf(days: readonly RunningDay[]): number {
  const first = days.findIndex(({ total }) => Boolean(total));
  return first < 0 ? 0 : Math.max(0, first - (Number(days[first]?.day.slice(8)) - 1));
}

const pointsOf = (days: readonly RunningDay[], which: 'total' | 'before', ends: Ends, begin = 0): string =>
  days.flatMap((one, index) => {
    const amount = one[which];
    return amount === undefined || index < begin ? [] : [`${((index / Math.max(days.length - 1, 1)) * 100).toFixed(2)},${placeOf(amount, ends).toFixed(2)}`];
  }).join(' ');

/** The time before up to the same day. Where it was shorter, as November is beside December, all of it counts. */
function beforeAt(days: readonly RunningDay[], at: number): { amount: Cents; isWhole: boolean } | null {
  const amount = days[at]?.before;
  if (amount !== undefined) return { amount, isWhole: false };
  const last = lastPlace(days, ({ before }) => before !== undefined);
  return last >= 0 && last < at ? { amount: days[last]?.before ?? 0, isWhole: true } : null;
}

/** What one day changed. What is left can go up and down, so there it has its sign. */
const changeWords = (added: Cents, follow: Follow): string => (follow === 'left' && added > 0 ? '+' : '') + dollars(added);

const biggest = (amounts: readonly Cents[]) => amounts.reduce((most, amount) => (Math.abs(amount) > Math.abs(most) ? amount : most), 0);

/** What the line follows, and the choice of it. Nothing is earned on a credit card, so with only those it is what was spent. */
function useFollow(isCard: boolean): [Follow, ReactNode] {
  const [follow, setFollow] = useState<Follow>('out');
  if (isCard) return ['out', null];
  return [follow, <InHead key="follow"><Choose small label="What the line follows" value={follow} options={FOLLOWS} onChange={setFollow} /></InHead>];
}

/** Over time: the sum up to every day, with the time before as a thinner line behind it. */
export function OverTime({ rows, stretch, today, onLead, card }: ChartProps) {
  const [follow, choice] = useFollow(card !== undefined);
  const days = useMemo(() => runningOf(rows, stretch, follow, today), [rows, stretch, follow, today]);
  const drawn = useMemo(() => {
    const known = days.flatMap(({ total, before }) => [total ?? 0, before ?? 0]);
    const ends = endsOf(known);
    return {
      ends,
      total: pointsOf(days, 'total', ends, beginOf(days)),
      before: pointsOf(days, 'before', ends),
      isEmpty: known.every((amount) => !amount),
      most: dollars(biggest(known))
    };
  }, [days]);

  const lead = (one: RunningDay | undefined) => {
    if (one?.added) onLead(linesOfDay(one, follow));
  };
  const { at, plot } = useAlong({
    days: days.map(({ day }) => day),
    start: lastPlace(days, ({ total }) => total !== undefined),
    placeAt: (part) => Math.round(part * (days.length - 1)),
    far: stretch.period === 'month' ? 7 : 30,
    onEnter: (place) => lead(days[place])
  });

  const here = days[at];
  if (!here || drawn.isEmpty) return <>{choice}<p className="finance-quiet">{emptyWords(follow, stretch.months)}</p></>;

  const { now, then } = lineNames(stretch);
  const earlier = beforeAt(days, at);
  const earlierName = earlier?.isWhole ? then : `${then} by then`;
  const words = [
    `Up to ${weekdayWords(here.day)}`,
    here.total === undefined ? 'not there yet' : `${now} ${dollars(here.total)}`,
    earlier && `${earlierName} ${dollars(earlier.amount)}`
  ].filter(Boolean).join(', ');
  const left = `${(at / Math.max(days.length - 1, 1)) * 100}%`;

  return (
    <>
      {choice}
      <Reading
        words={(
          <>
            <span className={here.total === undefined || !earlier ? 'finance-own-row' : undefined}>Up to <strong>{weekdayWords(here.day)}</strong></span>
            {here.total !== undefined && <span className="finance-line-key" data-follow={follow}>{now} <strong>{dollars(here.total)}</strong></span>}
            {earlier && <span className="finance-line-key" data-follow="before">{earlierName} <strong>{dollars(earlier.amount)}</strong></span>}
          </>
        )}
        longest={(
          <>
            <span className={earlier ? undefined : 'finance-own-row'}>Up to <strong>Wed, Nov 30</strong></span>
            <span className="finance-line-key">{now} <strong>{drawn.most}</strong></span>
            {earlier && <span className="finance-line-key">{then} by then <strong>{drawn.most}</strong></span>}
          </>
        )}
      >
        {here.added ? (
          <button type="button" className="btn plain is-strong" onClick={() => lead(here)}>Show this day, {changeWords(here.added, follow)}</button>
        ) : <span>{here.total === undefined ? 'Not there yet' : 'No change on this day'}</span>}
      </Reading>
      <Drawing ends={drawn.ends} names={namesOf(days, stretch)}>
        <div {...plot} className="finance-line-plot" aria-label={`${FOLLOWS.find(({ value }) => value === follow)?.name}, day by day`} aria-valuetext={words}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {drawn.before && <polyline data-follow="before" points={drawn.before} />}
            <polyline data-follow={follow} points={drawn.total} />
          </svg>
          <i className="finance-line-here" style={{ left }} />
          {here.total !== undefined && (
            <i className="finance-line-point" data-follow={follow} style={{ left, top: `${placeOf(here.total, drawn.ends)}%` }} />
          )}
        </div>
      </Drawing>
    </>
  );
}
