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
import { getActiveUserScopeId } from '../../../core/storage/scope';
import type { ReminderItem } from '../../../domain/reminders/types';
import {
  mergeNotifiedKeys,
  planDueAlerts,
  type BrowserNotifPermission,
  type SnoozedEntry
} from '../utils/alertPlan';
import { buildNotificationPayload } from '../utils/notifications';
import { toIsoDate } from '../../../domain/reminders/schedule';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const ALERTS_ENABLED_KEY = STORAGE_KEYS.ALERTS_ENABLED;
const NOTIFIED_KEYS_KEY = STORAGE_KEYS.NOTIFIED_KEYS;
const SNOOZED_ALERTS_KEY = STORAGE_KEYS.SNOOZED_ALERTS;

const CHECK_EVERY_MS = 10_000;
/** The Mac helper is optional. A slow or stuck one must not hold alerts back for long. */
const BRIDGE_WAIT_MS = 1500;
/** More than fit on screen, so the stack can count the rest instead of dropping them. */
const MAX_ACTIVE_ALERTS = 30;

export type { BrowserNotifPermission };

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
  /** Asks the browser to also show alerts outside the page. */
  enableAlerts: () => Promise<void>;
  toggleAlertsMuted: () => void;
  markAlertViewed: (occurrenceKey: string) => void;
  dismissAllAlerts: () => void;
  snoozeAlert: (occurrenceKey: string, reminder: ReminderItem, mode: '15m' | '1h' | 'tomorrow') => Promise<void>;
  triggerTestAlert: (sampleReminder?: ReminderItem) => void;
}

const ReminderAlertsContext = createContext<ReminderAlertsContextValue | null>(null);

function getPermissionState(): BrowserNotifPermission {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return window.Notification.permission;
  } catch {
    return 'unsupported';
  }
}

