import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { daysOf } from '../../../domain/finance/find';
import type { Day, DaySquare, Stretch } from '../../../domain/finance/types';
import { linesOfDay } from '../shown';
import { count, dollars, monthOf, monthShort, weekdayWords } from '../words';
import type { ChartProps } from './card/types';
import { farOf, squarePlaces } from './squarePlaces';
import './daySquares.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const amountWords = ({ out, count: many }: DaySquare) => (out > 0 ? `${dollars(out)} in ${count(many, 'payment')}` : 'Nothing went out');

/** Day by day: one square for every day, darker when more went out. A month is a sheet, a longer time has its weeks side by side. */
export function DaySquares({ rows, stretch, today, shown, onLead, onDay }: ChartProps) {
  const days = useMemo(() => daysOf(rows, stretch, today), [rows, stretch, today]);
  const biggest = useMemo(() => days.filter(({ out }) => out > 0).sort((a, b) => b.out - a.out).slice(0, 5), [days]);
  const [chosen, setChosen] = useState<Day>(shown.only?.by === 'day' ? shown.only.day : '');
  /** What the mouse is on. It goes back to the chosen day when the mouse leaves, so the buttons always belong to that one. */
  const [pointed, setPointed] = useState<Day>('');
  const whole = useRef<HTMLDivElement>(null);

  /** At first the last day on which something went out. */
  const at = days.find(({ day }) => day === chosen) ?? [...days].reverse().find(({ out }) => out > 0);
  const choose = useCallback((day: Day) => {
    setChosen(day);
    setPointed('');
  }, []);
  const lead = (day: Day) => onLead(linesOfDay({ day }));

  const step = (event: KeyboardEvent) => {
    if (!at) return;
    if (event.key === 'Enter') {
      if (at.out > 0) lead(at.day);
    } else {
      const far = farOf(event.key, stretch.period === 'month');
      if (far === undefined) return;
      const to = days[Math.min(days.length - 1, Math.max(0, days.indexOf(at) + far))];
      if (to) {
        choose(to.day);
        whole.current?.querySelector<HTMLElement>(`[data-day="${to.day}"]`)?.focus();
      }
    }
    event.preventDefault();
  };

  if (!at) return <p className="finance-reading">Nothing went out in this time.</p>;
  const read = days.find(({ day }) => day === pointed) ?? at;
  return (
    <div ref={whole} className="finance-squares" data-period={stretch.period}>
      <p className="finance-reading finance-squares-reading">
        <span><strong>{weekdayWords(read.day)}</strong></span>
        <span>{amountWords(read)}</span>
        <i />
        {read.out > 0 && <button type="button" className="btn plain is-strong" onClick={() => lead(read.day)}>Show this day</button>}
        <button type="button" className="btn plain is-strong" onClick={() => onDay(read.day)}>Open in calendar</button>
      </p>
      <div className="finance-squares-parts">
        <div>
          <Squares days={days} stretch={stretch} chosen={at.day} onChoose={choose} onPoint={setPointed} onKeyDown={step} />
          <p className="finance-squares-key" aria-hidden="true">
            <span>Nothing</span>
            {[0, 1, 2, 3, 4].map((level) => <i key={level} data-level={level} />)}
            <span>Most</span>
          </p>
        </div>
        <Biggest days={biggest} chosen={at.day} onChoose={(day) => {
          choose(day);
          whole.current?.querySelector(`[data-day="${day}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }} />
      </div>
    </div>
  );
}

interface SquaresProps {
  days: DaySquare[];
  stretch: Stretch;
  chosen: Day;
  onChoose: (day: Day) => void;
  onPoint: (day: Day) => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

const dayUnder = ({ target }: { target: EventTarget }) => (target as Element).closest<HTMLElement>('[data-day]')?.dataset.day ?? '';

function Squares({ days, stretch, chosen, onChoose, onPoint, onKeyDown }: SquaresProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const isSheet = stretch.period === 'month';
  const places = useMemo(() => squarePlaces(stretch.from, stretch.to), [stretch.from, stretch.to]);
  const weeks = (places.at(-1)?.week ?? 0) + 1;
  const known = useMemo(() => new Map(days.map((square) => [square.day, square])), [days]);

  // What does not fit begins with its newest days.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [stretch.from, stretch.to]);

  return (
    <div ref={scroller} className="finance-squares-room">
      <div
        className={isSheet ? 'finance-squares-sheet' : 'finance-squares-weeks'}
        style={{ '--weeks': weeks } as CSSProperties}
        role="group"
        aria-label="What went out on each day"
        onPointerOver={(event: PointerEvent) => { if (event.pointerType === 'mouse') onPoint(dayUnder(event)); }}
        onPointerLeave={() => onPoint('')}
        onClick={(event) => {
          const day = dayUnder(event);
          if (day) onChoose(day);
        }}
        onKeyDown={onKeyDown}
      >
        {WEEKDAYS.map((name, weekday) => (
          <span key={name} className="finance-squares-weekday" aria-hidden="true" style={isSheet ? { gridArea: `1 / ${weekday + 1}` } : { gridArea: `${weekday + 2} / 1` }}>
            {(isSheet || weekday % 2 === 0) && weekday < (isSheet ? 7 : 5) && name}
          </span>
        ))}
        {/* The names of the months go away behind this corner when the weeks are moved. */}
        {!isSheet && <span className="finance-squares-weekday" aria-hidden="true" style={{ gridArea: '1 / 1' }} />}
        {!isSheet && places.filter(({ day }) => day.endsWith('-01')).map(({ day, week }) => (
          <span key={day} className="finance-squares-month" aria-hidden="true" style={{ gridArea: `1 / ${week + 2}` }}>{monthShort(monthOf(day))}</span>
        ))}
        {places.map(({ day, weekday, week }) => (
          <Square
            key={day}
            day={day}
            square={known.get(day)}
            isSheet={isSheet}
            isChosen={day === chosen}
            row={isSheet ? week + 2 : weekday + 2}
            column={isSheet ? weekday + 1 : week + 2}
          />
        ))}
      </div>
    </div>
  );
}

interface SquareProps {
  day: Day;
  /** Missing for a day that has not come yet. */
  square: DaySquare | undefined;
  isSheet: boolean;
  isChosen: boolean;
  row: number;
  column: number;
}

/** One day. A year has 365 of them, so each is only drawn again when something about it has changed. */
const Square = memo(function Square({ day, square, isSheet, isChosen, row, column }: SquareProps) {
  const number = isSheet && Number(day.slice(8));
  const style = { gridArea: `${row} / ${column}` };
  // A day to come has its number in the sheet, so the month looks whole. It cannot be pressed.
  if (!square) return isSheet ? <span className="finance-square" aria-hidden="true" style={style}>{number}</span> : null;
  return (
    <button
      type="button"
      className="finance-square"
      data-day={day}
      data-level={square.level}
      aria-label={`${weekdayWords(day)}, ${amountWords(square)}`}
      aria-pressed={isChosen}
      tabIndex={isChosen ? 0 : -1}
      style={style}
    >
      {number}
    </button>
  );
});

/** Beside the squares on a computer: the days that were dear, in the order of their amount. */
function Biggest({ days, chosen, onChoose }: { days: DaySquare[]; chosen: Day; onChoose: (day: Day) => void }) {
  const words = days.length === 5 ? 'The five biggest days' : days.length === 1 ? 'The biggest day' : 'The biggest days';
  return (
    <div className="finance-squares-biggest">
      <p>{words}</p>
      <ul>
        {days.map(({ day, out }) => (
          <li key={day}>
            <button type="button" aria-pressed={day === chosen} onClick={() => onChoose(day)}>
              <span>{weekdayWords(day)}</span> <span className="finance-number">{dollars(out)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
