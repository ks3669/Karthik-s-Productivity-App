import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import { afterUnfold } from './afterUnfold';
import { Unfold } from './Unfold';

/** As much stays free between a list and the edge of the page, in pixels. */
const EDGE = 12;

interface MoreMenuProps {
  label: string;
  /** What the button shows. Three dots when left out. */
  icon?: ReactNode;
  className?: string;
  align?: 'start' | 'end';
  /** Where there is such a part of the page around the button, the list opens at its end, in place. */
  within?: string;
  /** `close` puts the keyboard back on the button. `inPlace` says that the list does not float. */
  children: (close: () => void, inPlace: boolean) => ReactNode;
}

/** A button that opens a small list of actions, so they stay out of the way until needed. */
export function MoreMenu({ label, icon, className = 'icon-btn', align = 'end', within, children }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const [home, setHome] = useState<Element | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ up: false, start: align === 'start', shift: 0 });
  const id = useId();
  const inPlace = Boolean(home);

  // Opens to the other side when the list would leave the page here and fits there. On a phone it may fit
  // on neither side of a button in the middle. Then it moves until all of it is on the page.
  useLayoutEffect(() => {
    if (!open || inPlace || !menu.current || !button.current) return;
    const page = menu.current.closest('.ws-stage-body, .leaf')?.getBoundingClientRect() ??
      { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const spot = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu.current;
    const fitsStart = spot.left + width <= page.right;
    const fitsEnd = spot.right - width >= page.left;
    const start = align === 'start' ? fitsStart : fitsStart && !fitsEnd;
    setPlace({
      up: spot.bottom + 6 + height > page.bottom && spot.top - 6 - height > page.top,
      start,
      shift: start || fitsEnd ? 0 : page.left + EDGE - (spot.right - width)
    });
  }, [open, inPlace, align]);

  // In place it can come out below the end of the window, or under a card that lies there, as if nothing
  // had happened. So the page moves just far enough to show it.
  useEffect(() => {
    if (!open || !inPlace) return;
    return afterUnfold(() => menu.current, () => {
      const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      menu.current?.scrollIntoView?.({ block: 'nearest', behavior: isStill ? 'auto' : 'smooth' });
    });
  }, [open, inPlace]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };

  const press = ({ currentTarget }: MouseEvent<HTMLElement>) => {
    const around = within ? currentTarget.closest(within) : null;
    if (!open && around !== home) {
      // Drawn closed first, so that it can open softly.
      flushSync(() => setHome(around));
      void currentTarget.offsetHeight;
    }
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!wrap.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      // The browser closes a window of its own with Escape as well, unless it hears that this one was for us.
      event.preventDefault();
      setOpen(false);
      button.current?.focus({ preventScroll: true });
    };
    // Closing in place moves what is below. So there it waits until the press outside is over, or that
    // press would miss what it was meant for. It listens before anybody else, because a row keeps some
    // presses for itself, and then two lists would be open.
    const signals = inPlace ? ['click'] : ['pointerdown', 'focusin'];
    signals.forEach((signal) => document.addEventListener(signal, outside, true));
    document.addEventListener('keydown', escape, true);
    return () => {
      signals.forEach((signal) => document.removeEventListener(signal, outside, true));
      document.removeEventListener('keydown', escape, true);
    };
  }, [open, inPlace]);

  return (
    <span className="menu-wrap" ref={wrap}>
      <button
        type="button"
        ref={button}
        className={className}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={press}
      >
        {icon ?? <MoreHorizontal size={18} aria-hidden="true" />}
      </button>
      {home
        ? createPortal(
            <Unfold open={open} className="row-what">
              <div ref={menu} id={id} role="group" aria-label={label} className="words">
                {children(close, true)}
              </div>
            </Unfold>,
            home
          )
        : open && (
            <div
              ref={menu}
              id={id}
              className={`menu${place.start ? ' menu-start' : ''}${place.up ? ' menu-up' : ''}`}
              style={place.shift ? { marginRight: -place.shift } : undefined}
              role="group"
              aria-label={label}
            >
              {children(close, false)}
            </div>
          )}
    </span>
  );
}
