import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Day, DayTotal } from '../../../domain/finance/types';
import { dayWords, dollars, monthBefore, monthName } from '../words';
import { roundTop, Scale } from './Scale';

interface DayByDayProps {
  days: DayTotal[];
  month: string;
  /** Shows what was spent on one day. */
  onDay: (day: Day) => void;
}

const WIDTH = 1000;
const HEIGHT = 100;

const dayOf = (month: string, day: number): Day => `${month}-${String(day).padStart(2, '0')}`;

/** The keys that go through the days, and how far each goes. */
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7, Home: -31, End: 31 };

/** Chart 5: all that was spent up to each day, with the month before as a thinner line behind it. */
export function DayByDay({ days, month, onDay }: DayByDayProps) {
  const plot = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const known = days.filter(({ total }) => total !== undefined);
  const last = known.at(-1)?.day ?? 1;
  const at = days.find(({ day }) => day === Math.min(chosen ?? last, days.length)) ?? days[0];
  if (!at) return null;

  const top = roundTop(Math.max(...days.flatMap(({ total, before }) => [total ?? 0, before ?? 0]), 0));
  const x = (day: number) => ((day - 1) / Math.max(days.length - 1, 1)) * WIDTH;
  const y = (amount: number) => HEIGHT - (amount / top) * HEIGHT;
  const lineOf = (which: 'total' | 'before') =>
    days.filter((one) => one[which] !== undefined).map((one) => `${x(one.day).toFixed(1)},${y(one[which] ?? 0).toFixed(2)}`).join(' ');
  const hasBefore = days.some(({ before }) => before !== undefined);
  const spentThen = (at.total ?? 0) - (days.find(({ day }) => day === at.day - 1)?.total ?? 0);
  const words = [
    `Up to ${dayWords(dayOf(month, at.day))}`,
    at.total === undefined ? 'not there yet' : dollars(at.total),
    at.before !== undefined && `${dollars(at.before)} in ${monthName(monthBefore(month))}`
  ].filter(Boolean).join(', ');

  const choose = (event: PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box?.width) return;
    const part = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setChosen(Math.round(part * (days.length - 1)) + 1);
  };
  const step = (event: KeyboardEvent) => {
    const far = STEPS[event.key];
    if (far) setChosen(Math.min(days.length, Math.max(1, at.day + far)));
    else if (event.key === 'Enter' && spentThen > 0) onDay(dayOf(month, at.day));
    else return;
    event.preventDefault();
  };

  return (
    <section className="finance-part" aria-labelledby="finance-days">
      <div className="finance-head">
        <h3 id="finance-days">Day by day</h3>
      </div>
      <p className="finance-reading">
        <span>Up to {dayWords(dayOf(month, at.day))}</span>
        {at.total !== undefined && (
          <span className="finance-key">
            {monthName(month)} <strong>{dollars(at.total)}</strong>
          </span>
        )}
        {at.before !== undefined && (
          <span className="finance-key" data-tone="out">
            {monthName(monthBefore(month))} <strong>{dollars(at.before)}</strong>
          </span>
        )}
        {spentThen > 0 && (
          <button type="button" className="btn plain is-strong" onClick={() => onDay(dayOf(month, at.day))}>
            Show this day, {dollars(spentThen)}
          </button>
        )}
      </p>
      <div className="finance-plot">
        <Scale top={top} />
        <div
          ref={plot}
          className="finance-days"
          role="slider"
          tabIndex={0}
          aria-label="Day of the month"
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={at.day}
          aria-valuetext={words}
          onPointerDown={choose}
          onPointerMove={choose}
          onKeyDown={step}
        >
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
            {hasBefore && <polyline data-tone="out" points={lineOf('before')} />}
            <polyline points={lineOf('total')} />
          </svg>
          <i className="finance-here" style={{ left: `${x(at.day) / 10}%` }} />
          {at.total !== undefined && <i className="finance-point" style={{ left: `${x(at.day) / 10}%`, top: `${y(at.total)}%` }} />}
        </div>
        <div className="finance-day-names" aria-hidden="true">
          {days.filter(({ day }) => day % 7 === 1).map(({ day }) => (
            <span key={day} style={{ left: `${x(day) / 10}%` }}>{day}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
