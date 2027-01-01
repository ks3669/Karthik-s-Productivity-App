import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { ignoreSecond } from '../../../core/ui/pressed';
import { partsOf } from '../../../domain/finance/find';
import type { Cents, Part, PartInside } from '../../../domain/finance/types';
import { linesInside, linesOfPart } from '../shown';
import { useGoesOn } from '../useGoesOn';
import { count, dollars, inTime, shareWords, wholeDollars } from '../words';
import { boxBeside, boxesOf, type Box } from './boxes';
import { Beside } from './card/Beside';
import { Reading } from './card/Reading';
import { textWidth } from './card/textWidth';
import type { ChartProps } from './card/types';
import { useWidth } from './card/useWidth';
import './whereItWent.css';

/** From this width on, in pixels, the names and numbers stand in a list beside the drawing. */
const WIDE = 560;
/** So much of the width the drawing has then. The words above it have the same, and the buttons stand above the list. */
const MAP = 0.6;
/** The height of the drawing. It never depends on the amounts, so nothing below it moves. */
const HEIGHT = { wide: 250, narrow: 260 };
/** How much ink each box has, the biggest first, in percent. */
const INK = [19, 15, 12.5, 10.5, 9, 8, 7, 6];
/** The line of paper between two boxes, in pixels. */
const GAP = 3;

/** One box: a category, or a company inside it. */
type One = Part | PartInside;
type Room = 'both' | 'name' | 'none';

/** What has room in a box: its name and its amount, only its name in small letters, or nothing. */
function roomFor({ label, amount }: One, { w, h }: Box): Room {
  const [wide, high] = [w - GAP, h - GAP];
  if (high >= 44 && wide >= Math.max(textWidth(label, 'ui'), textWidth(wholeDollars(amount), 'xs')) + 20) return 'both';
  return high >= 22 && wide >= textWidth(label, '2xs') + 14 ? 'name' : 'none';
}

/** '21% of the $9,292 that went out, in 27 payments', and inside a category '30% of Groceries, in 6 payments'. */
function aboutWords(one: One, out: Cents, whole?: string): string {
  return `${shareWords(one.share)} of ${whole ?? `the ${wholeDollars(out)} that went out`}, in ${count(one.count, 'payment')}`;
}

/**
 * What the reading line says about one box. Where not all boxes have room for all of it, each says the same with fewer
 * words, so the sentence does not change its form while somebody goes from box to box.
 */
function readingWords(one: One, all: readonly One[], out: Cents, whole: string | undefined, width: number) {
  const begins = (some: One) => `${some.label} ${dollars(some.amount)}`;
  const hasRoom = all.every((some) =>
    textWidth(width < WIDE ? aboutWords(some, out, whole) : `${begins(some)} ${aboutWords(some, out, whole)}`, 'ui') < (width < WIDE ? width : width * MAP - 14));
  return (
    <>
      <span><strong>{one.label}</strong> {dollars(one.amount)}</span>{' '}
      <span>{hasRoom ? aboutWords(one, out, whole) : `${shareWords(one.share)} of ${whole ?? 'what went out'}, ${count(one.count, 'payment')}`}</span>
    </>
  );
}

/** Where the money went: a box for every category, as big as its amount. One of them can be split by company. */
export function WhereItWent({ rows, stretch, onLead }: ChartProps) {
  const parts = useMemo(() => partsOf(rows, stretch), [rows, stretch]);
  const [splitBy, setSplitBy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [place, width] = useWidth();
  const drawing = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();

  const split = parts.find(({ label }) => label === splitBy);
  const all: One[] = (split?.inside ?? parts).filter(({ amount }) => amount > 0);
  const biggest = all[0];
  if (!biggest) return <p className="finance-quiet">Nothing went out {inTime(stretch.months)}.</p>;

  const out = parts.reduce((sum, { amount }) => sum + amount, 0);
  const chosen = all.find(({ label }) => label === picked) ?? biggest;
  // The mouse only has a look. What was pressed stays chosen, and the buttons are for that.
  const read = all.find(({ label }) => label === pointed) ?? chosen;
  const whole = split ? undefined : parts.find(({ label }) => label === chosen.label);
  const canSplit = (whole?.inside.length ?? 0) > 1;
  const isWide = width >= WIDE;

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
      <Reading words={readingWords(read, all, out, split?.label, width)} hasList>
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
          size={isWide ? [Math.round(width * MAP), HEIGHT.wide] : [width, HEIGHT.narrow]}
          name={split ? `${split.label} by company` : 'Where it went, by category'}
          wordsOf={(one) => `${one.label} ${dollars(one.amount)}, ${aboutWords(one, out, split?.label)}`}
          hasList={isWide}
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
  hasList: boolean;
  onPress: (label: string) => void;
  onPoint: (label: string | null) => void;
  onEnter: () => void;
  onEscape?: () => void;
}

/** Without its line of paper. Beside a very large payment a small one is thinner than that line, and would have no size at all. */
const thick = (length: number) => Math.max(2, length - GAP);

/** The drawing itself. The keyboard comes to the chosen box, and the arrows go to the one beside it. */
function Boxes({ ref, all, chosen, size: [width, height], name, wordsOf, hasList, onPress, onPoint, onEnter, onEscape }: BoxesProps) {
  // Every box gives its last pixels to the line of paper beside it. So the drawing ends where its last box ends.
  const boxes = boxesOf(all.map(({ amount }) => amount), width + GAP, height + GAP);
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
            onClick={() => onPress(one.label)}
            onPointerEnter={({ pointerType }) => pointerType === 'mouse' && onPoint(one.label)}
            onPointerLeave={() => onPoint(null)}
          >
            {room !== 'none' && <span>{one.label}</span>}
            {room === 'both' && <span>{wholeDollars(one.amount)}</span>}
          </button>
        ))}
      </div>
      {!hasList && (
        <p className="finance-unnamed" aria-hidden="true">
          {unnamed.length > 0 && 'Too small to name above: '}
          {unnamed.map(({ one: { label, amount } }, at) => (
            <span key={label}>{at > 0 && ', '}{label} <b>{wholeDollars(amount)}</b></span>
          ))}
        </p>
      )}
    </div>
  );
}
