import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { localBridgeFetch } from '../../../core/bridge/localBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { applyPostponeToReminder } from '../../../domain/reminders/overdue';
import { localStore } from '../../../core/storage/localStore';
import type { ReminderItem } from '../../../domain/reminders/types';
import { buildNotificationPayload, getDueOccurrence } from '../utils/notifications';
import { toIsoDate } from '../../../domain/reminders/schedule';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const ALERTS_ENABLED_KEY = STORAGE_KEYS.ALERTS_ENABLED;
const NOTIFIED_KEYS_KEY = STORAGE_KEYS.NOTIFIED_KEYS;
const SNOOZED_ALERTS_KEY = STORAGE_KEYS.SNOOZED_ALERTS;

interface SnoozedEntry {
  reminderId: string;
  wakeAt: number;
}

export type BrowserNotifPermission = NotificationPermission | 'unsupported';

export interface ActiveAlertItem {
  occurrenceKey: string;
  reminder: ReminderItem;
  firedAt: number;
}

interface ReminderAlertsContextValue {
  permission: BrowserNotifPermission;
  alertsEnabled: boolean;
  macBridgeConnected: boolean;
  activeAlerts: ActiveAlertItem[];
  enableAlerts: () => Promise<void>;
  toggleAlertsMuted: () => void;
  markAlertViewed: (occurrenceKey: string) => void;
  snoozeAlert: (occurrenceKey: string, reminder: ReminderItem, mode: '15m' | '1h' | 'tomorrow') => Promise<void>;
  triggerTestAlert: (sampleReminder?: ReminderItem) => void;
}

const ReminderAlertsContext = createContext<ReminderAlertsContextValue | null>(null);

