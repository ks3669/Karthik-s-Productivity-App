import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { ignoreSecond } from '../../../core/ui/pressed';
import { REST, partsOf } from '../../../domain/finance/find';
import type { Cents, Part, PartInside } from '../../../domain/finance/types';
import { linesInside, linesOfPart } from '../shown';
import { useGoesOn } from '../useGoesOn';
import { count, dollars, inTime, shareWords, wholeDollars } from '../words';
import { boxBeside, boxesOf, type Box } from './boxes';
import { Beside } from './card/Beside';
import { Named, Reading } from './card/Reading';
import { textWidth } from './card/textWidth';
import type { ChartProps } from './card/types';
import { useWidth } from './card/useWidth';
import { GAP, boxesForFingers, isForFinger, manyForFingers } from './forFingers';
import './whereItWent.css';

/** From this width on, in pixels, the names and numbers stand in a list beside the drawing. */
const WIDE = 560;
/** So much of the width the drawing has then. */
const MAP = 0.6;
/** The height of the drawing. It never depends on the amounts, so nothing below it moves. */
const HEIGHT = { wide: 250, narrow: 260 };
/** On the smallest phones it is never higher than wide. So a small box stands upright there, and does not lie flat at the bottom. */
const sizeOf = (width: number): [number, number] => (width >= WIDE ? [Math.round(width * MAP), HEIGHT.wide] : [width, Math.min(HEIGHT.narrow, width)]);
/** How much ink each box has, the biggest first, in percent. */
const INK = [19, 15, 12.5, 10.5, 9, 8, 7, 6];
/** Every box gives its last pixels to the line of paper beside it. So the drawing ends where its last box ends. */
const withLine = ([width, height]: [number, number]): [number, number] => [width + GAP, height + GAP];
/** How many of those that share a box the sentence below the drawing names. */
const NAMED = 3;

/** One box: a category, or a company inside it. */
type One = Part | PartInside;
type Room = 'both' | 'small' | 'name' | 'none';

/** What has room in a box: its name and its amount, both in small letters, only its name in small letters, or nothing. */
function roomFor({ label, amount }: One, { w, h }: Box): Room {
  const [wide, high] = [w - GAP, h - GAP];
  const below = wholeDollars(amount);
  if (high >= 48 && wide >= Math.max(textWidth(label, 'ui'), textWidth(below, 'xs')) + 20) return 'both';
  if (high < 22 || wide < textWidth(label, '2xs') + 10) return 'none';
  return high >= 40 && wide >= textWidth(below, '2xs') + 10 ? 'small' : 'name';
}

/** '21% of the $9,292 that went out, in 27 payments', and inside a category '30% of Groceries, in 6 payments'. */
function aboutWords(one: One, out: Cents, whole?: string): string {
  return `${shareWords(one.share)} of ${whole ?? `the ${wholeDollars(out)} that went out`}, in ${count(one.count, 'payment')}`;
}

type Words = Record<'name' | 'about', (one: One) => string>;

/**
 * What the reading line says about a box. Where not all boxes have room for all of it, each says the same with fewer
 * words, so the sentence does not change its form while somebody goes from box to box.
 */
function wordsFor(all: readonly One[], out: Cents, whole: string | undefined, width: number): Words {
  const name = (one: One) => `${one.label} ${dollars(one.amount)}`;
  const inShort = (one: One) => `${shareWords(one.share)} of ${whole ?? 'what went out'}`;
  const forms = [(one: One) => aboutWords(one, out, whole), (one: One) => `${inShort(one)}, ${count(one.count, 'payment')}`];
  // On a computer the buttons stand in the same line, and have their place also while they are not there.
  const room = width < WIDE ? width : width - textWidth('Show these lines Back to categories', 'ui') - 70;
  const about = forms.find((form) => all.every((one) => textWidth(width < WIDE ? form(one) : `${name(one)} ${form(one)}`, 'ui') < room));
  return { name, about: about ?? inShort };
}

/** The widest of all readings keeps its room, so the buttons after it stay where they are. */
const widestOf = (all: readonly One[], { name, about }: Words) =>
  all.reduce((best, one) => (textWidth(`${name(one)} ${about(one)}`, 'ui') > textWidth(`${name(best)} ${about(best)}`, 'ui') ? one : best));

