import { closePage, openPage } from '../../../core/diary/testPage';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { getScopedStorageKey } from '../../../core/storage/scope';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { AlertToastStack } from '../components/AlertToastStack';
import { ReminderAlertsProvider } from '../components/ReminderAlertsContext';
import { RemindersPage } from '../RemindersPage';

// The real page with made-up reminders, for the diary's tests of it.

/** Tuesday, a quarter past ten. */
const NOW = new Date(2027, 0, 5, 10, 15);
export const day = (date: string | null, time: string | null = null, repeat: 'none' | 'daily' = 'none') =>
  ({ date, time, repeat }) as ReminderSchedule;
export const task = (id: string, title: string, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id, title, tag: 'General', completed: false, subReminders: [], createdAt: NOW.getTime() - 48 * 3_600_000, schedule: null, ...more
});
export const TASKS = [
  task('rent1', 'Pay the rent', { category: 'finance', schedule: day('2027-01-03') }),
  task('bank2', 'Call the bank', { category: 'finance', schedule: day('2027-01-04', '09:00'), postponeCount: 3 }),
  task('gym3', 'Go to the gym', { category: 'health', schedule: day('2027-01-08') }),
  task('trip4', 'Plan the trip', { subReminders: [{ id: 'step1', title: 'Look at trains', completed: false }] }),
  task('old5', 'Buy stamps', { completed: true, completedAt: NOW.getTime() - 1000 })
];

export const open = (tasks: ReminderItem[] = TASKS, whenOpened: (screen: string) => void = () => {}) =>
  openPage(NOW, 'reminder', (
    <ReminderAlertsProvider onOpenReminders={() => whenOpened('reminder')}>
      <RemindersPage onLaunchPomodoro={() => whenOpened('pomodoro')} onOpenNote={() => whenOpened('notes')} />
      <AlertToastStack onOpenReminders={() => whenOpened('reminder')} />
    </ReminderAlertsProvider>
  ), () => localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.REMINDERS), JSON.stringify(tasks)));
export const close = () => closePage(/\b(rent|bank|gym|pool|trip|stamps|trains?|hotel|milk|dentist|pill)\b/i);
