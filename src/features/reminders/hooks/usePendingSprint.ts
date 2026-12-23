import { useEffect, useLayoutEffect, useState } from 'react';
import { consumePendingSprint } from '../../../core/bridge/playgroundBridge';
import type { ReminderItem } from '../../../domain/reminders/types';

/** How long the page waits for the tasks of a sprint that was asked for to show up. */
export const PENDING_SPRINT_WAIT_MS = 5000;

/**
 * Starts the quick sprint that another page asked for (Home's "Do this now" card), once the
 * tasks it names are on this page.
 *
 * - It starts with the tasks that are still open. One that was finished in the meantime is
 *   left out, so the count on screen is right.
 * - The list of tasks can arrive a moment after the page. Until one of the tasks is there,
 *   nothing starts: a sprint with no task would show "Sprint finished" at once.
 * - If none of them shows up in a few seconds, the request is dropped. It must not start a
 *   sprint out of nowhere much later.
 * - It runs before the page is first drawn, so the sprint's window is there from the first
 *   frame and a second tap of a double tap cannot land on the page under it.
 */
export function usePendingSprint(
  openReminders: readonly ReminderItem[],
  start: (ids: string[]) => void
): void {
  const [asked, setAsked] = useState<string[] | null>(null);

  useLayoutEffect(() => {
    // Read once. A second run (React does one in development) finds nothing and keeps the first.
    const ids = consumePendingSprint();
    if (ids) setAsked(ids);
  }, []);

  useLayoutEffect(() => {
    if (!asked) return;
    const open = new Set(openReminders.map((reminder) => reminder.id));
    const ids = asked.filter((id) => open.has(id));
    if (ids.length === 0) return;
    setAsked(null);
    start(ids);
  }, [asked, openReminders, start]);

  useEffect(() => {
    if (!asked) return;
    const timerId = window.setTimeout(() => setAsked(null), PENDING_SPRINT_WAIT_MS);
    return () => window.clearTimeout(timerId);
  }, [asked]);
}
