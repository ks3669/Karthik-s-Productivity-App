import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

interface MoreMenuProps {
  label: string;
  /** What the button shows. Three dots when left out. */
  icon?: ReactNode;
  className?: string;
  align?: 'start' | 'end';
  /** `close` puts the keyboard back on the button. */
  children: (close: () => void) => ReactNode;
}

/** A button that opens a small list of actions, so they stay out of the way until needed. */
export function MoreMenu({ label, icon, className = 'icon-btn', align = 'end', children }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ up: false, start: align === 'start' });
  const id = useId();

  // Opens to the other side when the list would leave the page here and fits there.
  useLayoutEffect(() => {
    if (!open || !menu.current || !button.current) return;
    const page = menu.current.closest('.ws-stage-body')?.getBoundingClientRect() ??
      { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const spot = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu.current;
    const fitsStart = spot.left + width <= page.right;
    const fitsEnd = spot.right - width >= page.left;
    setPlace({
      up: spot.bottom + 6 + height > page.bottom && spot.top - 6 - height > page.top,
      start: align === 'start' ? fitsStart || !fitsEnd : fitsStart && !fitsEnd
    });
  }, [open, align]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        type="button"
        ref={button}
        className={className}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((shown) => !shown)}
      >
        {icon ?? <MoreHorizontal size={18} aria-hidden="true" />}
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          className={`menu${place.start ? ' menu-start' : ''}${place.up ? ' menu-up' : ''}`}
          role="group"
          aria-label={label}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
