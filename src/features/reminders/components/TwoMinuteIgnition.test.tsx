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

it('has a light that rests with the clock and is gone with it, and then only asks how it went', () => {
  const words = () => Array.from(host.querySelectorAll('button')).map((b) => b.textContent?.trim());
  const light = () => host.querySelector<HTMLElement>('.two-minute-light');
  const press = (label: string) =>
    act(() => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!.click());
  const wait = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  act(() => {
    root.render(<TwoMinuteIgnition reminder={sampleReminder} onComplete={vi.fn()} onKeepGoing={vi.fn()} onClose={vi.fn()} />);
  });
  expect(host.textContent).toContain('Just 2 minutes. Everything else can wait.');
  expect(light()!.style.animationPlayState).toBe('running');

  wait(30_000);
  press('Pause');
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Paused');
  expect(light()!.style.animationPlayState).toBe('paused');
  wait(60_000);
  expect(host.textContent).toContain('1:30');

  press('Resume');
  expect(light()!.style.animationPlayState).toBe('running');
  wait(90_000);
  expect(host.textContent).toContain('0:00');
  expect(host.textContent).toContain('You started. Keep going or call it a win?');
  expect(light()).toBeNull();
  expect(words()).toEqual(['Done', 'Keep going (25m)', 'Park it']);
});

it('offers no Skip button on its own', () => {
  act(() => {
    root.render(<TwoMinuteIgnition reminder={sampleReminder} onComplete={vi.fn()} onClose={vi.fn()} />);
  });
  const labels = Array.from(host.querySelectorAll('button')).map((b) => b.textContent?.trim());
  expect(labels).toEqual(['Done', 'Pause', 'Park it']);
  expect(host.textContent).toContain('2-Minute Ignition');
  expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
    '2-Minute Ignition for File quarterly taxes'
  );
});

it('as one step of a quick sprint, says where it is, leaves Done to the sprint, and can Skip', () => {
  const onComplete = vi.fn();
  const onSkip = vi.fn();
  const onClose = vi.fn();

  act(() => {
    root.render(
      <TwoMinuteIgnition
        reminder={sampleReminder}
        sprint={{ position: 2, total: 3, onSkip }}
        onComplete={onComplete}
        onClose={onClose}
      />
    );
  });

  expect(host.textContent).toContain('Quick sprint · 2 of 3');
  expect(host.textContent).not.toContain('2-Minute Ignition');
  expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
    'Quick sprint, task 2 of 3: File quarterly taxes'
  );
  const button = (label: string) =>
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!;
  expect(Array.from(host.querySelectorAll('button')).map((b) => b.textContent?.trim())).toEqual([
    'Done',
    'Pause',
    'Skip',
    'Stop sprint'
  ]);

  // Done ticks the task and stays open: the sprint shows the next task.
  act(() => button('Done').click());
  expect(onComplete).toHaveBeenCalledWith('rem-1');
  expect(onClose).not.toHaveBeenCalled();

  act(() => button('Skip').click());
  expect(onSkip).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();

  act(() => button('Stop sprint').click());
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('takes the keyboard as one step of a sprint, and leaves it alone on its own', () => {
  // Focus only moves inside a real document.
  document.body.appendChild(host);
  try {
    act(() => {
      root.render(<TwoMinuteIgnition reminder={sampleReminder} onComplete={vi.fn()} onClose={vi.fn()} />);
    });
    const alone = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(alone.hasAttribute('tabindex')).toBe(false);
    expect(alone.classList.contains('sprint-step')).toBe(false);
    expect(document.activeElement).toBe(document.body);

    act(() => {
      root.render(
        <TwoMinuteIgnition
          reminder={sampleReminder}
          sprint={{ position: 1, total: 2, onSkip: vi.fn() }}
          onComplete={vi.fn()}
          onClose={vi.fn()}
        />
      );
    });
    const step = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(step.getAttribute('tabindex')).toBe('-1');
    expect(step.classList.contains('sprint-step')).toBe(true);
    expect(document.activeElement).toBe(step);
  } finally {
    host.remove();
  }
});

it('does not restart the deadline on a rerender between ticks', () => {
  const render = () => act(() => root.render(
    <TwoMinuteIgnition reminder={sampleReminder} onComplete={vi.fn()} onClose={vi.fn()} />
  ));
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  render();
  wait(1750);
  render();
  wait(250);
  expect(host.querySelector('[role="timer"]')?.textContent).toBe('1:58');
  wait(118_000);
  expect(host.querySelector('[role="timer"]')?.textContent).toBe('0:00');
});
