import { Check, Flag } from 'lucide-react';
import type { ReminderTag } from '../../../domain/reminders/types';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { useNarrow } from '../hooks/useNarrow';

const TAGS: ReminderTag[] = ['General', 'Today', 'Urgent'];

interface TagDropdownProps {
  value: ReminderTag;
  onChange: (next: ReminderTag) => void;
}

/** How important a new one is: a quiet sign, or the word once it is more than usual. */
export function TagDropdown({ value, onChange }: TagDropdownProps) {
  // On a phone it has a line of its own, so there is room for the word.
  const isNarrow = useNarrow();
  const isUsual = value === 'General';
  const isSign = isUsual && !isNarrow;
  return (
    <MoreMenu
      label={`Priority: ${value}`}
      className={isSign ? 'icon-btn' : 'btn plain'}
      align={isNarrow ? 'start' : 'end'}
      icon={
        isSign ? (
          <Flag size={16} aria-hidden="true" />
        ) : (
          <span className="tag">
            {isUsual ? <Flag size={14} aria-hidden="true" /> : <i className="dot" data-kind={value} aria-hidden="true" />}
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
