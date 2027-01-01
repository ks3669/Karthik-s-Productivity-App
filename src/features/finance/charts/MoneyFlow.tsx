import { useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react';
import { flowOf, REST, stretchSum } from '../../../domain/finance/find';
import type { Flow, FlowEnd, StretchSum } from '../../../domain/finance/types';
import { inkOf } from '../colours';
import { linesOfEnd, type Only } from '../shown';
import { dollars, inTime, shareWords, wholeDollars } from '../words';
import { Named, Reading } from './card/Reading';
import type { ChartProps } from './card/types';
import { textWidth } from './card/textWidth';
import { useWidth } from './card/useWidth';
import { AIR, aroundWords, band, flowPlaces, TALL, type EndPlace, type Words } from './flowPlaces';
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
/** Spending has the colour of its category. What came in, and what is left of it, has the one of Income. What was there before has none. */
const colourOf = (end: FlowEnd) => (end.kind === 'from before' ? {} : inkOf(isIn(end) ? 'Income' : end.category));
/** Only the name of a company or a person can be of any length, so only that one may end in "…". All others are our own words. */
const isCompany = ({ kind, label, category }: FlowEnd) => kind === 'source' && !category && label !== REST;
/** Beside a name there is no room for cents, but what is less than a dollar has nothing else. */
const short = (amount: number) => (amount < 100 ? dollars(amount) : wholeDollars(amount));
const isSame = (one: Only | null, other: Only | null) => one !== null && JSON.stringify(one) === JSON.stringify(other);

/** From this width on a name and its amount have one line also at the left. */
const WIDE = 600;
/** How thick each bar is, in pixels, as `--flow-bar` says it. */
const BAR = 5;
/** What the bars and the air at both sides of a name take, in pixels. */
const BESIDE = { from: 30, to: 35 };
/** So much of that air a single long word may use. */
const AIR_OF_WORD = 12;
/** Not every browser draws words exactly as wide as it counts them. So lines are counted with letters this much wider. */
const SURE = 1.05;

interface Columns {
  /** Where the bar in the middle stands, as a part of the width. */
  middle: number;
  /** How many lines of room an end needs at least. A company makes none, for its name may end in "…". */
  linesOf: (end: FlowEnd) => number;
  wordsOf: (place: EndPlace) => Words;
}

/**
 * How words break where a line has room for `most` pixels: into how many lines, and how wide the widest is once the browser has
 * made them evenly long. A word itself never breaks.
 */
function broken(words: string, most: number, weight: 400 | 600 = 600): { lines: number; wide: number } {
  const wideOf = (part: string) => textWidth(part, 'xs', weight);
  const lines: string[] = [];
  for (const word of words.split(' ')) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && wideOf(longer) <= most) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  const wide = Math.max(...lines.map(wideOf));
  // A single word that is wider than the line stays so, however it is tried.
  const even = lines.length > 1 && wide <= most ? broken(words, wide - 1, weight) : undefined;
  return even?.lines === lines.length && even.wide < wide ? even : { lines: lines.length, wide };
}
/**
 * The same for whatever the browser makes of it: as many lines as there can be, and as wide as one can be. The strong letters of
 * a pressed name can need a line more than the usual ones, and where the usual ones need a line less, that line is wider.
 */
