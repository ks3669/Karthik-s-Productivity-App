import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import type { AppView } from '../../../core/theme/ThemeContext';
import { useLeaves } from '../../../core/ui/leaves';
import { useNarrow } from '../../../core/ui/useNarrow';
import type { HomeLine } from '../homeLine';
import type { HomeReminders } from '../reminders';
import { FindBar, type FindRestProps } from './FindBar';

interface HomeBarProps {
  reminders: Pick<HomeReminders, 'all' | 'add' | 'addMany' | 'takenBack'>;
  onNavigate: (view: AppView) => void;
  found: { Rest: ComponentType<FindRestProps> | null; near: () => void };
  typed?: HomeLine;
}

/** The line in the middle of Home. Whoever just begins to type there is in it already. */
export function HomeBar({ reminders, onNavigate, found, typed }: HomeBarProps) {
  const place = useRef<HTMLDivElement>(null);
  const [isFinding, setIsFinding] = useState(false);
  const isNarrow = useNarrow();
  // The list of today has the same line. While something lies on the page, that one does the work.
  const isCovered = useLeaves().length > 0;
  useRoom(place, isFinding && !isCovered);
  useTypedAnywhere(place, !isCovered);
  return (
    <div ref={place} className="home-bar">
      <FindBar
        reminders={reminders.all}
        onNavigate={onNavigate}
        onAdd={reminders.add}
        onAddMany={reminders.addMany}
        takenBack={isCovered ? null : reminders.takenBack}
        typed={typed}
        Rest={isCovered ? null : found.Rest}
        onNear={found.near}
        onOpen={setIsFinding}
        placeholder={isNarrow ? 'Find or add anything' : 'Find anything, or add it, like “call mom Friday 3 PM”'}
      />
    </div>
  );
}

/** So much room below the line there is at least for what is found, and more than the second one it never takes. */
const NEEDS = [320, 560] as const;
const EDGE = 8;

/**
 * Makes room for what is found. The line stands in the middle of the page, and on a phone the letters cover all that is
 * below it. There it goes up to the top. On a big screen it stays where it is, with everything below it. Only when that
 * needs more room, like a whole month to pick a day from, does it go up, and only as far as it has to.
 */
function useRoom(place: RefObject<HTMLDivElement | null>, isFinding: boolean) {
  useLayoutEffect(() => {
    const bar = place.current;
    const line = bar?.firstElementChild;
    const page = bar?.closest('.home')?.parentElement;
    if (!isFinding || !bar || !line || !page) return;
    const seen = window.visualViewport;
    const isSmall = window.matchMedia?.('(max-width: 700px), (pointer: coarse)').matches;
    let up = 0;
    const make = () => {
      // Its place on the page. Only the white part of it goes up.
      const own = line.getBoundingClientRect();
      const around = page.getBoundingClientRect();
      // The page reaches up behind the bar, and its words begin below that.
      const start = around.top + (parseFloat(getComputedStyle(page).paddingTop) || 0);
      const top = Math.max(start, seen?.offsetTop ?? 0) + EDGE;
      const end = Math.min(around.bottom, (seen?.offsetTop ?? 0) + (seen?.height ?? window.innerHeight)) - EDGE;
      const found = bar.querySelector('.universal-search-results')?.scrollHeight ?? 0;
      const needs = Math.min(Math.max(found, NEEDS[0]), NEEDS[1]) + EDGE;
      const goal = isSmall ? top : Math.max(top, Math.min(own.top, end - needs - own.height));
      // With the next letter less may be found. The line does not go down again under somebody who types.
      up = Math.min(up, Math.round(goal - own.top));
      bar.style.setProperty('--up', `${up}px`);
      bar.style.setProperty('--room', `${Math.max(160, Math.round(end - (own.bottom + up) - EDGE))}px`);
      bar.toggleAttribute('data-up', up < 0);
    };
    // The letters on the screen come in and go, and a phone is turned.
    const again = () => {
      up = 0;
      make();
    };
    make();
    const more = new MutationObserver(make);
    more.observe(bar, { childList: true, subtree: true });
    const parts = [seen, window].filter((part) => part !== null && part !== undefined);
    parts.forEach((part) => part.addEventListener('resize', again));
    seen?.addEventListener('scroll', again);
    return () => {
      more.disconnect();
      parts.forEach((part) => part.removeEventListener('resize', again));
      seen?.removeEventListener('scroll', again);
      bar.removeAttribute('data-up');
    };
  }, [place, isFinding]);
}

/** Here letters already mean something. */
const TAKES_LETTERS = 'input, textarea, select, [contenteditable="true"]';
/** Something is open that is asked about first. */
const ASKS = '.menu, [role="dialog"], dialog[open]';

/** Somebody comes to Home and types. The letters go into the line, also the first one. */
function useTypedAnywhere(place: RefObject<HTMLDivElement | null>, isOn: boolean) {
  useEffect(() => {
    if (!isOn) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      // A space presses a button or moves the page.
      if (key.length !== 1 || key === ' ') return;
      if (target instanceof Element && target.closest(TAKES_LETTERS)) return;
      if (document.querySelector(ASKS)) return;
      place.current?.querySelector('input')?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [place, isOn]);
}
