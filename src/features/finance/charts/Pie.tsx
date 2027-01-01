import { useMemo, type KeyboardEvent } from 'react';
import { dollars } from '../words';
import { colourOf, keysOf, pieceOf, type DrawnProps } from './drawn';
import { RING, shapeOf, slicesOf, sliceBeside } from './ringPlaces';

/** A ring: the biggest slice begins at the top, they go round with the clock, and the sum stands in the middle. */
export function Pie({ width, ...drawn }: DrawnProps & { width: number }) {
  const { ref, all, chosen, split, name, onPress } = drawn;
  const shapes = useMemo(() => slicesOf(all.map(({ amount }) => amount)).map(shapeOf), [all]);
  const sum = all.reduce((total, { amount }) => total + amount, 0);
  const keys = keysOf(drawn, (from, key) => sliceBeside(all.length, from, key));
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== ' ') return keys(event);
    // The browser presses a button with the space bar. A slice is none to it.
    event.preventDefault();
    if (!event.repeat) onPress(chosen.label);
  };

  return (
    <div ref={ref} className="finance-pie fade-in" style={{ width }}>
      <svg viewBox={`0 0 ${RING.size} ${RING.size}`} width={RING.size} height={RING.size} role="group" aria-label={name} onKeyDown={onKey}>
        {all.map((one, at) => <path key={one.label} role="button" {...pieceOf(one, drawn)} {...colourOf(one, at, split)} d={shapes[at]} />)}
        {/* The line around the chosen one lies on top of all of them. */}
        <path className="finance-pie-line" d={shapes[all.indexOf(chosen)]} aria-hidden="true" />
      </svg>
      <p><strong>{dollars(sum)}</strong> <span>{split?.label ?? 'went out'}</span></p>
    </div>
  );
}
