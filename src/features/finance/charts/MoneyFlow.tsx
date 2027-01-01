import { useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react';
import { flowOf, stretchSum } from '../../../domain/finance/find';
import type { Flow, FlowEnd, StretchSum } from '../../../domain/finance/types';
import { linesOfEnd, type Only } from '../shown';
import { dollars, inTime, shareWords, wholeDollars } from '../words';
import { Named, Reading } from './card/Reading';
import type { ChartProps } from './card/types';
import { textWidth } from './card/textWidth';
import { useWidth } from './card/useWidth';
import { aroundWords, band, flowPlaces, TALL, type EndPlace, type Words } from './flowPlaces';
import './moneyFlow.css';

/** Where a finger presses, or where a name has only half a phone of room, every end gets more room. */
const NEEDS_ROOM = '(max-width: 700px), (pointer: coarse)';
const listen = (changed: () => void) => {
  const media = window.matchMedia?.(NEEDS_ROOM);
  media?.addEventListener('change', changed);
  return () => media?.removeEventListener('change', changed);
};
const needsRoom = () => window.matchMedia?.(NEEDS_ROOM).matches ?? false;

const keyOfEnd = ({ kind, label }: FlowEnd) => `${kind} ${label}`;
const isIn = ({ kind }: FlowEnd) => kind === 'source' || kind === 'left';
/** Beside a name there is no room for cents, but what is less than a dollar has nothing else. */
const short = (amount: number) => (amount < 100 ? dollars(amount) : wholeDollars(amount));
const isSame = (one: Only | null, other: Only | null) => one !== null && JSON.stringify(one) === JSON.stringify(other);

/** From this width on a name and its amount have one line also at the left. */
const WIDE = 600;
/** What the bars and the air at both sides of a name take, in pixels. */
const BESIDE = { from: 30, to: 35 };

interface Columns {
  /** Where the bar in the middle stands, as a part of the width. */
  middle: number;
  wordsOf: (place: EndPlace) => Words;
}

/**
 * How the words of each end stand. The amount is below the name where one line has no room for both, and where it went that
 * counts for all ends at once. Only with `isRoomy` an end is high enough for that.
 */
function columnsOf(uses: readonly FlowEnd[], width: number, isRoomy: boolean): Columns {
  const isNarrow = width < WIDE;
  const middle = isNarrow ? 0.4 : 0.34;
  const amountOf = ({ amount }: FlowEnd) => short(amount);
  // A name gets stronger letters once it is pressed. It has room for those from the beginning, so nothing moves then.
  const nameOf = ({ label }: FlowEnd) => textWidth(label, 'xs', 600);
  const inOneLine = (end: FlowEnd) => nameOf(end) + textWidth(` ${amountOf(end)}`, 'xs');
  const most = { from: width * middle - BESIDE.from, to: width * (1 - middle) - BESIDE.to };
  const isLong = isRoomy && uses.some((end) => inOneLine(end) > most.to);
  // Broken into two even lines, the longer one has a little more than half of it.
  const half = (words: number) => words * 0.6;
  const from = (end: FlowEnd, high: number): Words => {
    if (!isNarrow && high < TALL) return { lines: 1, wide: inOneLine(end) };
    const [name, amount] = [nameOf(end), textWidth(amountOf(end), 'xs')];
    const isBroken = high >= TALL && name > most.from;
    return { lines: isBroken ? 3 : 2, wide: Math.max(isBroken ? half(name) : name, amount) };
  };
  const to = (end: FlowEnd): Words => {
    if (!isLong) return { lines: 1, wide: inOneLine(end) };
    const [name, amount] = [nameOf(end), textWidth(amountOf(end), 'xs')];
    return name > most.to ? { lines: 2, wide: half(inOneLine(end)), isText: true } : { lines: 2, wide: Math.max(name, amount) };
  };
  return {
    middle,
    wordsOf: ({ end, room }) => {
      const isFrom = end.kind === 'source' || end.kind === 'from before';
      const words = isFrom ? from(end, room) : to(end);
      return { ...words, wide: Math.min(words.wide, isFrom ? most.from : most.to) };
    }
  };
}

/** What one end says beside its name and amount. */
function aboutWords({ kind, amount }: FlowEnd, sum: StretchSum): string {
  const isOut = kind === 'use' || kind === 'from before';
  return isOut ? `${shareWords(amount / sum.out)} of what went out` : `${shareWords(amount / sum.in)} of what came in`;
}

/** Money flow: where the money came from, all of it in the middle, where it went, and what is left. */
export function MoneyFlow({ rows, stretch, shown, onLead }: ChartProps) {
  const flow = useMemo(() => flowOf(rows, stretch), [rows, stretch]);
  const sum = useMemo(() => stretchSum(rows, stretch), [rows, stretch]);
  const isRoomy = useSyncExternalStore(listen, needsRoom);
  const places = useMemo(() => flowPlaces(flow, isRoomy ? 40 : 24), [flow, isRoomy]);
  const [drawing, width] = useWidth();
  const { middle, wordsOf } = useMemo(() => columnsOf(flow.uses, width, isRoomy), [flow, width, isRoomy]);
  /** What the mouse or the keyboard points at. */
  const [at, setAt] = useState('');

  if (flow.total <= 0) return <p className="finance-quiet">Nothing came in or went out {inTime(stretch.months)}.</p>;
  const all = [...flow.sources, ...flow.uses];
  const pointed = all.find((end) => keyOfEnd(end) === at);
  return (
    <div className="finance-flow" style={{ '--flow-middle': `${middle * 100}%` } as CSSProperties}>
      {/* Three large amounts can need three lines on a phone. That room is kept while only one end is read out. */}
      <Reading words={pointed ? <EndWords end={pointed} sum={sum} /> : <AllWords sum={sum} />} longest={<AllWords sum={sum} />} />
      <div className="finance-flow-heads" aria-hidden="true">
        <span>Came from</span>
        <span>Went to</span>
      </div>
      <div ref={drawing} className="finance-flow-drawing" style={{ height: `${places.height / 16}rem` }}>
        <Bands places={places.sources} side="from" width={width * middle} {...{ height: places.height, wordsOf, at }} />
        <Bands places={places.uses} side="to" width={width * (1 - middle)} {...{ height: places.height, wordsOf, at }} />
        <i
          className="finance-flow-all"
          style={{ top: `${(places.middle.from / places.height) * 100}%`, bottom: `${(1 - places.middle.to / places.height) * 100}%` }}
        />
        <Ends {...{ places, flow, sum, at, wordsOf, onLead }} only={shown.only} onPoint={setAt} />
      </div>
    </div>
  );
}

/** The line above the drawing while an end is pointed at. */
const EndWords = ({ end, sum }: { end: FlowEnd; sum: StretchSum }) => (
  <>
    <Named name={end.label} amount={end.amount} />{' '}
    <span>{aboutWords(end, sum)}</span>
  </>
);

/** And otherwise all three sums. */
const AllWords = ({ sum }: { sum: StretchSum }) => (
  <>
    <span><strong>{dollars(sum.in)}</strong> came in</span>{' '}
    <span><strong>{dollars(sum.out)}</strong> went out</span>{' '}
    {sum.left > 0 && <span><strong>{dollars(sum.left)}</strong> is left</span>}
    {sum.left < 0 && <span><strong>{dollars(-sum.left)}</strong> more than came in</span>}
  </>
);

interface BandsProps {
  places: EndPlace[];
  height: number;
  /** About how wide this side is, in pixels. */
  width: number;
  side: 'from' | 'to';
  at: string;
  wordsOf: Columns['wordsOf'];
}

/** The soft bands between the ends of one side and the middle. */
function Bands({ places, height, width, side, at, wordsOf }: BandsProps) {
  const id = useId();
  const seen = places.map((place) => aroundWords(place, side, wordsOf(place), width, height));
  return (
    <svg className="finance-flow-bands" data-side={side} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        {seen.map((outline, index) => outline && <clipPath key={index} id={`${id}${index}`}><path clipRule="evenodd" d={outline} /></clipPath>)}
      </defs>
      {places.map(({ end, from, to, midFrom, midTo }, index) => (
        <path
          key={keyOfEnd(end)}
          clipPath={seen[index] && `url(#${id}${index})`}
          data-in={isIn(end)}
          data-on={keyOfEnd(end) === at}
          d={side === 'from' ? band([from, to], [midFrom, midTo]) : band([midFrom, midTo], [from, to])}
        />
      ))}
    </svg>
  );
}

interface EndsProps {
  places: { height: number; sources: EndPlace[]; uses: EndPlace[] };
  flow: Flow;
  sum: StretchSum;
  /** The chosen part of the list of lines. */
  only: Only | null;
  at: string;
  wordsOf: Columns['wordsOf'];
  onPoint: (key: string) => void;
  onLead: (only: Only | null) => void;
}

/** The names with their amounts. Each leads to its lines, and the arrow keys go from one to the next. */
function Ends({ places, flow, sum, only, at, wordsOf, onPoint, onLead }: EndsProps) {
  const whole = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState('');
  const sides = [places.sources, places.uses].map((side) => side.filter(({ end }) => linesOfEnd(end, flow)));
  const ways = sides.flat();
  /** The Tab key finds one of them: the one that had the keyboard last, or else the biggest use. */
  const stop = (ways.find(({ end }) => keyOfEnd(end) === last) ?? sides[1]?.[0] ?? ways[0])?.end;

  const step = (event: KeyboardEvent, { end, top, room }: EndPlace) => {
    const here = sides.findIndex((side) => side.some((one) => one.end === end));
    const side = sides[here] ?? [];
    const index = side.findIndex((one) => one.end === end);
    const across = sides[event.key === 'ArrowLeft' ? 0 : 1] ?? [];
    const far = (one: EndPlace) => Math.abs(one.top + one.room / 2 - top - room / 2);
    const to = {
      ArrowUp: side[index - 1],
      ArrowDown: side[index + 1],
      Home: side[0],
      End: side.at(-1),
      ArrowLeft: here === 1 ? [...across].sort((a, b) => far(a) - far(b))[0] : undefined,
      ArrowRight: here === 0 ? [...across].sort((a, b) => far(a) - far(b))[0] : undefined
    }[event.key];
    if (!/^(Arrow|Home|End)/.test(event.key)) return;
    event.preventDefault();
    if (to) whole.current?.querySelector<HTMLElement>(`[data-end="${CSS.escape(keyOfEnd(to.end))}"]`)?.focus();
  };

  const draw = (place: EndPlace) => {
    const { end } = place;
    const key = keyOfEnd(end);
    const to = linesOfEnd(end, flow);
    const isOn = isSame(to, only);
    const isTall = place.room >= TALL;
    const { lines, isText } = wordsOf(place);
    const style: CSSProperties = { top: `${(place.top / places.height) * 100}%`, height: `${(place.room / places.height) * 100}%` };
    const bar: CSSProperties = { top: `${((place.from - place.top) / place.room) * 100}%`, bottom: `${((place.top + place.room - place.to) / place.room) * 100}%` };
    const words = (
      <>
        <span className="finance-flow-name">{end.label}</span>{' '}
        <span className="finance-flow-sum">{isTall && end.kind === 'source' ? dollars(end.amount) : short(end.amount)}</span>
      </>
    );
    const inside = (
      <>
        <i data-in={isIn(end)} style={bar} />
        {isText ? <span className="finance-flow-text">{words}</span> : words}
      </>
    );
    const shared = {
      className: 'finance-flow-end',
      style,
      'data-tall': isTall,
      'data-stacked': lines > 1,
      'data-strong': end.kind === 'left',
      'data-on': key === at || isOn,
      onPointerEnter: () => onPoint(key),
      onPointerLeave: () => onPoint('')
    };
    if (!to) return <li key={key}><span {...shared}>{inside}</span></li>;
    return (
      <li key={key}>
        <button
          {...shared}
          type="button"
          data-end={key}
          aria-label={`${end.label}, ${dollars(end.amount)}, ${aboutWords(end, sum)}`}
          aria-pressed={isOn}
          tabIndex={end === stop ? 0 : -1}
          onFocus={() => {
            setLast(key);
            onPoint(key);
          }}
          onBlur={() => onPoint('')}
          onKeyDown={(event) => step(event, place)}
          onClick={() => onLead(isOn ? null : to)}
        >
          {inside}
        </button>
      </li>
    );
  };
  return (
    <div ref={whole} className="finance-flow-ends">
      <ul data-side="from" aria-label="Came from">{places.sources.map(draw)}</ul>
      <ul data-side="to" aria-label="Went to">{places.uses.map(draw)}</ul>
    </div>
  );
}
