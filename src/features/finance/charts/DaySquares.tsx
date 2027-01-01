import { memo, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { daysOf } from '../../../domain/finance/find';
import type { Day, DaySquare, Stretch } from '../../../domain/finance/types';
import { linesOfDay } from '../shown';
import { count, dollars, inTime, monthOf, monthShort, weekdayWords } from '../words';
import { Beside } from './card/Beside';
import { Reading } from './card/Reading';
import type { ChartProps } from './card/types';
import { useWidth } from './card/useWidth';
import { bandsOf, farOf, squarePlaces, type SquarePlace } from './squarePlaces';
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
  const choose = (day: Day) => {
    setChosen(day);
    setPointed('');
  };
  const lead = (day: Day) => onLead(linesOfDay({ day }));

  const step = (event: KeyboardEvent) => {
    if (!at || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') {
      if (hasLines(at)) lead(at.day);
    } else {
      const far = farOf(event.key, stretch.period === 'month');
      if (far === undefined) return;
      const to = days[Math.min(days.length - 1, Math.max(0, days.indexOf(at) + far))];
      if (to) choose(to.day);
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
          <Squares {...{ days, stretch, at, chosen }} pointed={read.day} onChoose={choose} onPoint={setPointed} onKeyDown={step} />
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
          onPress={(day) => {
            choose(day);
            whole.current?.querySelector<HTMLElement>('[role="slider"]')?.focus();
          }}
          onPoint={(day) => setPointed(day ?? '')}
        />
      </div>
    </div>
  );
}

/** The day whose square is nearest. So a finger never misses, also where a square is smaller than the finger. */
function dayNear({ currentTarget, clientX, clientY }: PointerEvent): Day {
  let [nearest, least] = ['', Infinity];
  for (const square of currentTarget.querySelectorAll<HTMLElement>('[data-day]')) {
    const { left, right, top, bottom } = square.getBoundingClientRect();
    const far = Math.hypot(Math.max(left - clientX, 0, clientX - right), Math.max(top - clientY, 0, clientY - bottom));
    if (far < least) [nearest, least] = [square.dataset.day ?? '', far];
  }
  return nearest;
}

interface SquaresProps {
  days: DaySquare[];
  stretch: Stretch;
  /** The day that is read out while the mouse is on none. */
  at: DaySquare;
  /** What somebody has chosen, or nothing yet. */
  chosen: Day;
  pointed: Day;
  onChoose: (day: Day) => void;
  onPoint: (day: Day) => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

/** All squares are one thing to press: a tap finds the nearest day, and a finger that slides goes from day to day. */
function Squares({ days, stretch, at, chosen, pointed, onChoose, onPoint, onKeyDown }: SquaresProps) {
  const isSheet = stretch.period === 'month';
  const beforeFinger = useRef<Day>('');
  const [room, width] = useWidth();
  const { bands, weeks, isSmall } = useMemo(
    () => (isSheet ? { bands: [squarePlaces(stretch.from, stretch.to)], weeks: 0, isSmall: false } : bandsOf(stretch.months, stretch.to, width)),
    [isSheet, stretch, width]
  );
  const known = useMemo(() => new Map(days.map((square) => [square.day, square])), [days]);
  const marks: Record<Day, 'pointed' | 'chosen'> = { [pointed]: 'pointed', [at.day]: 'chosen' };

  return (
    <div ref={room}>
      <div
        className="finance-squares-all"
        data-small={isSmall}
        style={{ '--weeks': weeks } as CSSProperties}
        role="slider"
        tabIndex={0}
        aria-label="What went out on each day"
        // Up and down go from day to day where the weeks stand side by side. Whoever hears the page uses these two.
        aria-orientation={isSheet ? 'horizontal' : 'vertical'}
        aria-valuemin={1}
        aria-valuemax={days.length}
        aria-valuenow={days.indexOf(at) + 1}
        aria-valuetext={`${weekdayWords(at.day)}, ${amountWords(at)}`}
        onPointerDown={(event) => {
          if (event.button > 0) return;
          beforeFinger.current = chosen;
          onChoose(dayNear(event));
        }}
        onPointerMove={(event) => {
          if (event.buttons & 1) onChoose(dayNear(event));
          else if (event.pointerType === 'mouse') onPoint(dayNear(event));
        }}
        // The finger moves the page and not the chart, so nothing was chosen.
        onPointerCancel={() => onChoose(beforeFinger.current)}
        onPointerLeave={() => onPoint('')}
        onKeyDown={onKeyDown}
      >
        {/* A row in which nothing is known, as the half year before the first line, would only be empty. */}
        {bands.filter((places) => places.some(({ day }) => known.has(day))).map((places) => (
          <div key={places[0]?.day} className={isSheet ? 'finance-squares-sheet' : 'finance-squares-weeks'} aria-hidden="true">
            <Names places={places} isSheet={isSheet} />
            {places.map(({ day, weekday, week }) => (
              <Square
                key={day}
                day={day}
                level={known.get(day)?.level}
                mark={marks[day]}
                isSheet={isSheet}
                row={isSheet ? week + 2 : weekday + 2}
                column={isSheet ? weekday + 1 : week + 2}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The weekdays above a sheet, or in front of the weeks with every second one left out, and the months above those. */
const Names = ({ places, isSheet }: { places: SquarePlace[]; isSheet: boolean }) => (
  <>
    {WEEKDAYS.map((name, weekday) => (isSheet || [0, 2, 4].includes(weekday)) && (
      <span key={name} className="finance-squares-weekday" style={{ gridArea: isSheet ? `1 / ${weekday + 1}` : `${weekday + 2} / 1` }}>{name}</span>
    ))}
    {!isSheet && places.filter(({ day }) => day.endsWith('-01')).map(({ day, week }) => (
      <span key={day} className="finance-squares-month" style={{ gridArea: `1 / ${week + 2}` }}>{monthShort(monthOf(day))}</span>
    ))}
  </>
);

interface SquareProps {
  day: Day;
  /** Missing for a day that has not come yet, and for one before the first line, of which nobody knows anything. */
  level: DaySquare['level'] | undefined;
  mark: 'pointed' | 'chosen' | undefined;
  isSheet: boolean;
  row: number;
  column: number;
}

/** One day. A year has 365 of them, so each is only drawn again when something about it has changed. */
const Square = memo(function Square({ day, level, mark, isSheet, row, column }: SquareProps) {
  // Without a level it is only an empty place, so all rows stay equally high. In the sheet it still has its number.
  return (
    <span className="finance-square" data-day={level === undefined ? undefined : day} data-level={level} data-mark={mark} style={{ gridArea: `${row} / ${column}` }}>
      {isSheet && Number(day.slice(8))}
    </span>
  );
});
