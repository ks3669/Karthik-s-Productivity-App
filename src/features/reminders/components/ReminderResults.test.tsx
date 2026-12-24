// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { ReminderCard } from './ReminderCard';
import { ReminderResults, type RenderRow } from './ReminderResults';

const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (title: string, date: string | null = null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule: date ? ({ date, time: null, repeat: 'none' } as ReminderSchedule) : null,
  ...more
});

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

const nothing = vi.fn();
const row = (more: Partial<Parameters<typeof ReminderCard>[0]> = {}): RenderRow =>
  function Row(item, _mode, place, above) {
    return (
      <ReminderCard
        key={item.id}
        reminder={item}
        now={NOW}
        place={place}
        above={above}
        isSubComposerOpen={false}
        isScheduleOpen={false}
        onTogglePrimary={nothing}
        onEditPrimaryTitle={nothing}
        onDeletePrimary={nothing}
        onToggleSubComposer={nothing}
        onCloseSubComposer={nothing}
        onToggleSchedule={nothing}
        onCloseSchedule={nothing}
        onUpdateSchedule={nothing}
        onAdvanceRecurring={nothing}
        onAddSub={nothing}
        onToggleSub={nothing}
        onDeleteSub={nothing}
        {...more}
      />
    );
  };

const show = (active: ReminderItem[], more: Partial<Parameters<typeof ReminderResults>[0]> = {}) =>
  act(() =>
    root.render(
      <ReminderResults
        displayMode="list"
        weekOffset={0}
        onChangeWeekOffset={nothing}
        onSelectReminder={nothing}
        now={NOW}
        active={active}
        completed={[]}
        layout="days"
        onShowCategory={vi.fn()}
        alwaysToday
        query=""
        onAddQuery={nothing}
        openCount={active.length}
        keep={new Set()}
        completedOpen={false}
        onToggleCompleted={nothing}
        renderRow={row()}
        {...more}
      />
    )
  );

/** Headings and titles in the order they are read, with what stands right behind each title. */
const read = () =>
  [...box.querySelectorAll('h2, .row-line')].map((line) =>
    line.matches('h2')
      ? `# ${line.textContent}`
      : [line.querySelector('.row-title'), line.querySelector('.row-when')].map((part) => part?.textContent ?? '').join(' | ')
  );

const press = (part: Element | null | undefined) =>
  act(() => part?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

describe('the list in its three groups', () => {
  it('shows today with what is late first, right behind it any day, then the rest', () => {
    show([
      reminder('Read', '2026-12-24'),
      reminder('Call mom'),
      reminder('Buy milk', '2026-12-23'),
      reminder('Send the invoice', '2026-12-22'),
      reminder('Renew my passport')
    ]);
    expect(read()).toEqual([
      '# Today',
      'Send the invoice | since yesterday',
      'Buy milk | any time',
      '# Any day',
      'Renew my passport | pick a day',
      'Call mom | ',
      '# You can forget these for now',
      'Read | tomorrow'
    ]);
    expect(box.querySelector('.row-when.is-late')?.textContent).toBe('since yesterday');
  });

  it('says so when there is nothing for today, and leaves out empty groups', () => {
    show([reminder('Read', '2026-12-24')]);
    expect(box.textContent).toContain('Nothing for today. Enjoy the quiet.');
    expect(read()).toEqual(['# Today', '# You can forget these for now', 'Read | tomorrow']);
  });

  it('folds away what is far off, says when the next one is, and opens with one press', () => {
    const many = Array.from({ length: 12 }, (_, index) => reminder(`Later ${index + 1}`, `2027-02-${10 + index}`));
    show(many);
    expect(read().at(-1)).toBe('7 more, the next one on February 15 | ');
    expect(read()).toHaveLength(8);
    press(box.querySelector('.row-dash + .row-words > .row-title'));
    expect(read()).toHaveLength(14);
  });

  it('keeps one unfolded that somebody just moved or looks for', () => {
    const many = Array.from({ length: 12 }, (_, index) => reminder(`Later ${index + 1}`, `2027-02-${10 + index}`));
    show(many, { keep: new Set(['Later 12']) });
    expect(read()).toContain('Later 12 | Feb 21');
  });

  it('is one list without headings for a search, and each line says its day', () => {
    show([reminder('Read', '2026-12-24'), reminder('Call mom')], { layout: 'flat', alwaysToday: false, query: 'x' });
    expect(read()).toEqual(['Call mom | any day', 'Read | tomorrow']);
  });

  it('has friendly words when there is nothing', () => {
    show([], { alwaysToday: true });
    expect(box.textContent).toBe('Nothing here. Enjoy the quiet.');
    const add = vi.fn();
    show([], { query: ' tea ', alwaysToday: false, openCount: 3, onAddQuery: add });
    expect(box.textContent).toBe('No reminder with “tea” yet.Add it');
    act(() => box.querySelector('button')!.click());
    expect(add).toHaveBeenCalledOnce();
  });

  it('keeps what is done in a drawer', () => {
    const onToggleCompleted = vi.fn();
    const completed = [reminder('Walk', null, { completed: true, completedAt: NOW.getTime() - 3_600_000 })];
    show([], { completed, onToggleCompleted });
    expect(read()).toEqual([]);
    press(box.querySelector('.completed-drawer button'));
    expect(onToggleCompleted).toHaveBeenCalledOnce();
    show([], { completed, completedOpen: true });
    expect(read()).toEqual(['Walk | done today']);
  });
});

describe('one row', () => {
  it('keeps its title in place while it is changed, and gives back the new words', () => {
    const onEditPrimaryTitle = vi.fn();
    show([reminder('Buy milk')], { renderRow: row({ onEditPrimaryTitle }) });
    press(box.querySelector('.row-title'));
    const field = box.querySelector<HTMLElement>('[aria-label="Edit reminder title"]')!;
    expect(field.textContent).toBe('Buy milk');
    field.textContent = '  Buy oat\n milk ';
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect(onEditPrimaryTitle).toHaveBeenCalledExactlyOnceWith('Buy milk', 'Buy oat milk');
    expect(document.activeElement).toBe(box.querySelector('.row-title'));
  });

  it('changes nothing with Escape, without words, or when they are the same', () => {
    const onEditPrimaryTitle = vi.fn();
    show([reminder('Buy milk')], { renderRow: row({ onEditPrimaryTitle }) });
    for (const [words, key] of [['Something else', 'Escape'], ['   ', 'Enter'], ['Buy milk', 'Enter']]) {
      press(box.querySelector('.row-title'));
      const field = box.querySelector<HTMLElement>('[role="textbox"]')!;
      field.textContent = words;
      act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
      expect(box.querySelector('.row-title')?.textContent).toBe('Buy milk');
    }
    expect(onEditPrimaryTitle).not.toHaveBeenCalled();
  });

  it('says how often it was moved, and how far its steps are', () => {
    const steps = [true, false].map((completed, index) => ({ id: `s${index}`, title: `Step ${index}`, completed }));
    show([reminder('Slides', '2026-12-23', { postponeCount: 2, subReminders: steps })]);
    expect(box.querySelector('.row-when')?.getAttribute('title')).toBe('Today. Moved 2 times so far. Press to change');
    expect(box.querySelector('.row-info')?.textContent).toContain('1 of 2 done');
  });
});
