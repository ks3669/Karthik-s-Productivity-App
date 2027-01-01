import type { CSSProperties } from 'react';
import { dollars } from '../words';

interface Slice { label: string; amount: number }
interface PieProps {
  all: readonly Slice[];
  chosen: string;
  width: number;
  colourOf: (one: never, at: number) => { style?: CSSProperties };
  /** What the sum in the middle is. */
  under: string;
  onPress: (label: string) => void;
  onPoint: (label: string | null) => void;
}

const SIZE = 250;
const R = 122;
const HOLE = 78;
const spot = (part: number, r: number) => `${(SIZE / 2 + r * Math.sin(part * 2 * Math.PI)).toFixed(2)} ${(SIZE / 2 - r * Math.cos(part * 2 * Math.PI)).toFixed(2)}`;

/** One piece of the ring from `from` to `to`, both as parts of the whole. Without a hole it is a piece of a pie. */
function piece(from: number, to: number, hole: number): string {
  const end = Math.min(to, from + 0.99999);
  const large = end - from > 0.5 ? 1 : 0;
  const outer = `M${spot(from, R)}A${R} ${R} 0 ${large} 1 ${spot(end, R)}`;
  return hole ? `${outer}L${spot(end, hole)}A${hole} ${hole} 0 ${large} 0 ${spot(from, hole)}Z` : `${outer}L${SIZE / 2} ${SIZE / 2}Z`;
}

/** Where the money went, as a ring: the biggest begins at the top, and the sum stands in the middle. */
export function Pie({ all, chosen, width, colourOf, under, onPress, onPoint }: PieProps) {
  const isFull = window.localStorage.getItem('draft.pie') === 'full';
  const sum = all.reduce((total, { amount }) => total + amount, 0);
  let gone = 0;
  const pieces = all.map((one, at) => {
    const from = gone / sum;
    gone += one.amount;
    return { one, ink: colourOf(one as never, at), d: piece(from, gone / sum, isFull ? 0 : HOLE) };
  });
  const isOn = ({ one }: (typeof pieces)[number]) => one.label === chosen;
  return (
    <div className="finance-pie fade-in" style={{ width }}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="group" aria-label="Where it went, by category">
        {/* The chosen one is drawn last, so its line lies on top of the others. */}
        {[...pieces.filter((one) => !isOn(one)), ...pieces.filter(isOn)].map((piece) => (
          <path
            key={piece.one.label}
            {...piece.ink}
            d={piece.d}
            data-on={isOn(piece) || undefined}
            onClick={() => onPress(piece.one.label)}
            onPointerMove={({ pointerType }) => pointerType === 'mouse' && onPoint(piece.one.label)}
            onPointerLeave={() => onPoint(null)}
          />
        ))}
      </svg>
      {!isFull && <p><strong>{dollars(sum)}</strong><span>{under}</span></p>}
    </div>
  );
}