/** The companies of a category as they are drawn: the smallest of them share a box where a finger needs it. */
function insideFor(inside: readonly PartInside[], many: number | null): PartInside[] {
  if (many === null) return [...inside];
  const rest = inside.slice(many);
  const sum = (what: 'amount' | 'share' | 'count') => rest.reduce((all, one) => all + one[what], 0);
  return [...inside.slice(0, many), { label: REST, amount: sum('amount'), share: sum('share'), count: sum('count') }];
}

/**
 * What is drawn: all categories, or one of them as `split` with its companies. `shared` are those that have no box of
 * their own on a phone, because a finger could not hit it. They are in the last box then.
 */
function useDrawn({ rows, stretch }: Pick<ChartProps, 'rows' | 'stretch'>, splitBy: string | null, width: number) {
  const whole = useMemo(() => partsOf(rows, stretch), [rows, stretch]);
  return useMemo(() => {
    const manyOf = (some: readonly One[]) => (width < WIDE ? manyForFingers(some.map(({ amount }) => amount), ...withLine(sizeOf(width))) : null);
    const many = manyOf(whole);
    const parts = many === null ? whole : partsOf(rows, stretch, many);
    const found = parts.find(({ label }) => label === splitBy);
    const split = found && { ...found, inside: insideFor(found.inside, manyOf(found.inside)) };
    const all: One[] = (split?.inside ?? parts).filter(({ amount }) => amount > 0);
    const before: One[] = found?.inside ?? whole;
    return {
      parts, split, all,
      shared: before.filter(({ label }) => !all.some((one) => one.label === label)),
      hasMore: before.some(({ label }) => label === REST)
    };
  }, [rows, stretch, whole, splitBy, width]);
}

