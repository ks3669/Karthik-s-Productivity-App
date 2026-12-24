import { X } from 'lucide-react';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { WeeklyMirrorStats } from '../../../domain/reminders/weeklyMirror';
import './moments.css';

interface WeeklyMirrorPanelProps {
  stats: WeeklyMirrorStats;
  onStartIgnition: (reminder: ReminderItem) => void;
  onShrink: (reminder: ReminderItem, stepTitle: string) => void;
  onLetGo: (id: string) => void;
  onClose: () => void;
}

/**
 * Calm, guilt-free weekly reflection panel computed 100% locally.
 * Surfaces honest numbers without fake streaks or cloud AI.
 */
export function WeeklyMirrorPanel({
  stats,
  onStartIgnition,
  onShrink,
  onLetGo,
  onClose
}: WeeklyMirrorPanelProps) {
  const { mostMoved } = stats;
  const numbers: Array<[string | number, string]> = [
    [stats.completedFirstTry, 'done on first try'],
    [stats.completedAfterMoving, 'done after moving'],
    [stats.stuckActiveCount, 'moved 3 times or more']
  ];
  if (stats.dangerWindowLabel) numbers.push([stats.dangerWindowLabel, 'when you reschedule most']);

  return (
    <section className="card mirror" aria-label="Weekly Mirror">
      <div className="mirror-head">
        <h2 className="mirror-title">Weekly Mirror</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Weekly Mirror" title="Close">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {!stats.hasAnyData ? (
        <p className="hint">
          Complete or reschedule a few reminders and your honest weekly patterns will show up here.
        </p>
      ) : (
        <>
          <dl className="mirror-grid">
            {numbers.map(([value, label]) => (
              <div key={label}>
                <dt className="hint">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          {mostMoved && (
            <div className="mirror-stuck">
              <span className="notice-text">
                Most postponed: {mostMoved.title} ({mostMoved.postponeCount}&times;)
              </span>
              <div className="notice-actions">
                <button type="button" className="btn" onClick={() => onStartIgnition(mostMoved)}>
                  Start 2m
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  title="Add one tiny first step"
                  onClick={() => onShrink(mostMoved, suggestStarterStep(mostMoved))}
                >
                  Shrink
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => onLetGo(mostMoved.id)}>
                  Let go
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
