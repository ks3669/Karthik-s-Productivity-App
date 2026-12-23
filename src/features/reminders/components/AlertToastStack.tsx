import { useEffect, useRef, useState } from 'react';
import { BellRing, CalendarClock, Check, Clock, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';
import { useReminderAlerts, type ActiveAlertItem } from './ReminderAlertsContext';

/** Cards shown at once. The line above them says how many are due in all. */
const MAX_VISIBLE_ALERTS = 4;

/**
 * Words for screen readers each time a new alert arrives. The cards alone are silent to them.
 * The id changes with every announcement, so the same words twice in a row are read out twice.
 */
function useAlertAnnouncement(activeAlerts: ActiveAlertItem[]): { id: number; text: string } {
  const [announcement, setAnnouncement] = useState({ id: 0, text: '' });
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const fresh = activeAlerts.filter((a) => !seenRef.current.has(a.occurrenceKey));
    seenRef.current = new Set(activeAlerts.map((a) => a.occurrenceKey));
    let text: string;
    if (activeAlerts.length === 0) {
      text = '';
    } else if (fresh.length === 1) {
      text = `Reminder due: ${fresh[0].reminder.title}`;
    } else if (fresh.length > 1) {
      text = `${fresh.length} reminders due. Latest: ${fresh[0].reminder.title}`;
    } else {
      return; // Nothing new arrived.
    }
    setAnnouncement((prev) => (text === '' && prev.text === '' ? prev : { id: prev.id + 1, text }));
  }, [activeAlerts]);

  return announcement;
}

export function AlertToastStack({ onOpenReminders }: { onOpenReminders: () => void }) {
  const { activeAlerts } = useReminderAlerts();
  const announcement = useAlertAnnouncement(activeAlerts);

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">
        <span key={announcement.id}>{announcement.text}</span>
      </div>
      <AlertCards onOpenReminders={onOpenReminders} />
    </>
  );
}

function AlertCards({ onOpenReminders }: { onOpenReminders: () => void }) {
  const { activeAlerts, markAlertViewed, dismissAllAlerts, snoozeAlert } = useReminderAlerts();

  if (activeAlerts.length === 0) return null;

  const visibleAlerts = activeAlerts.slice(0, MAX_VISIBLE_ALERTS);
  const hiddenCount = activeAlerts.length - visibleAlerts.length;

  return (
    <div className="alert-toast-stack" role="region" aria-label="Reminder notifications">
      {activeAlerts.length > 1 && (
        <div className="alert-toast-card alert-toast-summary">
          <span className="text-[0.78rem] font-semibold">
            {activeAlerts.length} reminders due
            {hiddenCount > 0 ? ` · newest ${visibleAlerts.length} shown` : ''}
          </span>
          <button type="button" onClick={dismissAllAlerts} className="alert-toast-btn-secondary">
            Clear all
          </button>
        </div>
      )}
      <AnimatePresence initial={false}>
        {visibleAlerts.map(({ occurrenceKey, reminder }) => {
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