function brokenForSure(words: string, most: number): { lines: number; wide: number } {
  const wide = Math.max(broken(words, most).wide, broken(words, most * SURE, 400).wide) * SURE;
  const longest = Math.max(...words.split(' ').map((word) => textWidth(word, 'xs', 600))) * SURE;
  return { lines: broken(words, most / SURE).lines, wide: Math.max(longest, Math.min(wide, most)) };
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
  const from = (end: FlowEnd, high: number): Words => {
    const amount = textWidth(amountOf(end), 'xs');
    if (!isCompany(end)) {
      if (!isNarrow && high < TALL && inOneLine(end) <= most.from) return { lines: 1, wide: inOneLine(end) };
      const name = brokenForSure(end.label, most.from);
      return { lines: name.lines + 1, wide: Math.max(name.wide, amount) };
    }
    if (!isNarrow && high < TALL) return { lines: 1, wide: Math.min(most.from, inOneLine(end)) };
    const name = nameOf(end);
    const isBroken = high >= TALL && name > most.from;
    // Broken into two even lines, the longer one has a little more than half of it.
    return { lines: isBroken ? 3 : 2, wide: Math.min(most.from, Math.max(isBroken ? name * 0.6 : name, amount)) };
  };
  const to = (end: FlowEnd): Words => {
    if (!isLong) return { lines: 1, wide: inOneLine(end) };
    const [name, amount] = [nameOf(end), textWidth(amountOf(end), 'xs')];
    return name > most.to ? { ...brokenForSure(`${end.label} ${amountOf(end)}`, most.to), isText: true } : { lines: 2, wide: Math.max(name, amount) };
  };
  const isFrom = ({ kind }: FlowEnd) => kind === 'source' || kind === 'from before';
  // Only a single word can be wider than its line, and it would run into the bar. So it gets smaller letters. Where even those are
  // too wide, on the smallest phones with large letters, it breaks and has a line more.
  const fit = (words: Words, line: number): Words => {
    const room = line + AIR_OF_WORD;
    if (words.wide <= room) return words;
    const wide = words.wide * (textWidth('n', '2xs') / textWidth('n', 'xs'));
    return { ...words, isSmall: true, wide: Math.min(wide, room), lines: words.lines + (wide > room ? 1 : 0) };
  };
  // The drawing asks again with every press, and each answer measures many words.
  const known = new Map<string, Words>();
  const wordsAt = (end: FlowEnd, high: number): Words => {
    const key = `${keyOfEnd(end)} ${high >= TALL}`;
    const words = known.get(key) ?? (isFrom(end) ? fit(from(end, high), most.from) : fit(to(end), most.to));
    known.set(key, words);
    return words;
  };
  return {
    middle,
    linesOf: (end) => (isCompany(end) ? 1 : wordsAt(end, 0).lines),
    wordsOf: ({ end, room }) => wordsAt(end, room)
  };
}

/** What one end says beside its name and amount. */
function aboutWords({ kind, amount }: FlowEnd, sum: StretchSum, isCard: boolean): string {
  const isOut = kind === 'use' || kind === 'from before';
  return isOut ? `${shareWords(amount / sum.out)} of what went out` : `${shareWords(amount / sum.in)} of what came ${isCard ? 'back' : 'in'}`;
}

/** On a card nothing is earned and nothing is left. All was paid with the card, and now and then shops give back more than was spent. */
const onCard = (flow: Flow, card: string): Flow => ({
  ...flow,
  sources: flow.sources.map((end) => (end.kind === 'from before' ? { ...end, label: card } : end)),
  uses: flow.uses.map((end) => (end.kind === 'left' ? { ...end, label: 'More came back' } : end))
});

