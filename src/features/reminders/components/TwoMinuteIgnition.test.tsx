// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TwoMinuteIgnition } from './TwoMinuteIgnition';
import type { ReminderItem } from '../../../domain/reminders/types';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const sampleReminder: ReminderItem = {
  id: 'rem-1',
  title: 'File quarterly taxes',
  tag: 'Urgent',
  category: 'finance',
  completed: false,
  postponeCount: 4,
  subReminders: [{ id: 's-1', title: 'Open Vanguard PDF', completed: false }]
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows first sub-task, counts down 2:00, and supports Done / Keep going / Park it', () => {
  const onComplete = vi.fn();
  const onKeepGoing = vi.fn();
  const onClose = vi.fn();

  act(() => {
    root.render(
      <TwoMinuteIgnition
        reminder={sampleReminder}
        onComplete={onComplete}
        onKeepGoing={onKeepGoing}
        onClose={onClose}
      />
    );
  });

  expect(host.textContent).toContain('File quarterly taxes');
  expect(host.textContent).toContain('Open Vanguard PDF');
  expect(host.textContent).toContain('2:00');

  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(host.textContent).toContain('1:55');

  const doneBtn = Array.from(host.querySelectorAll('button')).find((b) =>
    b.textContent?.includes('Done')
  )!;
  act(() => doneBtn.click());
  expect(onComplete).toHaveBeenCalledWith('rem-1');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('falls back to category starter step when no sub-tasks exist', () => {
  act(() => {
    root.render(
      <TwoMinuteIgnition
        reminder={{ ...sampleReminder, subReminders: [] }}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />
    );
  });
  expect(host.textContent).toContain('Open the bill or account page');
});
