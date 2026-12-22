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
  onApply: (payload: SmartSuggestionApplyPayload) => void;
}

export function SmartScheduleChip({
  title,
  currentSchedule,
  currentCategory,
  onApply
}: SmartScheduleChipProps) {
  const alreadyHasSched = hasActiveSchedule(currentSchedule);
  const {
    status,
    suggestion,
    downloadProgress,
    aiMessage,
    canEnable,
    enableModel,
    askAi,
    dismiss
  } = useSmartSchedule(title, !alreadyHasSched || !currentCategory);

  if (status === 'idle') return null;

  const canApplySchedule = Boolean(suggestion?.schedule && !alreadyHasSched);
  // A weekday/weekend prediction is optional, never part of applying a category.
  const optionalDay = canApplySchedule && suggestion?.source === 'local-ml' && suggestion.dayType;
  const canApplyCategory = Boolean(suggestion?.category && suggestion.category !== currentCategory);

  if (status === 'ready' && !canApplySchedule && !canApplyCategory && (!canEnable || currentCategory)) {
    return null;
  }

  const parts: string[] = [];
  if (canApplySchedule && !optionalDay && suggestion?.displayLabel) parts.push(suggestion.displayLabel);
  if (canApplyCategory && suggestion?.category) {
    parts.push(REMINDER_CATEGORY_LABELS[suggestion.category]);
  }

  const sourceBadge =
    suggestion?.source === 'detected'
      ? 'Detected'
      : suggestion?.source === 'local-ml'
        ? 'Local AI'
        : suggestion?.source === 'gemini'
          ? 'Gemini'
          : suggestion?.source === 'openai'
            ? 'AI'
            : suggestion?.source === 'ollama'
              ? 'Local AI'
              : null;

  return (
    <div className="smart-sched-row" role="status" aria-live="polite">
      <div className="smart-sched-pill">
        <Sparkles size={13} className="smart-sched-icon" aria-hidden="true" />

        {status === 'ready' && suggestion && (
          <>
            {parts.length > 0 && (
              <span className="smart-sched-text">Suggested: <strong>{parts.join(' · ')}</strong></span>
            )}
            {(parts.length > 0 || optionalDay) && sourceBadge && <span className="smart-sched-badge">{sourceBadge}</span>}
            {suggestion.reason && (
              <span className="smart-sched-reason" title={suggestion.reason}>
                {suggestion.reason}
              </span>
            )}
            {parts.length > 0 && (
              <button
                type="button"
                className="smart-sched-apply-btn"
                onClick={() =>
                  onApply({
                    ...(canApplySchedule && !optionalDay ? { schedule: suggestion.schedule } : {}),
                    ...(canApplyCategory ? { category: suggestion.category } : {})
                  })
                }
              >
                Apply
              </button>
            )}
            {optionalDay && (
              <button type="button" className="smart-sched-ai-btn"
                onClick={() => onApply({ schedule: suggestion.schedule })}>
                Schedule for {suggestion.displayLabel}
              </button>
            )}
          </>
        )}

        {status === 'needs-opt-in' && (
          <>
            <span className="smart-sched-text">Smart categories run privately on your device</span>
            <button type="button" className="smart-sched-ai-btn" onClick={askAi}>
              Ask AI
            </button>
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
            Enable smart categories (32 MB)
          </button>
        )}

        {status === 'model-error' && (
          <>
            <span className="smart-sched-text">Smart categories couldn’t load.</span>
            <button type="button" className="smart-sched-apply-btn" onClick={enableModel}>Retry</button>
          </>
        )}

        {status === 'unsure' && (
          <>
            <span className="smart-sched-text">Not sure how to organize this</span>
            <button type="button" className="smart-sched-ai-btn" onClick={askAi}>
              Ask AI
            </button>
          </>
        )}

        {status === 'ai-loading' && (
          <span className="smart-sched-text">Asking AI for a suggestion…</span>
        )}

        {status === 'ai-error' && (
          <span className="smart-sched-text">{aiMessage || 'Could not suggest right now.'}</span>
        )}

        <button
          type="button"
          className="smart-sched-dismiss-btn"
          onClick={dismiss}
          aria-label="Dismiss suggestion"
          title="Dismiss"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
