import { Check, Flag, X } from 'lucide-react';
import type { ReminderTag } from '../../../domain/reminders/types';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { useNarrow } from '../../../core/ui/useNarrow';

const TAGS: ReminderTag[] = ['General', 'Today', 'Urgent'];

interface TagDropdownProps {
  value: ReminderTag;
  onChange: (next: ReminderTag) => void;
}

/** How important a new one is: a quiet sign, or the word once it is more than usual. */
export function TagDropdown({ value, onChange }: TagDropdownProps) {
  // On a phone it stands at the beginning of the second line.
  const isNarrow = useNarrow();
  const isUsual = value === 'General';
  return (
    <MoreMenu
      label={`Priority: ${value}`}
      className={isUsual ? 'icon-btn' : 'btn plain'}
      align={isNarrow ? 'start' : 'end'}
      icon={
        isUsual ? (
          <Flag size={16} aria-hidden="true" />
        ) : (
          <span className="tag">
            <i className="dot" data-kind={value} aria-hidden="true" />
            {value}
          </span>
        )
      }
    >
      {(close) =>
        TAGS.map((tag) => (
          <button
            key={tag}
            type="button"
            className="menu-item"
            aria-pressed={tag === value}
            onClick={() => {
              onChange(tag);
              close();
            }}
          >
            <span className="dot" data-kind={tag} aria-hidden="true" />
            <span>{tag}</span>
            {tag === value && <Check size={15} className="ms-auto" aria-hidden="true" />}
          </button>
        ))
      }
    </MoreMenu>
  );
}

/** It stays on for the next one. While nothing is typed there is nothing to choose, so one press turns it off. */
export function KeptTag({ value, onClear }: { value: ReminderTag; onClear: () => void }) {
  const words = `${value} stays on for the next one. Turn it off`;
  return (
    <button type="button" className="btn plain rem-kept-tag" aria-label={words} title={words} onClick={onClear}>
      <span className="tag">
        <i className="dot" data-kind={value} aria-hidden="true" />
        {value}
        <X size={12} aria-hidden="true" />
      </span>
    </button>
  );
}
