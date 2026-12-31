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
  expect(words()).toEqual(['Done', 'Keep going (25m)', 'Add time', 'Park it']);
});

it('gets longer while it runs and after it is over, and goes on from there', () => {
  const button = (name: string) =>
    Array.from(host.querySelectorAll('button')).find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name)!;
  const press = (name: string) => act(() => button(name).click());
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const clock = () => host.querySelector('[role="timer"]')!.textContent;
  const light = () => host.querySelector<HTMLElement>('.two-minute-light')!.style;
  act(() => {
    root.render(<TwoMinuteIgnition reminder={sampleReminder} onComplete={vi.fn()} onClose={vi.fn()} />);
  });
  wait(30_000);
  press('Add time');
  wait(400);
  press('Add 5 minutes');
  expect(clock()).toBe('6:30');
  expect([light().animationDuration, light().animationDelay]).toEqual(['420s', '-30s']);
  wait(60_000);
  expect(clock()).toBe('5:30');
  // What was said about it can be taken back.
  press('Undo');
  expect(clock()).toBe('0:30');

  wait(31_000);
  expect(host.textContent).toContain('You started. Keep going or call it a win?');
  press('Add time');
  wait(400);
  press('Add 10 minutes');
  expect(clock()).toBe('10:00');
  wait(5_000);
  expect(clock()).toBe('9:55');
});

it('offers no Skip button on its own', () => {
  act(() => {
    root.render(<TwoMinuteIgnition reminder={sampleReminder} onComplete={vi.fn()} onClose={vi.fn()} />);
  });
  const labels = Array.from(host.querySelectorAll('button')).map((b) => b.textContent?.trim());
  expect(labels).toEqual(['Done', 'Pause', 'Add time', 'Park it']);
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
    'Add time',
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

it('takes the keyboard on its own and as one step of a sprint, and gives it back at the end', () => {
  // Focus only moves inside a real document.
  document.body.appendChild(host);
  const page = document.body.appendChild(document.createElement('button'));
  const step = (position: number, onClose = vi.fn()) => (
    <TwoMinuteIgnition
      key={position} reminder={sampleReminder} onComplete={vi.fn()} onClose={onClose}
      sprint={position ? { position, total: 2, onSkip: vi.fn() } : undefined}
    />
  );
  const inFront = () => host.querySelector<HTMLElement>('[role="dialog"]');
  try {
    page.focus();
    for (const position of [0, 1, 2]) {
      act(() => root.render(step(position)));
      // The window itself, not "Done": Enter that is still held down would press it.
      expect(document.activeElement).toBe(inFront());
    }
    act(() => root.render(null));
    expect(document.activeElement).toBe(page);

    const onClose = vi.fn();
    act(() => root.render(step(0, onClose)));
    act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(onClose).toHaveBeenCalledOnce();
  } finally {
    page.remove();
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
