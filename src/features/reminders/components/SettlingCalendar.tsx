import { Component, type ReactNode, type RefObject } from 'react';
import type { CalendarView } from './calendarModel';
import { isStill } from '../../../core/ui/isStill';

interface SettlingCalendarProps {
  /** The calendar around it. */
  calendar: RefObject<HTMLElement | null>;
  view: CalendarView;
  offset: number;
  /** What stands where. Only when one of these is another one something can move. */
  days: readonly object[];
  anyDay: readonly object[];
  inHand: object | null;
  children: ReactNode;
}

/** These grow and shrink softly, and all that is below them glides along. */
const GROWING = '.cal-any, .cal-in';
/** These slide. The names of the days do too, because on a phone the days stand below each other. */
const SLIDING = ':is(.cal-day-head, .cal-free, .cal-items > li):not(.cal-gap, .cal-held)';
/** The same curve as `--soft`. */
const easing = 'cubic-bezier(0.3, 0.6, 0.25, 1)';

/** How high everything is, and where it stands, also what is still on its way. */
function look(calendar: HTMLElement) {
  const heights = new Map<HTMLElement, number>();
  const places = new Map<HTMLElement, { x: number; y: number }>();
  for (const part of calendar.querySelectorAll<HTMLElement>(GROWING)) {
    heights.set(part, part.offsetHeight);
    const from = part.getBoundingClientRect();
    for (const one of part.querySelectorAll<HTMLElement>(SLIDING)) {
      const { left, top } = one.getBoundingClientRect();
      places.set(one, { x: left - from.left, y: top - from.top });
    }
  }
  return { heights, places };
}

/** Cancel at the measured positions so a new motion can continue from there. */
function stopMovement(parts: Iterable<HTMLElement>, isTurned: boolean) {
  for (const part of parts) {
    for (const movement of part.getAnimations?.({ subtree: true }) ?? []) {
      if (movement.id === 'settle' || (isTurned && movement.id === 'turn')) movement.cancel();
    }
  }
}

/**
 * The days of the calendar, which never jump. Other days come from the side they are on, the entries make
 * room for each other, and what is below glides to its new place. It is a class because only a class is
 * asked right before the page changes, and that is when the old places can be read.
 */
export class SettlingCalendar extends Component<SettlingCalendarProps> {
  override getSnapshotBeforeUpdate(before: SettlingCalendarProps): ReturnType<typeof look> | null {
    const calendar = this.props.calendar.current;
    const isOther = (['view', 'offset', 'days', 'anyDay', 'inHand'] as const).some((key) => before[key] !== this.props[key]);
    return isOther && calendar && !isStill() ? look(calendar) : null;
  }

  override componentDidUpdate(before: SettlingCalendarProps, _state: unknown, was: ReturnType<typeof look> | null) {
    const { view, offset, calendar: { current: calendar } } = this.props;
    if (!was || !calendar) return;
    const isSameView = before.view === view;
    const isTurned = !isSameView || before.offset !== offset;
    stopMovement(was.heights.keys(), isTurned);
    const now = look(calendar);
    const soft = { id: 'settle', duration: isTurned ? 260 : 210, easing };
    for (const [part, height] of now.heights) {
      const from = was.heights.get(part) ?? height;
      // Only up and down, or the arrows beside the days would be cut off.
      if (from !== height) part.animate?.({ height: [`${from}px`, `${height}px`], overflowY: ['clip', 'clip'] }, soft);
    }
    if (isTurned) {
      const x = isSameView ? Math.sign(offset - before.offset) * 14 : 0;
      const days = calendar.querySelector('.cal-in > :first-child');
      days?.animate?.({ opacity: [0, 1], transform: [`translateX(${x}px)`, 'none'] }, { ...soft, id: 'turn' });
      return;
    }
    for (const [one, { x, y }] of now.places) {
      const from = was.places.get(one);
      if (!from) one.animate?.({ opacity: [0, 1] }, soft);
      else if (Math.abs(from.x - x) > 0.5 || Math.abs(from.y - y) > 0.5) {
        one.animate?.({ transform: [`translate(${from.x - x}px, ${from.y - y}px)`, 'none'] }, soft);
      }
    }
  }

  override render() {
    return this.props.children;
  }
}
