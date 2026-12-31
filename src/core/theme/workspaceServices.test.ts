import { describe, expect, it } from 'vitest';
import {
  WORKSPACE_SERVICE_LABELS,
  WORKSPACE_SERVICE_MOBILE_LABELS,
  WORKSPACE_SERVICE_ORDER
} from './workspaceServices';

describe('workspaceServices', () => {
  it('orders the Calendar first, then Reminders, Notes and Focus Timer, and Finance last', () => {
    expect(WORKSPACE_SERVICE_ORDER).toEqual(['calendar', 'reminder', 'notes', 'pomodoro', 'finance']);
  });

  it('uses Focus Timer everywhere in user-facing labels (never Pomodoro)', () => {
    expect(WORKSPACE_SERVICE_LABELS.pomodoro).toBe('Focus Timer');
    expect(WORKSPACE_SERVICE_MOBILE_LABELS.reminder).toBe(WORKSPACE_SERVICE_LABELS.reminder);
    expect(WORKSPACE_SERVICE_MOBILE_LABELS.pomodoro).toBe('Focus');
    for (const label of [
      ...Object.values(WORKSPACE_SERVICE_LABELS),
      ...Object.values(WORKSPACE_SERVICE_MOBILE_LABELS)
    ]) {
      expect(label.toLowerCase()).not.toContain('pomodoro');
    }
  });
});
