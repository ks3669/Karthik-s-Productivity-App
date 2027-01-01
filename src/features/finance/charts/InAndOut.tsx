import { useMemo, useState } from 'react';
import { stepsOf } from '../../../domain/finance/find';
import type { Cents, Day, Step, Stretch } from '../../../domain/finance/types';
import { linesOfStep } from '../shown';
import { dayWords, dollars, inTime, monthName, monthOf, monthShort } from '../words';
import { InHead } from './card/InHead';
import { Reading } from './card/Reading';
import type { ChartProps } from './card/types';
import { Drawing, endsOf, placeOf, type AxisName, type Ends } from './Drawing';
import { lastPlace, useAlong } from './useAlong';
import './inAndOut.css';

type Side = 'in' | 'out';
const SIDES: Array<{ side: Side; words: string }> = [{ side: 'in', words: 'Money in' }, { side: 'out', words: 'Money out' }];

const WEEK = 6 * 86_400_000;
const isWholeWeek = ({ from, to }: Step) => Date.parse(to) - Date.parse(from) === WEEK;
const isEmpty = (step: Step) => !step.in && !step.out;

/** 'December', 'Week of Dec 7', and 'Oct 1 to 4' for a week that is cut off at the start or the end of the time. */
function nameOf(step: Step): { before?: string; name: string } {
  if (step.isMonth) return { name: monthName(monthOf(step.from)) };
  if (isWholeWeek(step)) return { before: 'Week of ', name: dayWords(step.from) };
  return { name: step.from === step.to ? dayWords(step.from) : `${dayWords(step.from)} to ${Number(step.to.slice(8))}` };
}

/** Nothing is earned on a credit card, so with only those there is only what was spent. */
const nothingWords = (isCard: boolean): string => (isCard ? 'Nothing was spent' : 'Nothing came in or went out');
/** What there is to say when a step has no money in it. */
const nothing = ({ from }: Step, today: Day, isCard: boolean): string => (from > today ? 'Not there yet' : nothingWords(isCard));

function wordsOf(step: Step, today: Day, isCard: boolean): string {
  const { before = '', name } = nameOf(step);
  const sums = isCard ? `spent ${dollars(step.out)}` : `in ${dollars(step.in)}, out ${dollars(step.out)}, left ${dollars(step.left)}`;
  return `${before}${name}: ${isEmpty(step) ? nothing(step, today, isCard) : sums}`;
}

/** Every month has its name. Weeks have it where a month begins, and in a single month each week has its first day. */
function namesOf(steps: readonly Step[], { period }: Stretch): AxisName[] {
  const middle = (index: number) => (index + 0.5) / steps.length;
  if (steps[0]?.isMonth) return steps.map(({ from }, index) => ({ at: middle(index), words: monthShort(monthOf(from)), isMiddle: true }));
  if (period === 'month') return steps.map(({ from }, index) => ({ at: middle(index), words: dayWords(from), isMiddle: true }));
  return steps.flatMap(({ from, to }, index) => {
    const begins = index === 0 || from.endsWith('-01') || monthOf(from) !== monthOf(to);
    return begins ? [{ at: index / steps.length, words: monthShort(monthOf(to)) }] : [];
  });
}

/** How far a column is pushed down out of its place, in percent. The smallest amount can still be seen. */
const downOf = (amount: Cents, ends: Ends): number => (amount > 0 ? Math.min(placeOf(amount, ends), 98.5) : 100);

const startOf = (steps: readonly Step[], today: Day): number => {
  const full = lastPlace(steps, (step) => !isEmpty(step));
  return full >= 0 ? full : lastPlace(steps, ({ from }) => from <= today);
};

const Sums = ({ into, out, left, isCard }: { into: Cents; out: Cents; left: Cents; isCard: boolean }) => isCard ? <span>Spent <strong>{dollars(out)}</strong></span> : (
  <>
    <span>In <strong>{dollars(into)}</strong></span>
    <span>Out <strong>{dollars(out)}</strong></span>
    <span>Left <strong>{dollars(left)}</strong></span>
  </>
);

