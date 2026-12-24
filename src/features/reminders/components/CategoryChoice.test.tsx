// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import { ReminderCard } from './ReminderCard';

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

const show = (more: Partial<ReminderItem> = {}, isCategoryOpen = true) => {
  const run = { choose: vi.fn(), toggle: vi.fn(), clear: vi.fn() };
  const nothing = () => {};
  const reminder: ReminderItem = {
    id: 'r1',
    title: 'Pay rent',
    tag: 'General',
    category: 'finance',
    completed: false,
    createdAt: 1,
    schedule: null,
    subReminders: [],
    ...more
  };
  act(() =>
    root.render(
      <ReminderCard
        reminder={reminder}
        now={new Date(2026, 11, 23, 11)}
        isSubComposerOpen={false}
        isScheduleOpen={false}
        isCategoryOpen={isCategoryOpen}
        onTogglePrimary={nothing}
        onDeletePrimary={nothing}
        onToggleSubComposer={nothing}
        onCloseSubComposer={nothing}
        onToggleSchedule={nothing}
        onCloseSchedule={nothing}
        onUpdateSchedule={nothing}
        onClearCategory={run.clear}
        onToggleCategory={run.toggle}
        onChooseCategory={run.choose}
        onAdvanceRecurring={nothing}
        onAddSub={nothing}
        onToggleSub={nothing}
        onDeleteSub={nothing}
      />
    )
  );
  return run;
};
const choice = () => box.querySelector('[aria-label="Category for: Pay rent"]');
const words = () => [...choice()!.querySelectorAll('button')];

describe('the category of a reminder', () => {
  it('is chosen in place, without carrying the reminder anywhere', () => {
    const { choose, toggle } = show();
    expect(words().map((one) => one.textContent)).toEqual([
      'Work', 'Finance', 'Home', 'Health', 'Errands', 'Travel', 'Study', 'No category'
    ]);
    expect(words().filter((one) => one.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    act(() => words()[2].click());
    expect(choose).toHaveBeenCalledWith('r1', 'home');
    expect(toggle).toHaveBeenCalledTimes(1);
    act(() => words()[7].click());
    expect(choose).toHaveBeenLastCalledWith('r1', null);
  });

  it('begins at the one it has now, and Escape leaves it as it is', () => {
    const { choose, toggle } = show();
    expect(document.activeElement?.textContent).toBe('Finance');
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(choose).not.toHaveBeenCalled();
  });

  it('begins at "No category" when it has none', () => {
    show({ category: undefined });
    expect(document.activeElement?.textContent).toBe('No category');
  });

  it('opens from the tools of the row, and one press still takes the category off', () => {
    const { toggle, clear } = show({}, false);
    expect(choice()).toBeNull();
    act(() => box.querySelector<HTMLElement>('[aria-label="Choose a category for: Pay rent"]')!.click());
    expect(toggle).toHaveBeenCalledWith('r1');
    act(() => box.querySelector<HTMLElement>('[aria-label="Remove Finance category from Pay rent"]')!.click());
    expect(clear).toHaveBeenCalledWith('r1');
  });

  it('is not asked for when the reminder is done', () => {
    show({ completed: true });
    expect(choice()).toBeNull();
    expect(box.querySelector('[aria-label="Choose a category for: Pay rent"]')).toBeNull();
  });
});
