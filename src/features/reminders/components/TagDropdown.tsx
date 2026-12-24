import { Check, Flag } from 'lucide-react';
import type { ReminderTag } from '../../../domain/reminders/types';
import { MoreMenu } from '../../../core/ui/MoreMenu';

const TAGS: ReminderTag[] = ['General', 'Today', 'Urgent'];

interface TagDropdownProps {
  value: ReminderTag;
  onChange: (next: ReminderTag) => void;
}

/** How important a new one is: a quiet sign, or the word once it is more than usual. */
export function TagDropdown({ value, onChange }: TagDropdownProps) {
  return (
    <MoreMenu
      label={`Priority: ${value}`}
      className={value === 'General' ? 'icon-btn' : 'btn plain'}
      icon={
        value === 'General' ? (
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
