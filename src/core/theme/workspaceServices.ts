import type { ServiceKey } from './ThemeContext';

/**
 * Single source of truth for workspace service order and user-facing names.
 * Keep internal route/storage keys (`pomodoro`, `reminder`, `notes`) stable
 * so existing bookmarks, CSS themes, and synced user data never break.
 */
export const WORKSPACE_SERVICE_ORDER: readonly ServiceKey[] = [
  'reminder',
  'notes',
  'pomodoro'
] as const;

export const WORKSPACE_SERVICE_LABELS: Record<ServiceKey, string> = {
  reminder: 'Reminders',
  notes: 'Notes',
  pomodoro: 'Focus Timer'
};

export const WORKSPACE_SERVICE_MOBILE_LABELS: Record<ServiceKey, string> = {
  reminder: 'Reminders',
  notes: 'Notes',
  pomodoro: 'Focus'
};
