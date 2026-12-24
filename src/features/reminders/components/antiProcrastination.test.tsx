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
  act(() => {
    root.render(
      <ReminderCard
        reminder={reminder}
        now={new Date()}
        isSubComposerOpen={false}
        isScheduleOpen={false}
        onTogglePrimary={vi.fn()}
        onDeletePrimary={handlers.onDeletePrimary ?? vi.fn()}
        onToggleSubComposer={vi.fn()}
        onCloseSubComposer={vi.fn()}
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
  return { container, root };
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

    expect(container.textContent).toContain('Moved 3×');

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
    expect(container.textContent).not.toContain('Moved 3×');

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
