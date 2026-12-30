import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useOptionalAppTheme } from '../theme/ThemeContext';
import { Sky } from './Sky';
import './shore.css';

/** With less room than this there would be only a strip of water. */
const LEAST_ROOM = 200;

/** Always the same one, so that a new height does not draw it again. */
const PICTURE = <Sky sailed={0} />;

/**
 * All the room that a short list leaves free, with the sea of Home in it. Below a long list it is only the room
 * that the last rows need to come to rest. Whoever has turned the picture off has a plain page.
 *
 * How much room there is, is asked here and not in the styles (`@container`, 100%). They also see the sizes that
 * the browser only tries out while it lays out the page. The picture went and came back with those, and faded in
 * again with every row under the mouse.
 */
export function Shore({ isEmpty }: { isEmpty: boolean }) {
  const wantsPicture = (useOptionalAppTheme()?.settings.backdrop ?? 'picture') === 'picture' && !isEmpty;
  const place = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const room = place.current;
    if (!room || !wantsPicture) return;
    const look = () => setHeight(room.clientHeight);
    look();
    if (typeof ResizeObserver === 'undefined') return;
    // A row that opens above changes the room on every frame. The picture follows with the next one: a second size in
    // the same frame is one too many for Safari, which reports an error then.
    let next = 0;
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(next);
      next = requestAnimationFrame(look);
    });
    watch.observe(room);
    return () => {
      cancelAnimationFrame(next);
      watch.disconnect();
    };
  }, [wantsPicture]);
  return (
    <div className="shore" ref={place} style={{ '--room': `${height}px` } as CSSProperties}>
      {wantsPicture && height > LEAST_ROOM && PICTURE}
    </div>
  );
}
