import { lazy, Suspense, type ComponentType } from 'react';
import type { SeaProps } from './Sea';
import './sky.css';

/** The hills, the islands and the boat come a moment later, so that the page itself is there sooner. */
const Sea = lazy<ComponentType<SeaProps>>(() =>
  import('./Sea').then((m) => ({ default: m.Sea }), () => ({ default: () => null }))
);

/**
 * The big picture behind a page: the sky and the water of the look that is chosen, at once and in the
 * right colours, and then all that is drawn on them. It fills what it stands in and is only for the eyes.
 */
export function Sky(sea: SeaProps) {
  return (
    <div className="sky" aria-hidden="true">
      <Suspense fallback={null}>
        <Sea {...sea} />
      </Suspense>
    </div>
  );
}
