// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';

vi.mock('motion/react', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  m: {
    div: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...rest}>{children}</div>
    )
  }
}));

import { ReminderCard } from './ReminderCard';

function renderCard(
  reminder: ReminderItem,
  handlers: {
    onAddSub?: (parentId: string, title: string) => void;
    onDeletePrimary?: (id: string) => void;
    onClearCategory?: (id: string) => void;
    onFocusTask?: (title: string) => void;
  } = {}
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const draw = (reminder: ReminderItem, isScheduleOpen = false) => act(() => {
    root.render(
      <ReminderCard
        reminder={reminder}
        now={new Date()}
        isSubComposerOpen={false}
        isScheduleOpen={isScheduleOpen}
        onTogglePrimary={vi.fn()}
        onDeletePrimary={handlers.onDeletePrimary ?? vi.fn()}
        onToggleSubComposer={vi.fn()}
        onCloseSubComposer={vi.fn()}
        newStep={{ words: () => '', write: vi.fn() }}
        onToggleSchedule={vi.fn()}
        onCloseSchedule={vi.fn()}
        onUpdateSchedule={vi.fn()}
        onClearCategory={handlers.onClearCategory}
        onAdvanceRecurring={vi.fn()}
        onAddSub={handlers.onAddSub ?? vi.fn()}
        onToggleSub={vi.fn()}
        onDeleteSub={vi.fn()}
        onFocusTask={handlers.onFocusTask ?? vi.fn()}
      />
    );
  });
  draw(reminder);
  return { container, root, draw };
}