/** Saving in the background must never break the page. The next alert saves again. */
function saveQuietly<T>(key: string, value: T): void {
  void localStore.set(key, value).catch(() => {});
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

  // Timers and storage reads finish later, so they read the newest values from these boxes.
  const alertsEnabledRef = useRef(true);
  const activeAlertsRef = useRef<ActiveAlertItem[]>(activeAlerts);
  activeAlertsRef.current = activeAlerts;
  const notifiedSetRef = useRef<Set<string>>(new Set());
  const nativeNotificationsRef = useRef<Map<string, Notification>>(new Map());
  const onOpenRemindersRef = useRef(onOpenReminders);
  onOpenRemindersRef.current = onOpenReminders;

  /** Who this page was started for. The next person gets one of their own, see `VaultBoundary`. */
  const [startedFor] = useState(getActiveUserScopeId);
  /** Whose alerts these are. It changes when someone signs in or out. */
  const ownerRef = useRef<string | null>(getActiveUserScopeId());
  /** Goes up on every account change, so a slow read for the previous account is thrown away. */
  const accountTurnRef = useRef(0);
  /** False until this account's mute setting has been read. */
  const settingsReadyRef = useRef(false);
  /** Goes up when the person changes the mute setting, so an older read cannot undo it. */
  const settingsEditRef = useRef(0);
  /** Settles once the optional Mac helper has said which alerts it already showed, or took too long. */
  const bridgeKeysRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let mounted = true;
    let giveUpTimer = 0;
    localBridgeFetch('/api/health')
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data && data.ok) {
          setMacBridgeConnected(true);
        }
      })
      .catch(() => {});
    const helperKeys = localBridgeFetch('/api/reminders')
      .then((res) => (res && res.ok ? res.json() : null))
      .then((data) => {
        if (!mounted || !data || !Array.isArray(data.notifiedKeys)) return;
        // The Mac helper already showed these while the app was closed.
        for (const key of data.notifiedKeys) {
          if (typeof key === 'string') notifiedSetRef.current.add(key);
        }
      })
      .catch(() => {});
    bridgeKeysRef.current = Promise.race([
      helperKeys,
      new Promise<void>((resolve) => {
        giveUpTimer = window.setTimeout(resolve, BRIDGE_WAIT_MS);
      })
    ]);
    return () => {
      mounted = false;
      window.clearTimeout(giveUpTimer);
    };
  }, []);

  const applyAlertsEnabled = useCallback((next: boolean) => {
    alertsEnabledRef.current = next;
    setAlertsEnabled(next);
  }, []);

  const closeNative = useCallback((occurrenceKey: string) => {
    const native = nativeNotificationsRef.current.get(occurrenceKey);
    if (!native) return;
    nativeNotificationsRef.current.delete(occurrenceKey);
    try {
      native.close();
    } catch {
      // Ignore.
    }
  }, []);

  const markAlertViewed = useCallback((occurrenceKey: string) => {
    closeNative(occurrenceKey);
    setActiveAlerts((prev) => prev.filter((a) => a.occurrenceKey !== occurrenceKey));
    void localBridgeFetch('/api/alerts/ack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ occurrenceKey })
    });
  }, [closeNative]);

  const dismissAllAlerts = useCallback(() => {
    for (const { occurrenceKey } of activeAlertsRef.current) markAlertViewed(occurrenceKey);
  }, [markAlertViewed]);

  /**
   * Puts an alert on screen. The card inside the app needs no permission. The desktop
   * alert is an extra that only goes out when the browser allows it.
   */
  const showAlert = useCallback(
    (occurrenceKey: string, reminder: ReminderItem) => {
      setActiveAlerts((prev) => {
        if (prev.some((a) => a.occurrenceKey === occurrenceKey)) return prev;
        return [{ occurrenceKey, reminder, firedAt: Date.now() }, ...prev].slice(0, MAX_ACTIVE_ALERTS);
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
    setPermission(getPermissionState());
    if (!settingsReadyRef.current) return;
    // Muted with nothing on screen: there is nothing to show and nothing to tidy up.
    if (!alertsEnabledRef.current && activeAlertsRef.current.length === 0) return;

    const turn = accountTurnRef.current;
    const edit = settingsEditRef.current;
    let saved: [ReminderItem[], SnoozedEntry[], string[], boolean];
    try {
      saved = await Promise.all([
        localStore.get<ReminderItem[]>(REMINDER_STORAGE_KEY, []),
        localStore.get<SnoozedEntry[]>(SNOOZED_ALERTS_KEY, []),
        localStore.get<string[]>(NOTIFIED_KEYS_KEY, []),
        localStore.get<boolean>(ALERTS_ENABLED_KEY, true)
      ]);
    } catch {
      return; // Could not read. The next check tries again.
    }
    // Someone signed in or out while this was loading, so it belongs to the previous account.
    if (turn !== accountTurnRef.current) return;

    const [reminders, snoozed, savedKeys, savedEnabled] = saved;
    // An account's reminders and its mute setting arrive together, a moment after the app
    // opens. Reading them in one go means the setting is never older than the reminders.
    // A click on the mute button during the read is newer than both, so it wins.
    if (edit === settingsEditRef.current) applyAlertsEnabled(Boolean(savedEnabled));
    const list = Array.isArray(reminders) ? reminders : [];

    // Take down cards whose reminder was completed or deleted.
    const stillOpen = new Set(list.filter((r) => r && !r.completed).map((r) => r.id));
    const stale = activeAlertsRef.current.filter(
      (a) => !a.occurrenceKey.startsWith('test:') && !stillOpen.has(a.reminder.id)
    );
    if (stale.length > 0) {
      const gone = new Set(stale.map((a) => a.occurrenceKey));
      gone.forEach(closeNative);
      setActiveAlerts((prev) => prev.filter((a) => !gone.has(a.occurrenceKey)));
    }

    if (!alertsEnabledRef.current) return;

    // Another tab or device may already have shown some of these.
    if (Array.isArray(savedKeys)) {
      for (const key of savedKeys) notifiedSetRef.current.add(key);
    }

    const plan = planDueAlerts(list, snoozed, notifiedSetRef.current, new Date());
    if (plan.snoozesChanged) saveQuietly(SNOOZED_ALERTS_KEY, plan.snoozes);
    if (plan.alerts.length === 0) return;

    // Remember them before showing, so a check running at the same moment skips them.
    const remembered = mergeNotifiedKeys(
      notifiedSetRef.current,
      plan.alerts.map((a) => a.occurrenceKey)
    );
    notifiedSetRef.current = new Set(remembered);
    saveQuietly(NOTIFIED_KEYS_KEY, remembered);
    for (const alert of plan.alerts) showAlert(alert.occurrenceKey, alert.reminder);
  }, [applyAlertsEnabled, closeNative, showAlert]);

  useEffect(() => {
    let mounted = true;

    const loadAccountSettings = () => {
      const owner = getActiveUserScopeId();
      if (owner !== ownerRef.current) {
        // A different account, or signed out: nothing from the previous one may stay.
        ownerRef.current = owner;
        accountTurnRef.current += 1;
        settingsReadyRef.current = false;
        notifiedSetRef.current = new Set();
        Array.from(nativeNotificationsRef.current.keys()).forEach(closeNative);
        setActiveAlerts([]);
      }
      // The storage changes a little earlier than the page. What this page showed now would go away with it,
      // marked as shown. The page of the next person looks by itself.
      if (owner !== startedFor) return;
      const turn = accountTurnRef.current;
      const edit = settingsEditRef.current;
      Promise.all([
        localStore.get<boolean>(ALERTS_ENABLED_KEY, true).catch(() => true),
        bridgeKeysRef.current
      ]).then(([savedEnabled]) => {
        if (!mounted || turn !== accountTurnRef.current) return;
        // Skip a value that was read before the person's latest click on the mute button.
        if (edit === settingsEditRef.current) applyAlertsEnabled(Boolean(savedEnabled));
        settingsReadyRef.current = true;
        void checkDueReminders();
      });
    };
    loadAccountSettings();
    // Fires when the account changes and when its data arrives from the cloud or another tab.
    window.addEventListener('playground:storage-scope-changed', loadAccountSettings);

    return () => {
      mounted = false;
      window.removeEventListener('playground:storage-scope-changed', loadAccountSettings);
    };
  }, [applyAlertsEnabled, checkDueReminders, closeNative, startedFor]);

  useEffect(() => {
    const onTick = () => {
      // A hidden tab cannot show a card, so it keeps checking only if a desktop alert could go out.
      if (document.hidden && getPermissionState() !== 'granted') return;
      void checkDueReminders();
    };
    const onWake = () => {
      void checkDueReminders();
    };
    const onVisible = () => {
      if (!document.hidden) void checkDueReminders();
    };
    const intervalId = window.setInterval(onTick, CHECK_EVERY_MS);
    window.addEventListener('playground:reminders-updated', onWake);
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('playground:reminders-updated', onWake);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkDueReminders]);

  const saveAlertsEnabled = useCallback(
    (next: boolean) => {
      settingsEditRef.current += 1;
      applyAlertsEnabled(next);
      saveQuietly(ALERTS_ENABLED_KEY, next);
      void localBridgeFetch('/api/alerts/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertsEnabled: next })
      });
      // Turning alerts back on shows anything that came due while they were off.
      if (next) void checkDueReminders();
    },
    [applyAlertsEnabled, checkDueReminders]
  );

  const enableAlerts = useCallback(async () => {
    let current = getPermissionState();
    setPermission(current);
    if (current === 'unsupported') return;

    if (current === 'default') {
      try {
        await window.Notification.requestPermission();
      } catch {
        return;
      }
      current = getPermissionState();
      setPermission(current);
    }

    if (current === 'granted') saveAlertsEnabled(true);
  }, [saveAlertsEnabled]);

  const toggleAlertsMuted = useCallback(() => {
    saveAlertsEnabled(!alertsEnabledRef.current);
  }, [saveAlertsEnabled]);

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
        await localStore.change(REMINDER_STORAGE_KEY, { items: list }, { items: updated });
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
      // Counted from the click, not from when the read below finishes.
      const wakeAt = Date.now() + deltaMs;
      const existing = await localStore.get<SnoozedEntry[]>(SNOOZED_ALERTS_KEY, []);
      const filtered = (Array.isArray(existing) ? existing : []).filter(
        (e) => e.reminderId !== reminder.id
      );
      filtered.push({ reminderId: reminder.id, wakeAt });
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
      showAlert(`test:${Date.now()}`, demo);
      void localBridgeFetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reminder: demo })
      });
    },
    [showAlert]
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
        dismissAllAlerts,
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
