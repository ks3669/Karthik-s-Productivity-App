import { useEffect, useRef } from 'react';
import { record, safely, withoutLines } from '../../../core/diary/record';
import { factsNow } from '../../../core/diary/tasks';
import { withRecorders } from '../../../core/diary/useRecorded';
import { secondsSince } from '../../../core/diary/where';
import type { DiaryAction, DiaryDetails } from '../../../domain/diary/actions';
import { resolveOverdueTargetDate } from '../../../domain/reminders/overdue';
import type { ReminderItem } from '../../../domain/reminders/types';

interface Alert { occurrenceKey: string; reminder: ReminderItem; firedAt: number }
interface Alerts {
  activeAlerts: Alert[];
  alertsEnabled: boolean;
  enableAlerts: () => Promise<void>;
  toggleAlertsMuted: () => void;
  markAlertViewed: (occurrenceKey: string) => void;
  dismissAllAlerts: () => void;
  snoozeAlert: (occurrenceKey: string, reminder: ReminderItem, mode: '15m' | '1h' | 'tomorrow') => Promise<void>;
}

/** The alert that "Test Alert" shows is about nothing. */
const isTest = (occurrenceKey: string) => occurrenceKey.startsWith('test:');

const answer = safely((action: DiaryAction, alert: Alert | undefined, more?: (was: DiaryDetails) => DiaryDetails) => {
  if (!alert || isTest(alert.occurrenceKey)) return;
  const facts = factsNow(alert.reminder.id, alert.reminder);
  record(action, alert.reminder.id, { ...facts, waited: secondsSince(alert.firedAt), ...more?.(facts) });
});

/**
 * An alert popped up. Gives back what writes the line when they press the one that the computer or phone
 * shows outside the app.
 */
export function recordAlertSeen(occurrenceKey: string, reminder: ReminderItem): () => void {
  const alert = { occurrenceKey, reminder, firedAt: Date.now() };
  safely(() => {
    if (isTest(occurrenceKey)) return;
    record('seen.alert', reminder.id, {
      ...factsNow(reminder.id, reminder), again: occurrenceKey.startsWith('snooze:') || undefined
    });
  })();
  return () => answer('alert.open', alert, () => ({ from: 'notification' }));
}

/** "View" goes to the task and closes its alert as well. For them that is one press. */
export const viewing = <A extends Alert>(view: (alert: A) => void) => (alert: A): void => {
  answer('alert.open', alert);
  withoutLines(() => view(alert));
};

/**
 * Writes down that they opened an alert to see more of it, or folded all of them away. `foldedAt` is when
 * they did that, and 0 once they opened them again.
 */
export function useAlertsDiary(alerts: Alert[], openKey: string | null, foldedAt: number): void {
  const last = useRef({ openKey, foldedAt });
  useEffect(safely(() => {
    const was = last.current;
    last.current = { openKey, foldedAt };
    if (openKey && openKey !== was.openKey) answer('alert.look', alerts.find((one) => one.occurrenceKey === openKey));
    if (foldedAt !== was.foldedAt) record('alert.fold', null, { to: foldedAt ? 'on' : 'off', count: alerts.length });
  }), [openKey, foldedAt]);
}

/**
 * Writes a line for each answer to an alert. Only the buttons get these functions. An alert also goes
 * away by itself, when the computer clears it, and that is not an answer.
 */
export function recordedAlerts<T extends Alerts>(alerts: T): T {
  const find = (key: string) => alerts.activeAlerts.find(({ occurrenceKey }) => occurrenceKey === key);
  return {
    ...alerts,
    ...withRecorders<Alerts>(() => alerts, {
      markAlertViewed: (key) => answer('alert.close', find(key)),
      dismissAllAlerts: () => {
        const count = alerts.activeAlerts.filter(({ occurrenceKey }) => !isTest(occurrenceKey)).length;
        if (count) record('alert.close_all', null, { count });
      },
      snoozeAlert: (key, _reminder, to) => answer('alert.later', find(key), ({ due }) => (to !== 'tomorrow' ? { to } : {
        // The task itself moves, not only its alert.
        to, change: 'later', due_was: due, due: `${resolveOverdueTargetDate(to)}T${due?.split('T')[1] ?? '09:00'}`
      })),
      toggleAlertsMuted: () => record('alert.switch', null, { to: alerts.alertsEnabled ? 'off' : 'on' }),
      enableAlerts: () => record('alert.switch', null, { to: 'on', from: 'notification' })
    })
  };
}
