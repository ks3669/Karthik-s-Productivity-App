import { Check, ChevronDown } from 'lucide-react';
import type { ReminderTag } from '../../../domain/reminders/types';
import { MoreMenu } from '../../../core/ui/MoreMenu';

const TAGS: ReminderTag[] = ['General', 'Today', 'Urgent'];

interface TagDropdownProps {
  value: ReminderTag;
  onChange: (next: ReminderTag) => void;
}

export function TagDropdown({ value, onChange }: TagDropdownProps) {
  return (
    <MoreMenu
      label={`Priority: ${value}`}
      className="btn btn-ghost"
      icon={
        <>
          <span className="dot" data-kind={value} aria-hidden="true" />
          <span>{value}</span>
          <ChevronDown size={13} aria-hidden="true" />
        </>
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
