import { useMemo, type ReactNode } from 'react';
import { wholeDollars } from '../words';
import { wordsIn } from './boxNames';
import { GAP, boxBeside, boxesOf, type Box } from './boxes';
import { colourOf, keysOf, pieceOf, type DrawnProps, type One } from './drawn';
import { boxesForFingers, isForFinger } from './forFingers';

interface BoxMapProps extends DrawnProps {
  size: [number, number];
  /** The names stand beside the drawing, so those without room need no sentence below it. */
  isWide: boolean;
  /** What the sentence below says after the names that had no room. */
  children?: ReactNode;
}

/** The line of paper after the last box is outside. So the drawing ends where its last box ends. */
export const withLine = ([width, height]: [number, number]): [number, number] => [width + GAP, height + GAP];
/** Without its line of paper. Beside a very large payment a small one is thinner than that line, and would have no size at all. */
const thick = (length: number) => Math.max(2, length - GAP);
const placeOf = ({ x, y, w, h }: Box) => ({ left: x, top: y, width: thick(w), height: thick(h) });

/** Boxes as big as their amounts. The keyboard comes to the chosen one, and the arrows go to the one beside it. */
export function BoxMap({ size: [width, height], isWide, children, ...drawn }: BoxMapProps) {
  const { ref, all, split, name } = drawn;
  const boxes = useMemo(
    () => (isWide ? boxesOf(all.map(({ amount }) => amount), ...withLine([width, height])) : boxesForFingers(all, ...withLine([width, height]))),
    [all, isWide, width, height]
  );
  const words = useMemo(() => wordsIn(all, boxes), [all, boxes]);
  const unnamed = all.filter((_, at) => words[at] === 'none');

  return (
    <div className="fade-in">
      <div
        ref={ref}
        className="finance-boxes"
        role="group"
        aria-label={name}
        style={{ width, height }}
        onKeyDown={keysOf(drawn, (from, key) => boxBeside(boxes, from, key))}
      >
        {all.map((one, at) => {
          const { style, ...ink } = colourOf(one, at, split);
          return (
            <button
              key={one.label}
              type="button"
              {...pieceOf(one, drawn)}
              {...ink}
              style={{ ...style, ...placeOf(boxes[at]!) }}
              data-words={words[at]}
              data-thin={(!isWide && !isForFinger(boxes[at]!)) || undefined}
            >
              {words[at] !== 'none' && <span>{one.label}</span>}
              {(words[at] === 'both' || words[at] === 'small') && <span>{wholeDollars(one.amount)}</span>}
            </button>
          );
        })}
      </div>
      {!isWide && (
        <p className="finance-unnamed">
          {unnamed.length > 0 && <span aria-hidden="true">Not named above: <Amounts of={unnamed} />. </span>}
          {children}
        </p>
      )}
    </div>
  );
}

/** 'Health $362, Home $244' */
export const Amounts = ({ of }: { of: readonly One[] }) => of.map(({ label, amount }, at) => <span key={label}>{at > 0 && ', '}{label} <b>{wholeDollars(amount)}</b></span>);
