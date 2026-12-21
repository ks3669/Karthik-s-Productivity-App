import { BellRing, CalendarClock, Check, Clock, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';
import { useReminderAlerts } from './ReminderAlertsContext';

export function AlertToastStack({ onOpenReminders }: { onOpenReminders: () => void }) {
  const { activeAlerts, markAlertViewed, snoozeAlert } = useReminderAlerts();

  if (activeAlerts.length === 0) return null;

  return (
    <div className="alert-toast-stack" role="region" aria-label="Reminder notifications">
      <AnimatePresence initial={false}>
        {activeAlerts.map(({ occurrenceKey, reminder }) => {
          const sched = formatScheduleSummary(reminder.schedule);
          const hasSched = hasActiveSchedule(reminder.schedule);
          const pendingSubs = reminder.subReminders.filter((s) => !s.completed);

          return (
            <m.div
              key={occurrenceKey}
              layout
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="alert-toast-card"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="alert-toast-icon" aria-hidden="true">
                    <BellRing size={14} />
                  </span>
                  <span className="font-bold text-[0.92rem] leading-snug truncate">
                    {reminder.title}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => markAlertViewed(occurrenceKey)}
                  aria-label="Dismiss notification"
                  className="alert-toast-close"
                >
                  <X size={14} />
                </button>
              </div>

              {hasSched && (
                <div className="mt-1.5 inline-flex items-center gap-1.5 text-[0.74rem] font-semibold opacity-80">
                  <CalendarClock size={12} aria-hidden="true" />
                  <span>{sched}</span>
                </div>
              )}

              {pendingSubs.length > 0 && (
                <ul className="mt-2 pl-4 list-disc text-[0.79rem] opacity-90 space-y-0.5">
                  {pendingSubs.slice(0, 3).map((sub) => (
                    <li key={sub.id}>{sub.title}</li>
                  ))}
                  {pendingSubs.length > 3 && (
                    <li className="list-none opacity-75">+{pendingSubs.length - 3} more</li>
                  )}
                </ul>
              )}

              <div className="flex items-center justify-between gap-2 mt-3 flex-wrap">
                <div className="flex items-center gap-1">
                  <Clock size={11} className="opacity-65 mr-0.5" aria-hidden="true" />
                  {(['15m', '1h', 'tomorrow'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void snoozeAlert(occurrenceKey, reminder, mode)}
                      className="alert-snooze-chip"
                      title={`Snooze for ${mode}`}
                    >
                      {mode === 'tomorrow' ? 'Tomorrow' : mode}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenReminders();
                      markAlertViewed(occurrenceKey);
                    }}
                    className="alert-toast-btn-secondary"
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => markAlertViewed(occurrenceKey)}
                    className="alert-toast-btn-primary"
                  >
                    <Check size={12} aria-hidden="true" />
                    <span>Got it</span>
                  </button>
                </div>
              </div>
            </m.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