/** Where the money went: a box for every category, as big as its amount. One of them can be split by company. */
export function WhereItWent({ rows, stretch, onLead }: ChartProps) {
  const [splitBy, setSplitBy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [place, width] = useWidth();
  const drawing = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();

  const { parts, split, all, shared, hasMore } = useDrawn({ rows, stretch }, splitBy, width);
  const biggest = all[0];
  if (!biggest) return <p className="finance-quiet">Nothing went out {inTime(stretch.months)}.</p>;

  const out = parts.reduce((sum, { amount }) => sum + amount, 0);
  const chosen = all.find(({ label }) => label === picked) ?? biggest;
  // The mouse only has a look. What was pressed stays chosen, and the buttons are for that.
  const read = all.find(({ label }) => label === pointed) ?? chosen;
  const whole = split ? undefined : parts.find(({ label }) => label === chosen.label);
  const canSplit = (whole?.inside.length ?? 0) > 1;
  const isWide = width >= WIDE;
  const words = wordsFor(all, out, split?.label, width);
  const reading = (one: One) => <><Named name={one.label} amount={one.amount} />{' '}<span>{words.about(one)}</span></>;

  const showLines = () => {
    if (split) onLead(linesInside(chosen, split, parts));
    else if (whole) onLead(linesOfPart(whole, parts));
  };
  /** Into one category, or back out of it. Other boxes come up under the finger, so a double tap stops here. */
  const turn = (into: string | null) => {
    ignoreSecond();
    setSplitBy(into);
    setPicked(into ? null : splitBy);
    setPointed(null);
    goesOn(() => drawing.current?.querySelector<HTMLElement>('[tabindex="0"]'));
  };
  const press = (label: string) => {
    // A press on the one that is chosen already goes into it.
    if (label === chosen.label && canSplit) return turn(label);
    setPicked(label);
    drawing.current?.querySelectorAll<HTMLElement>('button')[all.findIndex((one) => one.label === label)]?.focus({ preventScroll: true });
  };

  return (
    <div ref={place}>
      <Reading words={reading(read)} longest={reading(widestOf(all, words))} isNear>
        <button type="button" className="btn plain is-strong" onClick={showLines}>Show these lines</button>
        {canSplit && <button type="button" className="btn plain is-strong" onClick={() => turn(chosen.label)}>Split by company</button>}
        {split && <button type="button" className="btn plain is-strong" onClick={() => turn(null)}>Back to categories</button>}
      </Reading>
      <div className="finance-where" data-wide={isWide || undefined}>
        <Boxes
          key={splitBy}
          ref={drawing}
          all={all}
          chosen={chosen}
          size={sizeOf(width)}
          name={split ? `${split.label} by company` : 'Where it went, by category'}
          wordsOf={(one) => `${one.label} ${dollars(one.amount)}, ${aboutWords(one, out, split?.label)}`}
          isWide={isWide}
          shared={shared}
          hasMore={hasMore}
          onPress={press}
          onPoint={setPointed}
          onEnter={showLines}
          onEscape={split ? () => turn(null) : undefined}
        />
        {isWide && (
          <Beside
            rows={all.map(({ label, amount, share }) => ({ key: label, name: label, amount, share }))}
            chosen={chosen.label}
            onPress={press}
            onPoint={setPointed}
          />
        )}
      </div>
    </div>
  );
}

interface BoxesProps {
  ref: Ref<HTMLDivElement>;
  all: One[];
  chosen: One;
  size: [number, number];
  name: string;
  /** All that the reading line would say about one of them, for a screen reader. */
  wordsOf: (one: One) => string;
  /** The names stand beside the drawing, so those without room need no sentence below it. */
  isWide: boolean;
  /** Those without a box of their own. They are in 'Everything else', and `hasMore` says that smaller ones are in it, too. */
  shared: readonly One[];
  hasMore: boolean;
  onPress: (label: string) => void;
  onPoint: (label: string | null) => void;
  onEnter: () => void;
  onEscape?: () => void;
}

/** Without its line of paper. Beside a very large payment a small one is thinner than that line, and would have no size at all. */
const thick = (length: number) => Math.max(2, length - GAP);

/** The drawing itself. The keyboard comes to the chosen box, and the arrows go to the one beside it. */
function Boxes({ ref, all, chosen, size: [width, height], name, wordsOf, isWide, shared, hasMore, onPress, onPoint, onEnter, onEscape }: BoxesProps) {
  const boxes = useMemo(
    () => (isWide ? boxesOf : boxesForFingers)(all.map(({ amount }) => amount), ...withLine([width, height])),
    [all, isWide, width, height]
  );
  const drawn = all.map((one, at) => ({ one, box: boxes[at]!, room: roomFor(one, boxes[at]!) }));
  const unnamed = drawn.filter(({ room }) => room === 'none');

  const onKey = (event: KeyboardEvent) => {
    const at = all.indexOf(chosen);
    const next = all[boxBeside(boxes, at, event.key)];
    if (event.key === 'Enter') onEnter();
    else if (event.key === 'Escape' && onEscape) onEscape();
    else if (next && next !== chosen) onPress(next.label);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="fade-in">
      <div ref={ref} className="finance-boxes" role="group" aria-label={name} style={{ width, height }} onKeyDown={onKey}>
        {drawn.map(({ one, box, room }, at) => (
          <button
            key={one.label}
            type="button"
            style={{ left: box.x, top: box.y, width: thick(box.w), height: thick(box.h), '--strength': `${INK[at] ?? 6}%` } as CSSProperties}
            tabIndex={one === chosen ? 0 : -1}
            aria-pressed={one === chosen}
            aria-label={wordsOf(one)}
            data-room={room}
            data-thin={(!isWide && !isForFinger(box)) || undefined}
            onClick={() => onPress(one.label)}
            onPointerEnter={({ pointerType }) => pointerType === 'mouse' && onPoint(one.label)}
            onPointerLeave={() => onPoint(null)}
          >
            {room !== 'none' && <span>{one.label}</span>}
            {(room === 'both' || room === 'small') && <span>{wholeDollars(one.amount)}</span>}
          </button>
        ))}
      </div>
      {!isWide && (
        <p className="finance-unnamed">
          {unnamed.length > 0 && <span aria-hidden="true">Too small to name above: <Amounts of={unnamed.map(({ one }) => one)} />. </span>}
          {shared.length > 0 && <span>In {REST}: <Amounts of={shared.slice(0, NAMED)} />{(hasMore || shared.length > NAMED) && ' and smaller ones'}.</span>}
        </p>
      )}
    </div>
  );
}

/** 'Health $362, Home $244' */
const Amounts = ({ of }: { of: readonly One[] }) => of.map(({ label, amount }, at) => <span key={label}>{at > 0 && ', '}{label} <b>{wholeDollars(amount)}</b></span>);
