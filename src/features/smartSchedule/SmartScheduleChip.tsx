import { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderSchedule
} from '../../domain/reminders/types';
import { hasActiveSchedule } from '../../domain/reminders/schedule';
import { useSmartSchedule } from './useSmartSchedule';
import './smartSchedule.css';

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
    : suggestion?.source === 'detected'
      ? 'Detected'
      : suggestion?.source === 'local-ml'
        ? 'Local AI'
        : null;

  const dynamicHint =
    suggestion?.reason ??
    (activeSuggestedCat && getCategoryHint ? getCategoryHint(activeSuggestedCat) : null);

  return (
    <div className="smart-sched-row" role="status" aria-live="polite">
      <div className="smart-sched-pill">
        <Sparkles size={13} className="smart-sched-icon" aria-hidden="true" />

        {status === 'ready' && suggestion && (
          <>
            {parts.length > 0 && (
              <span className="smart-sched-text">
                {canApplySchedule && suggestion?.cleanedTitle ? (
                  <>
                    Will save as: <strong>&ldquo;{suggestion.cleanedTitle}&rdquo;</strong> ·{' '}
                    <strong>{parts.join(' · ')}</strong>
                  </>
                ) : (
                  <>
                    Suggested: <strong>{parts.join(' · ')}</strong>
                  </>
                )}
              </span>
            )}
            {parts.length > 0 && sourceBadge && <span className="smart-sched-badge">{sourceBadge}</span>}
            {dynamicHint && (
              <span className="smart-sched-reason" title={dynamicHint}>
                {dynamicHint}
              </span>
            )}
            {parts.length > 0 && (
              <button
                type="button"
                className="smart-sched-apply-btn"
                onClick={() =>
                  onApply({
                    ...(canApplySchedule ? { schedule: suggestion.schedule } : {}),
                    ...(canApplyCategory ? { category: suggestion.category } : {})
                  })
                }
              >
                Apply
              </button>
            )}
          </>
        )}

        {status === 'needs-opt-in' && (
          <>
            <span className="smart-sched-text">Smart categories run privately on your device</span>
          </>
        )}

        {status === 'downloading' && (
          <span className="smart-sched-text">
            {downloadProgress >= 99
              ? 'Preparing on-device model…'
              : `Downloading on-device model… ${downloadProgress}%`}
          </span>
        )}

        {(status === 'needs-opt-in' || (status === 'ready' && canEnable && !currentCategory)) && (
          <button type="button" className="smart-sched-apply-btn" onClick={enableModel}>
            Enable smart categories (26 MB)
          </button>
        )}

        {status === 'model-error' && (
          <>
            <span className="smart-sched-text">Smart categories couldn’t load.</span>
            <button type="button" className="smart-sched-apply-btn" onClick={enableModel}>Retry</button>
          </>
        )}

        <button
          type="button"
          className="smart-sched-dismiss-btn"
          onClick={() => {
            if (canApplyCategory && suggestion?.category) {
              onDismissSuggestion?.(suggestion.category);
            }
            dismiss();
          }}
          aria-label="Dismiss suggestion"
          title="Dismiss"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