function getPermissionState(): BrowserNotifPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export function ReminderAlertsProvider({
  onOpenReminders,
  children
}: {
  onOpenReminders: () => void;
  children: ReactNode;
}) {
  const [permission, setPermission] = useState<BrowserNotifPermission>(getPermissionState);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(true);
  const [macBridgeConnected, setMacBridgeConnected] = useState<boolean>(false);
  const [activeAlerts, setActiveAlerts] = useState<ActiveAlertItem[]>([]);

  const notifiedSetRef = useRef<Set<string>>(new Set());
  const nativeNotificationsRef = useRef<Map<string, Notification>>(new Map());
  const onOpenRemindersRef = useRef(onOpenReminders);
  onOpenRemindersRef.current = onOpenReminders;

  useEffect(() => {
    let mounted = true;
    const loadScopedPrefs = () => {
      localStore.get<boolean>(ALERTS_ENABLED_KEY, true).then((val) => {
        if (mounted) setAlertsEnabled(Boolean(val));
      });
      localStore.get<string[]>(NOTIFIED_KEYS_KEY, []).then((keys) => {
        if (mounted && Array.isArray(keys)) {
          notifiedSetRef.current = new Set(keys.slice(-200));
        }
      });
    };
    loadScopedPrefs();
    window.addEventListener('playground:storage-scope-changed', loadScopedPrefs);

    localBridgeFetch('/api/health')
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data && data.ok) {
          setMacBridgeConnected(true);
        }
      })
      .catch(() => {});
    localBridgeFetch('/api/reminders')
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data && Array.isArray(data.notifiedKeys)) {
          const merged = new Set([
            ...notifiedSetRef.current,
            ...(data.notifiedKeys as string[])
          ]);
          notifiedSetRef.current = new Set(Array.from(merged).slice(-250));
          void localStore.set(NOTIFIED_KEYS_KEY, Array.from(notifiedSetRef.current));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
      window.removeEventListener('playground:storage-scope-changed', loadScopedPrefs);
    };
  }, []);

  const markAlertViewed = useCallback((occurrenceKey: string) => {
    const native = nativeNotificationsRef.current.get(occurrenceKey);
    if (native) {
      try {
        native.close();
      } catch {
        // Ignore.
      }
      nativeNotificationsRef.current.delete(occurrenceKey);
    }
    setActiveAlerts((prev) => prev.filter((a) => a.occurrenceKey !== occurrenceKey));
    void localBridgeFetch('/api/alerts/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ occurrenceKey })
    });
  }, []);

  const dispatchAlert = useCallback(
    (occurrenceKey: string, reminder: ReminderItem, { skipDedupe = false } = {}) => {
      if (!skipDedupe && notifiedSetRef.current.has(occurrenceKey)) {
        return;
      }
      if (!skipDedupe) {
        notifiedSetRef.current.add(occurrenceKey);
        const pruned = Array.from(notifiedSetRef.current).slice(-200);
        notifiedSetRef.current = new Set(pruned);
        void localStore.set(NOTIFIED_KEYS_KEY, pruned);
      }

      setActiveAlerts((prev) => {
        if (prev.some((a) => a.occurrenceKey === occurrenceKey)) return prev;
        return [{ occurrenceKey, reminder, firedAt: Date.now() }, ...prev].slice(0, 4);
      });

      const currentPerm = getPermissionState();
      setPermission(currentPerm);
      if (currentPerm === 'granted') {
        const { title, body } = buildNotificationPayload(reminder);
        try {
          const notif = new window.Notification(title, {
            body,
            icon: '/icon.svg',
            tag: occurrenceKey,
            requireInteraction: false
          });
          nativeNotificationsRef.current.set(occurrenceKey, notif);
          notif.onclick = () => {
            window.focus();
            onOpenRemindersRef.current();
            markAlertViewed(occurrenceKey);
          };
          notif.onclose = () => {
            markAlertViewed(occurrenceKey);
          };
        } catch {
          // Some restricted browser contexts disallow direct Notification constructor;
          // fall back silently to ServiceWorkerRegistration.showNotification if available.
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready
              .then((reg) =>
                reg.showNotification(title, {
                  body,
                  icon: '/icon.svg',
                  tag: occurrenceKey
                })
              )
              .catch(() => {});
          }
        }
      }
    },
    [markAlertViewed]
  );

  const checkDueReminders = useCallback(async () => {
    const currentPerm = getPermissionState();
    setPermission(currentPerm);
    if (!alertsEnabled) return;

    const list = await localStore.get<ReminderItem[]>(REMINDER_STORAGE_KEY, []);
    if (!Array.isArray(list) || list.length === 0) return;

    // Auto-clear any banner alert whose reminder was completed or deleted.
    const activeIds = new Set(list.filter((r) => !r.completed).map((r) => r.id));
    setActiveAlerts((prev) =>
      prev.filter((a) => {
        if (a.occurrenceKey.startsWith('test:')) return true;
        const keep = activeIds.has(a.reminder.id);
        if (!keep) {
          nativeNotificationsRef.current.get(a.occurrenceKey)?.close();
          nativeNotificationsRef.current.delete(a.occurrenceKey);
        }
        return keep;
      })
    );

    // Only dispatch OS push notifications when browser alerts are permitted.
    if (currentPerm !== 'granted') return;

    const now = new Date();
    const nowMs = now.getTime();

    // Check any snoozed reminders whose snooze timer elapsed
    const snoozed = await localStore.get<SnoozedEntry[]>(SNOOZED_ALERTS_KEY, []);
    if (Array.isArray(snoozed) && snoozed.length > 0) {
      const remaining: SnoozedEntry[] = [];
      let changed = false;
      for (const entry of snoozed) {
        if (entry.wakeAt <= nowMs) {
          changed = true;
          const target = list.find((r) => r.id === entry.reminderId && !r.completed);
          if (target) {
            dispatchAlert(`snooze:${target.id}:${entry.wakeAt}`, target);
          }
        } else {
          remaining.push(entry);
        }
      }
      if (changed) {
        void localStore.set(SNOOZED_ALERTS_KEY, remaining);
      }
    }

    for (const rem of list) {
      const due = getDueOccurrence(rem, now);
      if (due && !notifiedSetRef.current.has(due.occurrenceKey)) {
        dispatchAlert(due.occurrenceKey, due.reminder);
      }
    }
  }, [alertsEnabled, dispatchAlert]);

  useEffect(() => {
    void checkDueReminders();
    const intervalId = window.setInterval(() => {
      // Skip idle IndexedDB wakeups when OS notifications are off and no banner is active.
      if (!alertsEnabled || (getPermissionState() !== 'granted' && activeAlerts.length === 0)) {
        return;
      }
      void checkDueReminders();
    }, 10_000);

    const onUpdated = () => {
      void checkDueReminders();
    };
    window.addEventListener('playground:reminders-updated', onUpdated);
    window.addEventListener('playground:storage-scope-changed', onUpdated);
    window.addEventListener('focus', onUpdated);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('playground:reminders-updated', onUpdated);
      window.removeEventListener('playground:storage-scope-changed', onUpdated);
      window.removeEventListener('focus', onUpdated);
    };
  }, [checkDueReminders, alertsEnabled, activeAlerts.length]);

  const enableAlerts = useCallback(async () => {
    const currentPerm = getPermissionState();
    setPermission(currentPerm);
    if (currentPerm === 'unsupported') return;

    let result = currentPerm;
    if (currentPerm === 'default') {
      try {
        result = await window.Notification.requestPermission();
        setPermission(result);
      } catch {
        return;
      }
    }

    if (result === 'granted') {
      setAlertsEnabled(true);
      void localStore.set(ALERTS_ENABLED_KEY, true);
      void localBridgeFetch('/api/alerts/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertsEnabled: true })
      });
      void checkDueReminders();
    }
  }, [checkDueReminders]);

  const toggleAlertsMuted = useCallback(() => {
    setAlertsEnabled((prev) => {
      const next = !prev;
      void localStore.set(ALERTS_ENABLED_KEY, next);
      void localBridgeFetch('/api/alerts/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertsEnabled: next })
      });
      return next;
    });
  }, []);

  const snoozeAlert = useCallback(
    async (occurrenceKey: string, reminder: ReminderItem, mode: '15m' | '1h' | 'tomorrow') => {
      markAlertViewed(occurrenceKey);

      if (mode === 'tomorrow') {
        const now = new Date();
        const tmr = new Date(now);
        tmr.setDate(tmr.getDate() + 1);
        const tomorrowIso = toIsoDate(tmr);
        const list = await localStore.get<ReminderItem[]>(REMINDER_STORAGE_KEY, []);
        const updated = list.map((r) => {
          if (r.id !== reminder.id) return r;
          const postponed = applyPostponeToReminder(r, tomorrowIso, now);
          return {
            ...postponed,
            schedule: {
              ...postponed.schedule!,
              time: r.schedule?.time ?? '09:00'
            }
          };
        });
        await localStore.set(REMINDER_STORAGE_KEY, updated);
        window.dispatchEvent(
          new CustomEvent('playground:reminders-updated', { detail: { external: true } })
        );
        void localBridgeFetch('/api/reminders', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reminders: updated })
        });
        return;
      }

      const deltaMs = mode === '15m' ? 15 * 60 * 1000 : 60 * 60 * 1000;
      const existing = await localStore.get<SnoozedEntry[]>(SNOOZED_ALERTS_KEY, []);
      const filtered = (Array.isArray(existing) ? existing : []).filter(
        (e) => e.reminderId !== reminder.id
      );
      filtered.push({ reminderId: reminder.id, wakeAt: Date.now() + deltaMs });
      await localStore.set(SNOOZED_ALERTS_KEY, filtered);
    },
    [markAlertViewed]
  );

  const triggerTestAlert = useCallback(
    (sampleReminder?: ReminderItem) => {
      const demo: ReminderItem = sampleReminder ?? {
        id: 'test_sample',
        title: 'Prepare project demo',
        tag: 'Today',
        completed: false,
        schedule: {
          date: null,
          time: '18:00',
          repeat: 'daily'
        },
        subReminders: [
          { id: 'ts_1', title: 'Review scheduled tasks', completed: false },
          { id: 'ts_2', title: 'Start 25m Focus Timer sprint', completed: false }
        ]
      };
      const key = `test:${Date.now()}`;
      dispatchAlert(key, demo, { skipDedupe: true });
      void localBridgeFetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reminder: demo })
      });
    },
    [dispatchAlert]
  );

  return (
    <ReminderAlertsContext.Provider
      value={{
        permission,
        alertsEnabled,
        macBridgeConnected,
        activeAlerts,
        enableAlerts,
        toggleAlertsMuted,
        markAlertViewed,
        snoozeAlert,
        triggerTestAlert
      }}
    >
      {children}
    </ReminderAlertsContext.Provider>
  );
}

export function useReminderAlerts(): ReminderAlertsContextValue {
  const ctx = useContext(ReminderAlertsContext);
  if (!ctx) {
    throw new Error('useReminderAlerts must be used inside ReminderAlertsProvider');
  }
  return ctx;
}
