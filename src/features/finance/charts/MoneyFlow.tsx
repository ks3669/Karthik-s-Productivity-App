import { useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react';
import { flowOf, stretchSum } from '../../../domain/finance/find';
import type { Cents, Flow, FlowEnd, StretchSum } from '../../../domain/finance/types';
import { linesOfEnd, type Only } from '../shown';
import { dollars, roughly } from '../words';
import type { ChartProps } from './card/types';
import { band, flowPlaces, type EndPlace } from './flowPlaces';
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
/** Beside a name there is no room for cents. */
const short = (amount: Cents) => (amount < 100 ? dollars(amount) : roughly(amount, 0));
const isSame = (one: Only | null, other: Only | null) => one !== null && JSON.stringify(one) === JSON.stringify(other);

/** '47%'. Something that is there is never 0%, and only all of it is 100%. */
function percent(part: Cents, all: Cents): string {
  const share = (part / all) * 100;
  if (share < 1) return 'less than 1%';
  return `${share < 100 ? Math.min(99, Math.round(share)) : 100}%`;
}

/** What one end says beside its name and amount. */
function shareWords({ kind, amount }: FlowEnd, sum: StretchSum): string {
  if (kind === 'from before') return 'more went out than came in';
  return kind === 'use' ? `${percent(amount, sum.out)} of what went out` : `${percent(amount, sum.in)} of what came in`;
}

/** Money flow: where the money came from, all of it in the middle, where it went, and what is left. */
export function MoneyFlow({ rows, stretch, shown, onLead }: ChartProps) {
  const flow = useMemo(() => flowOf(rows, stretch), [rows, stretch]);
  const sum = useMemo(() => stretchSum(rows, stretch), [rows, stretch]);
  const isRoomy = useSyncExternalStore(listen, needsRoom);
  const places = useMemo(() => flowPlaces(flow, isRoomy ? 40 : 24), [flow, isRoomy]);
  /** What the mouse or the keyboard points at. */
  const [at, setAt] = useState('');

  if (flow.total <= 0) return <p className="finance-reading">Nothing came in or went out in this time.</p>;
  const all = [...flow.sources, ...flow.uses];
  const pointed = all.find((end) => keyOfEnd(end) === at);
  return (
    <>
      <Reading end={pointed} sum={sum} />
      <div className="finance-flow">
        <div className="finance-flow-heads" aria-hidden="true">
          <span>Came from</span>
          <span>Went to</span>
        </div>
        <div className="finance-flow-drawing" style={{ height: `${places.height / 16}rem` }}>
          <Bands places={places.sources} height={places.height} side="from" at={at} />
          <Bands places={places.uses} height={places.height} side="to" at={at} />
          <i
            className="finance-flow-all"
            style={{ top: `${(places.middle.from / places.height) * 100}%`, bottom: `${(1 - places.middle.to / places.height) * 100}%` }}
          />
          <Ends {...{ places, flow, sum, at, onLead }} only={shown.only} onPoint={setAt} />
        </div>
      </div>
    </>
  );
}

/** The line above the drawing: all three sums, or the end that is pointed at. */
function Reading({ end, sum }: { end: FlowEnd | undefined; sum: StretchSum }) {
  if (end) {
    return (
      <p className="finance-reading finance-flow-reading">
        <span><strong>{end.label}</strong> {dollars(end.amount)}</span>
        <span>{shareWords(end, sum)}</span>
      </p>
    );
  }
  return (
    <p className="finance-reading finance-flow-reading">
      <span><strong>{dollars(sum.in)}</strong> came in</span>
      <span><strong>{dollars(sum.out)}</strong> went out</span>
      {sum.left > 0 && <span><strong>{dollars(sum.left)}</strong> is left</span>}
      {sum.left < 0 && <span><strong>{dollars(-sum.left)}</strong> more than came in</span>}
    </p>
  );
}

/** The soft bands between the ends of one side and the middle. */
function Bands({ places, height, side, at }: { places: EndPlace[]; height: number; side: 'from' | 'to'; at: string }) {
  return (
    <svg className="finance-flow-bands" data-side={side} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {places.map(({ end, from, to, midFrom, midTo }) => (
        <path
          key={keyOfEnd(end)}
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
  onPoint: (key: string) => void;
  onLead: (only: Only | null) => void;
}

/** The names with their amounts. Each leads to its lines, and the arrow keys go from one to the next. */
function Ends({ places, flow, sum, only, at, onPoint, onLead }: EndsProps) {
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
    const isTall = place.room >= 48;
    const style: CSSProperties = { top: `${(place.top / places.height) * 100}%`, height: `${(place.room / places.height) * 100}%` };
    const bar: CSSProperties = { top: `${((place.from - place.top) / place.room) * 100}%`, bottom: `${((place.top + place.room - place.to) / place.room) * 100}%` };
    const inside = (
      <>
        <i data-in={isIn(end)} style={bar} />
        <span className="finance-flow-name">{end.label}</span>{' '}
        <span className="finance-flow-sum">{isTall && end.kind === 'source' ? dollars(end.amount) : short(end.amount)}</span>
      </>
    );
    const shared = {
      className: 'finance-flow-end',
      style,
      'data-tall': isTall,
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
          aria-label={`${end.label}, ${dollars(end.amount)}, ${shareWords(end, sum)}`}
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