/** Which columns are there. One of the two always is: who switches the last one off wants to see the other one. */
function Sides({ on, onPress }: { on: Record<Side, boolean>; onPress: (next: Record<Side, boolean>) => void }) {
  const press = (side: Side) => {
    const other = side === 'in' ? 'out' : 'in';
    onPress({ ...on, [side]: !on[side], [other]: on[other] || on[side] });
  };
  return (
    <InHead>
      <div className="finance-sides" role="group" aria-label="What the columns show">
        {SIDES.map(({ side, words }) => (
          <button key={side} type="button" data-side={side} aria-pressed={on[side]} onClick={() => press(side)}>{words}</button>
        ))}
      </div>
    </InHead>
  );
}

/** In and out: two columns for every week or month, money in beside money out. With only credit cards one: what was spent. */
export function InAndOut({ rows, stretch, today, onLead, card }: ChartProps) {
  const steps = useMemo(() => stepsOf(rows, stretch), [rows, stretch]);
  const isCard = card !== undefined;
  const [chosen, setChosen] = useState<Record<Side, boolean>>({ in: true, out: true });
  const on = isCard ? { in: false, out: true } : chosen;
  const sides = isCard ? SIDES.filter(({ side }) => side === 'out') : SIDES;
  const lead = (step: Step | undefined) => {
    if (step && !isEmpty(step)) onLead(linesOfStep(step));
  };
  const { at, plot } = useAlong({
    days: steps.map(({ from }) => from),
    start: startOf(steps, today),
    placeAt: (part) => Math.floor(part * steps.length),
    far: steps[0]?.isMonth ? 3 : 4,
    onEnter: (place) => lead(steps[place])
  });

  const step = steps[at];
  if (!step || steps.every(isEmpty)) return <p className="finance-quiet">{nothingWords(isCard)} {inTime(stretch.months)}.</p>;

  const ends = endsOf(steps.flatMap((one) => sides.map(({ side }) => (on[side] ? one[side] : 0))));
  const most = Math.max(...steps.flatMap((one) => [one.in, one.out, Math.abs(one.left)]));
  const { before, name } = nameOf(step);
  const button = step.isMonth ? 'Show this month' : 'Show this week';

  return (
    <>
      {!isCard && <Sides on={chosen} onPress={setChosen} />}
      <Reading
        words={(
          <>
            <span className="finance-own-row">{before}<strong>{name}</strong></span>
            {isEmpty(step) ? <span>{nothing(step, today, isCard)}</span> : <Sums into={step.in} out={step.out} left={step.left} isCard={isCard} />}
          </>
        )}
        longest={(
          <>
            <span className="finance-own-row">{step.isMonth ? <strong>September</strong> : <>Week of <strong>Nov 30</strong></>}</span>
            <Sums into={most} out={most} left={-most} isCard={isCard} />
          </>
        )}
      >
        {!isEmpty(step) && <button type="button" className="btn plain is-strong" onClick={() => lead(step)}>{button}</button>}
      </Reading>
      <Drawing ends={ends} names={namesOf(steps, stretch)}>
        <div
          {...plot}
          className="finance-steps"
          aria-label={`${isCard ? 'What was spent' : 'Money in and money out'}, ${step.isMonth ? 'month by month' : 'week by week'}`}
          aria-valuetext={wordsOf(step, today, isCard)}
        >
          {steps.map((one, index) => (
            <div key={`${one.from}${one.isMonth}`} className="finance-step" data-here={index === at}>
              {sides.map(({ side }) => (
                <span key={side} className="finance-column" data-side={side}>
                  <i style={{ transform: `translateY(${downOf(on[side] ? one[side] : 0, ends)}%)` }} />
                </span>
              ))}
            </div>
          ))}
        </div>
      </Drawing>
    </>
  );
}
