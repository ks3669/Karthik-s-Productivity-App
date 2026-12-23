import type { ReminderItem } from '../../../domain/reminders/types';
import { getDueOccurrence } from './notifications';

/** How many "already alerted" keys are remembered. Older ones belong to past days. */
export const MAX_NOTIFIED_KEYS = 200;

/** An alert the person asked to see again later. */
export interface SnoozedEntry {
  reminderId: string;
  /** Clock time in milliseconds when the alert should come back. */
  wakeAt: number;
}

export interface PlannedAlert {
  /** Unique per reminder, day and time, so one alert is never shown twice. */
  occurrenceKey: string;
  reminder: ReminderItem;
}

export interface AlertPlan {
  /** Alerts to show now. */
  alerts: PlannedAlert[];
  /** Snoozes that are still waiting for their time. */
  snoozes: SnoozedEntry[];
  /** True when the saved snooze list is out of date and must be saved again. */
  snoozesChanged: boolean;
}

export type BrowserNotifPermission = NotificationPermission | 'unsupported';

/**
 * What the browser lets this site do outside the page:
 * - `on`: alerts also appear when the tab is hidden.
 * - `ask`: the browser has not been asked yet.
 * - `blocked`: the browser refuses, and only the person can undo that in its settings.
 * - `unavailable`: this browser has no such alerts.
 */
export type DesktopAlertsState = 'on' | 'ask' | 'blocked' | 'unavailable';

export function getDesktopAlertsState(
  permission: BrowserNotifPermission,
  macBridgeConnected: boolean
): DesktopAlertsState {
  if (macBridgeConnected || permission === 'granted') return 'on';
  if (permission === 'denied') return 'blocked';
  if (permission === 'default') return 'ask';
  return 'unavailable';
}

function isReminder(value: unknown): value is ReminderItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ReminderItem).id === 'string' &&
    typeof (value as ReminderItem).title === 'string'
  );
}

function isSnoozedEntry(value: unknown): value is SnoozedEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SnoozedEntry).reminderId === 'string' &&
    Number.isFinite((value as SnoozedEntry).wakeAt)
  );
}

/** Saved data can be damaged or come from an older version, so nothing here trusts its shape. */
function toAlertReminder(reminder: ReminderItem): ReminderItem {
  return Array.isArray(reminder.subReminders) ? reminder : { ...reminder, subReminders: [] };
}

/**
 * Decides which alerts are due right now. It only looks at what it is given and changes
 * nothing, so the same inputs always give the same answer.
 *
 * Whether the browser allows desktop alerts plays no part here: a due reminder is due.
 */
export function planDueAlerts(
  reminders: readonly ReminderItem[],
  snoozes: readonly SnoozedEntry[],
  alreadyAlerted: ReadonlySet<string>,
  now: Date
): AlertPlan {
  const list = Array.isArray(reminders) ? reminders.filter(isReminder) : [];
  const savedSnoozes: unknown[] = Array.isArray(snoozes) ? snoozes : [];
  const nowMs = now.getTime();
  const alerts: PlannedAlert[] = [];
  const planned = new Set<string>();
  const add = (occurrenceKey: string, reminder: ReminderItem) => {
    if (alreadyAlerted.has(occurrenceKey) || planned.has(occurrenceKey)) return;
    planned.add(occurrenceKey);
    alerts.push({ occurrenceKey, reminder: toAlertReminder(reminder) });
  };

  const waiting: SnoozedEntry[] = [];
  let snoozesChanged = false;
  for (const entry of savedSnoozes) {
    if (!isSnoozedEntry(entry)) {
      snoozesChanged = true;
      continue;
    }
    if (entry.wakeAt > nowMs) {
      waiting.push(entry);
      continue;
    }
    snoozesChanged = true;
    const target = list.find((r) => r.id === entry.reminderId && !r.completed);
    if (target) add(`snooze:${target.id}:${entry.wakeAt}`, target);
  }

  for (const reminder of list) {
    try {
      const due = getDueOccurrence(reminder, now);
      if (due) add(due.occurrenceKey, due.reminder);
    } catch {
      // One damaged reminder must not silence the alerts for all the others.
    }
  }

  return { alerts, snoozes: waiting, snoozesChanged };
}

/**
 * Adds newly alerted keys to the ones already known and keeps only the newest `limit`,
 * so the saved list cannot grow forever.
 */
export function mergeNotifiedKeys(
  known: Iterable<string>,
  added: Iterable<string>,
  limit: number = MAX_NOTIFIED_KEYS
): string[] {
  const merged = new Set<string>();
  for (const key of known) if (typeof key === 'string') merged.add(key);
  for (const key of added) {
    if (typeof key !== 'string') continue;
    merged.delete(key);
    merged.add(key);
  }
  return Array.from(merged).slice(-Math.max(1, limit));
}
