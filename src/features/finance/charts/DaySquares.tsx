import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { daysOf } from '../../../domain/finance/find';
import type { Day, DaySquare, Stretch } from '../../../domain/finance/types';
import { linesOfDay } from '../shown';
import { count, dollars, inTime, monthOf, monthShort, weekdayWords } from '../words';
import { Beside } from './card/Beside';
import { Reading } from './card/Reading';
import type { ChartProps } from './card/types';
import { farOf, squarePlaces } from './squarePlaces';
import './daySquares.css';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function amountWords({ out, count: many }: DaySquare): string {
  if (out > 0) return `${dollars(out)} in ${count(many, 'payment')}`;
  if (out < 0) return `${dollars(-out)} more came back than went out`;
  return many > 0 ? 'As much came back as went out' : 'Nothing went out';
}
/** A day whose lines are worth looking at: something was paid, or a shop gave something back. */
const hasLines = ({ out, count: many }: DaySquare) => many > 0 || out !== 0;

/** Day by day: one square for every day, darker when more went out. A month is a sheet, a longer time has its weeks side by side. */
export function DaySquares({ rows, stretch, today, shown, onLead, onDay }: ChartProps) {
  const days = useMemo(() => daysOf(rows, stretch, today), [rows, stretch, today]);
  const biggest = useMemo(() => days.filter(({ out }) => out > 0).sort((a, b) => b.out - a.out).slice(0, 5), [days]);
  const [chosen, setChosen] = useState<Day>(shown.only?.by === 'day' ? shown.only.day : '');
  /** What the mouse is on. It goes back to the chosen day when the mouse leaves, so the buttons always belong to that one. */
  const [pointed, setPointed] = useState<Day>('');
  const whole = useRef<HTMLDivElement>(null);

  /** At first the last day with a payment. */
  const at = days.find(({ day }) => day === chosen) ?? [...days].reverse().find(hasLines);
  const choose = useCallback((day: Day) => {
    setChosen(day);
    setPointed('');
  }, []);
  const lead = (day: Day) => onLead(linesOfDay({ day }));
  /** Chooses a day, and the keyboard goes there. */
  const goTo = (day: Day) => {
    choose(day);
    whole.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
  };

  const step = (event: KeyboardEvent) => {
    if (!at) return;
    if (event.key === 'Enter') {
      if (hasLines(at)) lead(at.day);
    } else {
      const far = farOf(event.key, stretch.period === 'month');
      if (far === undefined) return;
      const to = days[Math.min(days.length - 1, Math.max(0, days.indexOf(at) + far))];
      if (to) goTo(to.day);
    }
    event.preventDefault();
  };

  if (!at) return <p className="finance-quiet">Nothing went out {inTime(stretch.months)}.</p>;
  const read = days.find(({ day }) => day === pointed) ?? at;
  return (
    <div ref={whole} className="finance-squares" data-period={stretch.period}>
      <Reading words={<><span><strong>{weekdayWords(read.day)}</strong></span>{' '}<span>{amountWords(read)}</span></>}>
        {hasLines(read) && <button type="button" className="btn plain is-strong" onClick={() => lead(read.day)}>Show this day</button>}
        <button type="button" className="btn plain is-strong" onClick={() => onDay(read.day)}>Open in calendar</button>
      </Reading>
      <div className="finance-squares-parts">
        <div>
          <Squares days={days} stretch={stretch} chosen={at.day} onChoose={choose} onPoint={setPointed} onKeyDown={step} />
          <p className="finance-squares-key" aria-hidden="true">
            <span>Nothing</span>
            {[0, 1, 2, 3, 4].map((level) => <i key={level} data-level={level} />)}
            <span>Most</span>
          </p>
        </div>
        <Beside
          heading={biggest.length === 5 ? 'The five biggest days' : biggest.length === 1 ? 'The biggest day' : 'The biggest days'}
          rows={biggest.map(({ day, out }) => ({ key: day, name: weekdayWords(day), amount: out }))}
          chosen={at.day}
          onPress={goTo}
          onPoint={(day) => setPointed(day ?? '')}
        />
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
  /** Missing for a day that has not come yet, and for one before the first line, of which nobody knows anything. */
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
  // Its place stays empty, and in the sheet it has its number, so the month looks whole. It cannot be pressed.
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
