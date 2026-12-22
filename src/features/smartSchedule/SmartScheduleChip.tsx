import { Sparkles, X } from 'lucide-react';
import { hasActiveSchedule } from '../../domain/reminders/schedule';
import type { ReminderSchedule } from '../../domain/reminders/types';
import { buildSuggestedSchedule, LOCATION_LABEL } from './scheduleMapper';
import { useSmartSchedule } from './useSmartSchedule';
import './smartSchedule.css';

interface SmartScheduleChipProps {
  title: string;
  currentSchedule: ReminderSchedule | null;
  onApply: (schedule: ReminderSchedule) => void;
}

export function SmartScheduleChip({
  title,
  currentSchedule,
  onApply
}: SmartScheduleChipProps) {
  const alreadyScheduled = hasActiveSchedule(currentSchedule);
  const { status, suggestion, aiMessage, askAi, dismiss } = useSmartSchedule(
    title,
    !alreadyScheduled
  );

  if (alreadyScheduled || status === 'idle') return null;

  const built = suggestion
    ? buildSuggestedSchedule(suggestion.dayType, suggestion.timeOfDay)
    : null;
  const locationHint = suggestion?.location ? LOCATION_LABEL[suggestion.location] : null;
  const sourceBadge =
    suggestion?.source === 'local-ml'
      ? 'Local ML'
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

        {built && suggestion && (status === 'local-confident' || status === 'ai-ready') && (
          <>
            <span className="smart-sched-text">
              Suggested: <strong>{built.displayLabel}</strong>
              {locationHint ? ` · ${locationHint}` : ''}
            </span>
            {sourceBadge && <span className="smart-sched-badge">{sourceBadge}</span>}
            {suggestion.reason && (
              <span className="smart-sched-reason" title={suggestion.reason}>
                {suggestion.reason}
              </span>
            )}
            <button
              type="button"
              className="smart-sched-apply-btn"
              onClick={() => onApply(built.schedule)}
            >
              Apply
            </button>
          </>
        )}

        {status === 'local-unsure' && (
          <>
            <span className="smart-sched-text">Not sure when to schedule this</span>
            <button
              type="button"
              className="smart-sched-ai-btn"
              onClick={askAi}
            >
              Ask AI
            </button>
          </>
        )}

        {status === 'ai-loading' && (
          <span className="smart-sched-text">Asking AI for a suggested time…</span>
        )}

        {status === 'ai-error' && (
          <span className="smart-sched-text">{aiMessage || 'Could not suggest a time.'}</span>
        )}

        <button
          type="button"
          className="smart-sched-dismiss-btn"
          onClick={dismiss}
          aria-label="Dismiss schedule suggestion"
          title="Dismiss"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