describe('Avoidance Radar in ReminderCard', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('stays hidden when postponed fewer than 3 times', () => {
    const { container, root } = renderCard({
      id: 'r1',
      title: 'Clean garage',
      tag: 'General',
      completed: false,
      postponeCount: 2,
      subReminders: []
    });
    expect(container.textContent).not.toContain('Tiny 2-min step');
    act(() => root.unmount());
  });

  it('shows prompt at 3+ postpones, adds a tiny step, and supports Let go', () => {
    const onAddSub = vi.fn();
    const onDeletePrimary = vi.fn();
    const { container, root } = renderCard(
      {
        id: 'r2',
        title: 'File taxes',
        tag: 'Urgent',
        completed: false,
        postponeCount: 3,
        subReminders: []
      },
      { onAddSub, onDeletePrimary }
    );

    expect(container.textContent).toContain('Start smaller?');

    const buttons = Array.from(container.querySelectorAll('button'));
    const tinyBtn = buttons.find((b) => b.textContent?.includes('Tiny 2-min step'))!;
    act(() => tinyBtn.click());

    const input = container.querySelector('input[aria-label="Tiny 2-minute first step"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const form = container.querySelector('.avoidance-step-form') as HTMLFormElement;
    act(() => {
      setter?.call(input, 'Open tax folder');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onAddSub).toHaveBeenCalledWith('r2', 'Open tax folder');
    expect(container.textContent).not.toContain('Start smaller?');

    // Verify Let go routes through safe Recycle Bin handler
    const r3 = renderCard(
      {
        id: 'r3',
        title: 'Old errand',
        tag: 'General',
        completed: false,
        postponeCount: 4,
        subReminders: []
      },
      { onDeletePrimary }
    );
    const letGoBtn = Array.from(r3.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Let go')
    )!;
    act(() => letGoBtn.click());
    expect(onDeletePrimary).toHaveBeenCalledWith('r3');

    act(() => {
      root.unmount();
      r3.root.unmount();
    });
  });

  const often = (more: Partial<ReminderItem> = {}): ReminderItem => ({
    id: 'r9', title: 'File taxes', tag: 'General', category: 'finance', completed: false, postponeCount: 3, subReminders: [], ...more
  });
  const offer = (container: HTMLElement) => container.querySelector<HTMLElement>('[aria-label="Avoidance Radar"]');
  const press = (container: HTMLElement, name: string) =>
    act(() => [...container.querySelectorAll('button')].find((b) => (b.ariaLabel ?? b.textContent) === name)!.click());

  it('says neither how often it was moved nor that a model has decided it', () => {
    const { container, root } = renderCard(often({ postponeCount: 7 }));
    expect(offer(container)!.querySelector('.notice-text')!.textContent).toBe('Start smaller?');
    expect(offer(container)!.textContent).not.toMatch(/7|moved|postpone|avoid/i);
    expect(offer(container)!.querySelector('.ai, .ai-stars')).toBeNull();
    act(() => root.unmount());
  });

  it('waits until the calendar of its row is closed, and keeps what was written', () => {
    const { container, root, draw } = renderCard(often());
    press(container, 'Tiny 2-min step');
    const field = () => container.querySelector<HTMLInputElement>('input[aria-label="Tiny 2-minute first step"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), 'Open the folder');
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    draw(often(), true);
    expect(offer(container)).toBeNull();
    draw(often());
    expect(field().value).toBe('Open the folder');
    act(() => root.unmount());
  });

  it('is gone after its cross, and comes back when the reminder is moved once more', () => {
    const { container, root, draw } = renderCard(often());
    press(container, 'Dismiss avoidance prompt');
    expect(offer(container)).toBeNull();
    draw(often({ postponeCount: 4 }));
    expect(offer(container)).not.toBeNull();
    act(() => root.unmount());
  });

  it('adds the step that is ready with one press, or starts with the own one in the timer', () => {
    const onAddSub = vi.fn();
    const onFocusTask = vi.fn();
    const { container, root, draw } = renderCard(often(), { onAddSub, onFocusTask });
    press(container, 'Tiny 2-min step');
    press(container, 'Use: Open the bill or account page');
    expect(onAddSub).toHaveBeenCalledExactlyOnceWith('r9', 'Open the bill or account page');
    expect(offer(container)).toBeNull();

    draw(often({ postponeCount: 4 }));
    press(container, 'Tiny 2-min step');
    press(container, 'Start focus');
    expect(onFocusTask).toHaveBeenLastCalledWith('File taxes');
    expect(onAddSub).toHaveBeenCalledTimes(1);

    draw(often({ postponeCount: 5 }));
    press(container, 'Tiny 2-min step');
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Tiny 2-minute first step"]')!;
    expect(field.value).toBe('');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, ' Find the letter ');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    press(container, 'Start focus');
    expect(onAddSub).toHaveBeenLastCalledWith('r9', 'Find the letter');
    expect(onFocusTask).toHaveBeenLastCalledWith('File taxes: Find the letter');
    act(() => root.unmount());
  });

  it('adds no empty step, and does not bring back old words the next time', () => {
    const onAddSub = vi.fn();
    const { container, root, draw } = renderCard(often(), { onAddSub });
    const field = () => container.querySelector<HTMLInputElement>('input[aria-label="Tiny 2-minute first step"]')!;
    const write = (words: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    press(container, 'Tiny 2-min step');
    press(container, 'Add step');
    write('   ');
    press(container, 'Add step');
    expect(onAddSub).not.toHaveBeenCalled();
    expect(offer(container)).not.toBeNull();

    write('Find the letter');
    press(container, 'Use: Open the bill or account page');
    expect(onAddSub).toHaveBeenCalledExactlyOnceWith('r9', 'Open the bill or account page');
    draw(often({ postponeCount: 4 }));
    press(container, 'Tiny 2-min step');
    expect(field().value).toBe('');
    act(() => root.unmount());
  });

  it('allows removing an auto-applied category in one click', () => {
    const onClearCategory = vi.fn();
    const { container, root } = renderCard(
      {
        id: 'r-cat',
        title: 'Pay rent',
        tag: 'General',
        category: 'finance',
        completed: false,
        subReminders: []
      },
      { onClearCategory }
    );

    const clearBtn = container.querySelector('.rem-cat-clear-btn') as HTMLButtonElement;
    expect(clearBtn).not.toBeNull();
    act(() => clearBtn.click());
    expect(onClearCategory).toHaveBeenCalledWith('r-cat');
    act(() => root.unmount());
  });
});
