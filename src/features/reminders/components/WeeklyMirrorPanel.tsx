import { Sparkles, X, Zap } from 'lucide-react';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { WeeklyMirrorStats } from '../../../domain/reminders/weeklyMirror';
import './focusTools.css';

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
  return (
    <div className="weekly-mirror-panel" role="region" aria-label="Weekly Honest Mirror">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[0.74rem] font-extrabold uppercase tracking-wide">
          <Sparkles size={12} className="rem-pink-capsule-icon" aria-hidden="true" />
          <span>Weekly Mirror</span>
        </span>
        <button
          type="button"
          className="overdue-triage-dismiss"
          onClick={onClose}
          aria-label="Close Weekly Mirror"
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      {!stats.hasAnyData ? (
        <p className="mt-2 text-[0.78rem] opacity-75">
          Complete or reschedule a few reminders and your honest weekly patterns will show up here.
        </p>
      ) : (
        <>
          <div className="weekly-mirror-grid">
            <div className="weekly-mirror-stat">
              <span className="weekly-mirror-num">{stats.completedFirstTry}</span>
              <span className="weekly-mirror-label">Done on first try (7d)</span>
            </div>
            <div className="weekly-mirror-stat">
              <span className="weekly-mirror-num">{stats.completedAfterMoving}</span>
              <span className="weekly-mirror-label">Done after moving (7d)</span>
            </div>
            <div className="weekly-mirror-stat">
              <span className="weekly-mirror-num">{stats.stuckActiveCount}</span>
              <span className="weekly-mirror-label">Moved 3+ times</span>
            </div>
            {stats.dangerWindowLabel && (
              <div className="weekly-mirror-stat">
                <span className="text-[0.86rem] font-bold">{stats.dangerWindowLabel}</span>
                <span className="weekly-mirror-label">Most common reschedule time</span>
              </div>
            )}
          </div>

          {stats.mostMoved && (
            <div className="weekly-mirror-stuck">
              <span className="text-[0.78rem]">
                Most postponed: <strong>{stats.mostMoved.title}</strong> ({stats.mostMoved.postponeCount}&times;)
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  className="overdue-triage-btn inline-flex items-center gap-1"
                  onClick={() => onStartIgnition(stats.mostMoved!)}
                >
                  <Zap size={11} aria-hidden="true" />
                  <span>Start 2m</span>
                </button>
                <button
                  type="button"
                  className="overdue-triage-btn"
                  onClick={() => onShrink(stats.mostMoved!, suggestStarterStep(stats.mostMoved!))}
                >
                  Shrink
                </button>
                <button
                  type="button"
                  className="avoidance-radar-btn is-ghost"
                  onClick={() => onLetGo(stats.mostMoved!.id)}
                >
                  Let Go
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
