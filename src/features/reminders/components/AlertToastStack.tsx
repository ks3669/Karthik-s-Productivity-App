import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';
import { useReminderAlerts, type ActiveAlertItem } from './ReminderAlertsContext';
import './alerts.css';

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
          <span>
            {activeAlerts.length} reminders due
            {hiddenCount > 0 ? ` · newest ${visibleAlerts.length} shown` : ''}
          </span>
          <button type="button" onClick={dismissAllAlerts} className="btn btn-ghost">
            Clear all
          </button>
        </div>
      )}
      <AnimatePresence initial={false}>
        {visibleAlerts.map(({ occurrenceKey, reminder }) => {
          const pendingSubs = reminder.subReminders.filter((s) => !s.completed);

          return (
            <m.div
              key={occurrenceKey}
              layout
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="alert-toast-card"
            >
              <div className="alert-toast-head">
                <span className="alert-toast-title truncate">{reminder.title}</span>
                <button
                  type="button"
                  onClick={() => markAlertViewed(occurrenceKey)}
                  aria-label="Dismiss notification"
                  title="Dismiss"
                  className="icon-btn"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              {hasActiveSchedule(reminder.schedule) && (
                <div className="hint">{formatScheduleSummary(reminder.schedule)}</div>
              )}

              {pendingSubs.length > 0 && (
                <ul className="alert-toast-steps hint">
                  {pendingSubs.slice(0, 3).map((sub) => (
                    <li key={sub.id}>{sub.title}</li>
                  ))}
                  {pendingSubs.length > 3 && <li>+{pendingSubs.length - 3} more</li>}
                </ul>
              )}

              <div className="alert-toast-foot">
                <button type="button" onClick={() => markAlertViewed(occurrenceKey)} className="btn">
                  Got it
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenReminders();
                    markAlertViewed(occurrenceKey);
                  }}
                  className="btn btn-ghost"
                >
                  View
                </button>
                <div className="alert-toast-snooze" role="group" aria-label="Remind me again in">
                  {(['15m', '1h', 'tomorrow'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void snoozeAlert(occurrenceKey, reminder, mode)}
                      className="chip alert-snooze-chip"
                      title={`Remind me again ${mode === 'tomorrow' ? 'tomorrow' : `in ${mode}`}`}
                    >
                      {mode === 'tomorrow' ? 'Tomorrow' : mode}
                    </button>
                  ))}
                </div>
              </div>
            </m.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
