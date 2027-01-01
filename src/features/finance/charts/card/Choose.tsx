import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';

interface ChooseProps<T extends string> {
  /** What is chosen here, for a screen reader: 'Chart'. */
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; name: string }>;
  onChange: (value: T) => void;
  /** Quiet and small, for a choice inside one chart. Otherwise it looks like a heading. */
  small?: boolean;
}

/** One of a few names. The chosen one stands there like words, and a press shows the others below it. */
export function Choose<T extends string>({ label, value, options, onChange, small = false }: ChooseProps<T>) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const at = Math.max(0, options.findIndex((one) => one.value === value));
  const ways = () => [...(list.current?.querySelectorAll<HTMLElement>('[role=option]') ?? [])];

  useEffect(() => {
    if (!open) return;
    list.current?.scrollIntoView?.({ block: 'nearest' });
    list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true });
    const outside = ({ target }: Event) => {
      if (!wrap.current?.contains(target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const choose = (next: T) => {
    close();
    if (next !== value) onChange(next);
  };

  /** Where a key goes from the name that has the keyboard, or nowhere. A letter goes to the next name that begins with it. */
  const goal = (key: string, from: number): number | undefined => {
    const last = options.length - 1;
    if (key === 'ArrowDown') return Math.min(from + 1, last);
    if (key === 'ArrowUp') return Math.max(from - 1, 0);
    if (key === 'Home') return 0;
    if (key === 'End') return last;
    const starts = options.flatMap(({ name }, index) => (key.length === 1 && name.toLowerCase().startsWith(key.toLowerCase()) ? [index] : []));
    return starts.find((index) => index > from) ?? starts[0];
  };
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    const all = ways();
    const from = all.indexOf(event.target as HTMLElement);
    if (event.key === 'Tab') return close();
    const one = options[from];
    if (event.key === 'Escape') close();
    else if ((event.key === 'Enter' || event.key === ' ') && one) choose(one.value);
    else {
      const next = goal(event.key, from);
      if (next === undefined) return;
      all[next]?.focus();
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <span ref={wrap} className="finance-choose" data-small={small || undefined}>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${options[at]?.name ?? ''}`}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {options[at]?.name}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div ref={list} id={id} className="finance-choose-list" role="listbox" aria-label={label} onKeyDown={onKey}>
          {options.map((one, index) => (
            <div key={one.value} role="option" tabIndex={-1} aria-selected={index === at} onClick={() => choose(one.value)}>
              {one.name}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}
