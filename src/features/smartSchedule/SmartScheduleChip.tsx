import { useEffect } from 'react';
import { Notice } from '../../core/ui/Notice';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderSchedule
} from '../../domain/reminders/types';
import { hasActiveSchedule } from '../../domain/reminders/schedule';
import { useSmartSchedule } from './useSmartSchedule';

export interface SmartSuggestionApplyPayload {
  schedule?: ReminderSchedule | null;
  category?: ReminderCategory | null;
}

interface SmartScheduleChipProps {
  title: string;
  currentSchedule: ReminderSchedule | null;
  currentCategory?: ReminderCategory | null;
  getCategoryHint?: (category: ReminderCategory) => string | null;
  onApply: (payload: SmartSuggestionApplyPayload) => void;
  onDismissSuggestion?: (category: ReminderCategory | null) => void;
  onSuggestedCategoryChange?: (category: ReminderCategory | null) => void;
}

export function SmartScheduleChip({
  title,
  currentSchedule,
  currentCategory,
  getCategoryHint,
  onApply,
  onDismissSuggestion,
  onSuggestedCategoryChange
}: SmartScheduleChipProps) {
  const alreadyHasSched = hasActiveSchedule(currentSchedule);
  const {
    status,
    suggestion,
    downloadProgress,
    canEnable,
    enableModel,
    dismiss
  } = useSmartSchedule(title, !alreadyHasSched || !currentCategory);

  const canApplySchedule = Boolean(suggestion?.source === 'detected' && suggestion.schedule && !alreadyHasSched);
  const canApplyCategory = Boolean(suggestion?.category && suggestion.category !== currentCategory);
  const activeSuggestedCat = status === 'ready' && canApplyCategory ? (suggestion?.category ?? null) : null;

  useEffect(() => {
    onSuggestedCategoryChange?.(activeSuggestedCat);
  }, [activeSuggestedCat, onSuggestedCategoryChange]);

  if (status === 'idle' || status === 'unsure') return null;

  if (status === 'ready' && !canApplySchedule && !canApplyCategory && (!canEnable || currentCategory)) {
    return null;
  }

  const parts: string[] = [];
  if (canApplySchedule && suggestion?.displayLabel) parts.push(suggestion.displayLabel);
  if (canApplyCategory && suggestion?.category) {
    parts.push(REMINDER_CATEGORY_LABELS[suggestion.category]);
  }

  const sourceBadge = suggestion?.personalized
    ? 'Learned locally'
    : suggestion?.source === 'local-ml'
      ? 'Local AI'
      : null;

  const dynamicHint =
    suggestion?.reason ??
    (activeSuggestedCat && getCategoryHint ? getCategoryHint(activeSuggestedCat) : null);

  const answer = (label: string, run: () => void, quiet = false) => (
    <button type="button" className={`btn smart-sched-apply-btn${quiet ? ' btn-ghost' : ''}`} onClick={run}>
      {label}
    </button>
  );
  const found = status === 'ready' && suggestion && parts.length > 0;

  return (
    <Notice
      className="smart-sched-row"
      closeLabel="Dismiss suggestion"
      onClose={() => {
        if (canApplyCategory && suggestion?.category) {
          onDismissSuggestion?.(suggestion.category);
        }
        dismiss();
      }}
      actions={
        <>
          {found &&
            answer('Apply', () =>
              onApply({
                ...(canApplySchedule ? { schedule: suggestion.schedule } : {}),
                ...(canApplyCategory ? { category: suggestion.category } : {})
              })
            )}
          {(status === 'needs-opt-in' || (status === 'ready' && canEnable && !currentCategory)) &&
            answer('Enable smart categories (26 MB)', enableModel, true)}
          {status === 'model-error' && answer('Retry', enableModel)}
        </>
      }
    >
      {found && (
        <>
          {canApplySchedule && suggestion.cleanedTitle
            ? <>Will save as: &ldquo;{suggestion.cleanedTitle}&rdquo; · {parts.join(' · ')}</>
            : <>Suggested: {parts.join(' · ')}</>}
          {sourceBadge && <span className="count"> · {sourceBadge}</span>}
        </>
      )}
      {status === 'ready' && dynamicHint && <span className="count"> {dynamicHint}</span>}
      {status === 'needs-opt-in' && 'Smart categories run privately on your device'}
      {status === 'downloading' &&
        (downloadProgress >= 99
          ? 'Preparing on-device model…'
          : `Downloading on-device model… ${downloadProgress}%`)}
      {status === 'model-error' && 'Smart categories couldn’t load.'}
    </Notice>
  );
}
