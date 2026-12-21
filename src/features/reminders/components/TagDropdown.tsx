import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { ReminderTag } from '../../../domain/reminders/types';

const TAG_OPTIONS: Array<{ value: ReminderTag; label: string; dotClass: string }> = [
  { value: 'General', label: 'General', dotClass: 'tag-dot-general' },
  { value: 'Today', label: 'Today', dotClass: 'tag-dot-today' },
  { value: 'Urgent', label: 'Urgent', dotClass: 'tag-dot-urgent' }
];

interface TagDropdownProps {
  value: ReminderTag;
  onChange: (next: ReminderTag) => void;
}

export function TagDropdown({ value, onChange }: TagDropdownProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = TAG_OPTIONS.find((t) => t.value === value) ?? TAG_OPTIONS[0];

  return (
    <div ref={wrapRef} className="rem-tag-wrap">
      <button
        type="button"
        aria-label="Reminder priority tag"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`rem-tag-dropdown-btn${open ? ' open' : ''}`}
      >
        <span className={`rem-tag-dot ${current.dotClass}`} aria-hidden="true" />
        <span className="rem-tag-dropdown-label">{current.label}</span>
        <ChevronDown
          size={14}
          className={`rem-tag-chevron${open ? ' rotated' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div role="listbox" aria-label="Reminder priority options" className="rem-tag-menu">
          {TAG_OPTIONS.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`rem-tag-option${active ? ' selected' : ''}`}
              >
                <span className={`rem-tag-dot ${opt.dotClass}`} aria-hidden="true" />
                <span className="flex-1 text-left">{opt.label}</span>
                {active && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
