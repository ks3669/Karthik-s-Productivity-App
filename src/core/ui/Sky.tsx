import { lazy, Suspense, type ComponentType } from 'react';
import type { SeaProps } from './Sea';
import { askAgain } from '../utils/askAgain';
import './sky.css';
import './sea.css';

/** The hills, the islands and the boat come a moment later, so that the page itself is there sooner. */
const load = (): Promise<{ default: ComponentType<SeaProps> }> =>
  askAgain(() => import('./Sea')).then((m) => ({ default: m.Sea }), () => ({ default: () => null }));

/**
 * Whoever opens Home is going to see it, so it is asked for right away (`theme-init.js` has written down what
 * comes). It is small. Asked for later it would wait behind all the pages that are loaded ahead, and on a slow
 * phone it would come long after the words.
 */
const early = document.body?.matches('[data-view=home][data-backdrop=picture]') ? load() : null;
const Sea = lazy(() => early ?? load());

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