/** Money flow: where the money came from, all of it in the middle, where it went, and what is left. */
export function MoneyFlow({ rows, stretch, shown, onLead, card }: ChartProps) {
  const flow = useMemo(() => {
    const all = flowOf(rows, stretch);
    return card ? onCard(all, card) : all;
  }, [rows, stretch, card]);
  const sum = useMemo(() => stretchSum(rows, stretch), [rows, stretch]);
  const isCard = card !== undefined;
  const isRoomy = useSyncExternalStore(listen, needsRoom);
  const [drawing, width] = useWidth();
  const { middle, linesOf, wordsOf } = useMemo(() => columnsOf(flow.uses, width, isRoomy), [flow, width, isRoomy]);
  const places = useMemo(() => flowPlaces(flow, isRoomy ? 40 : 24, linesOf), [flow, isRoomy, linesOf]);
  /** What the mouse or the keyboard points at. */
  const [at, setAt] = useState('');

  if (flow.total <= 0) return <p className="finance-quiet">Nothing came in or went out {inTime(stretch.months)}.</p>;
  const all = [...flow.sources, ...flow.uses];
  const pointed = all.find((end) => keyOfEnd(end) === at);
  return (
    <div className="finance-flow" style={{ '--flow-middle': `${middle * 100}%` } as CSSProperties}>
      {/* Three large amounts can need three lines on a phone. That room is kept while only one end is read out. */}
      <Reading words={pointed ? <EndWords end={pointed} {...{ sum, isCard }} /> : <AllWords {...{ sum, isCard }} />} longest={<AllWords {...{ sum, isCard }} />} />
      <div className="finance-flow-heads" aria-hidden="true">
        <span>{isCard && sum.left < 0 ? 'Paid with' : 'Came from'}</span>
        <span>Went to</span>
      </div>
      <div ref={drawing} className="finance-flow-drawing" style={{ height: `${places.height / 16}rem` }}>
        <Bands places={places.sources} side="from" width={width * middle - BAR} {...{ height: places.height, wordsOf, at }} />
        <Bands places={places.uses} side="to" width={width * (1 - middle) - 2 * BAR} {...{ height: places.height, wordsOf, at }} />
        <i
          className="finance-flow-all"
          style={{ top: `${(places.middle.from / places.height) * 100}%`, bottom: `${(1 - places.middle.to / places.height) * 100}%` }}
        />
        <Ends {...{ places, flow, sum, isCard, at, wordsOf, onLead }} only={shown.only} onPoint={setAt} />
      </div>
    </div>
  );
}

/** The line above the drawing while an end is pointed at. */
const EndWords = ({ end, sum, isCard }: { end: FlowEnd; sum: StretchSum; isCard: boolean }) => (
  <>
    <Named name={end.label} amount={end.amount} />{' '}
    <span>{aboutWords(end, sum, isCard)}</span>
  </>
);

/** And otherwise all three sums. */
const AllWords = ({ sum, isCard }: { sum: StretchSum; isCard: boolean }) => (
  <>
    {!isCard && <><span><strong>{dollars(sum.in)}</strong> came in</span>{' '}</>}
    <span><strong>{dollars(sum.out)}</strong> went out</span>{' '}
    {sum.left > 0 && <span><strong>{dollars(sum.left)}</strong> {isCard ? 'more came back' : 'is left'}</span>}
    {sum.left < 0 && !isCard && <span><strong>{dollars(-sum.left)}</strong> more than came in</span>}
  </>
);

interface BandsProps {
  places: EndPlace[];
  height: number;
  /** How wide the picture of this side is, in pixels. */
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
          {...colourOf(end)}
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
  /** Only credit cards are looked at. */
  isCard: boolean;
  /** The chosen part of the list of lines. */
  only: Only | null;
  at: string;
  wordsOf: Columns['wordsOf'];
  onPoint: (key: string) => void;
  onLead: (only: Only | null) => void;
}

/** The names with their amounts. Each leads to its lines, and the arrow keys go from one to the next. */
function Ends({ places, flow, sum, isCard, only, at, wordsOf, onPoint, onLead }: EndsProps) {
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
    /** Only a thick bar carries cents. An end can also be high because its name has many lines. */
    const hasCents = end.kind === 'source' && place.to - place.from >= TALL - AIR;
    const { lines, isText, isSmall = false } = wordsOf(place);
    const style: CSSProperties = { top: `${(place.top / places.height) * 100}%`, height: `${(place.room / places.height) * 100}%` };
    const bar: CSSProperties = { top: `${((place.from - place.top) / place.room) * 100}%`, bottom: `${((place.top + place.room - place.to) / place.room) * 100}%` };
    const words = (
      <>
        <span className="finance-flow-name">{end.label}</span>{' '}
        <span className="finance-flow-sum">{hasCents ? dollars(end.amount) : short(end.amount)}</span>
      </>
    );
    const inside = (
      <>
        <i data-in={isIn(end)} {...colourOf(end)} style={bar} />
        {isText ? <span className="finance-flow-text">{words}</span> : words}
      </>
    );
    const shared = {
      className: 'finance-flow-end',
      style,
      'data-tall': isTall,
      'data-company': isCompany(end),
      'data-small': isSmall,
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
          aria-label={`${end.label}, ${dollars(end.amount)}, ${aboutWords(end, sum, isCard)}`}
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
