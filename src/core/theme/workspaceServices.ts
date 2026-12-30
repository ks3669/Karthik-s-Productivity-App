import { Bell, CalendarDays, NotebookPen, Timer, type LucideIcon } from 'lucide-react';
import type { ServiceKey } from './ThemeContext';

/**
 * Single source of truth for workspace service order and user-facing names.
 * Keep internal route/storage keys (`pomodoro`, `reminder`, `notes`) stable
 * so existing bookmarks, CSS themes, and synced user data never break.
 */
export const WORKSPACE_SERVICE_ORDER: readonly ServiceKey[] = [
  'calendar',
  'reminder',
  'notes',
  'pomodoro'
] as const;

export const WORKSPACE_SERVICE_LABELS: Record<ServiceKey, string> = {
  calendar: 'Calendar',
  reminder: 'Reminders',
  notes: 'Notes',
  pomodoro: 'Focus Timer'
};

/** The sign of each service, the same in the menu, on phones and in what is found. */
export const WORKSPACE_SERVICE_ICONS: Record<ServiceKey, LucideIcon> = {
  calendar: CalendarDays,
  reminder: Bell,
  notes: NotebookPen,
  pomodoro: Timer
};

/** The class that gives a part the colour of its service: `--area` for the sign, `--tile` behind it. */
export const WORKSPACE_SERVICE_AREAS: Record<ServiceKey, string> = {
  calendar: 'area-4',
  reminder: 'area-1',
  notes: 'area-2',
  pomodoro: 'area-3'
};

export const WORKSPACE_SERVICE_MOBILE_LABELS: Record<ServiceKey, string> = {
  calendar: 'Calendar',
  reminder: 'Reminders',
  notes: 'Notes',
  pomodoro: 'Focus'
};
