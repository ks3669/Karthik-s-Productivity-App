import { useEffect, useRef } from 'react';
import { CATEGORY_ORDER } from '../../../domain/reminders/listGroups';
import type { ReminderCategory } from '../../../domain/reminders/types';
import { categoryLabel } from './SortMenu';

interface CategoryChoiceProps {
  title: string;
  value: ReminderCategory | null;
  onChoose: (next: ReminderCategory | null) => void;
  onClose: () => void;
}

/** All categories in one line below the reminder. This way nobody has to carry it to another group. */
export function CategoryChoice({ title, value, onChoose, onClose }: CategoryChoiceProps) {
  const chosen = useRef<HTMLButtonElement>(null);
  useEffect(() => chosen.current?.focus({ preventScroll: true }), []);

  return (
    <div
      className="words rem-cats"
      role="group"
      aria-label={`Category for: ${title}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      {[...CATEGORY_ORDER, null].map((one) => (
        <button
          key={one ?? 'none'}
          ref={one === value ? chosen : undefined}
          type="button"
          className="word"
          aria-pressed={one === value}
          onClick={() => onChoose(one)}
        >
          <i className={one ? 'dot' : 'dot is-none'} data-kind={one ?? undefined} aria-hidden="true" />
          {categoryLabel(one)}
        </button>
      ))}
    </div>
  );
}
