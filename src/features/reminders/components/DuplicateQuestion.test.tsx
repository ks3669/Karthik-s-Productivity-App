// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { DuplicateQuestion } from './DuplicateQuestion';

type Props = ComponentProps<typeof DuplicateQuestion>;
type Conflict = NonNullable<Props['conflict']>;

const NOW = new Date(2026, 11, 23, 9, 40);
const at = (date: string, time: string | null, repeat: ReminderSchedule['repeat'] = 'none'): ReminderSchedule => ({ date, time, repeat });
const conflict = (reason: Conflict['reason'], was: ReminderSchedule, is: ReminderSchedule, steps = 0): Conflict => ({
  reason,
  existing: {
    id: 'mom', title: 'Call mom', tag: 'General', completed: false, createdAt: 1, schedule: was,
    subReminders: Array.from({ length: steps }, (_, i): ReminderItem['subReminders'][number] => ({ id: `s${i}`, title: `Step ${i}`, completed: false }))
  },
  incoming: { title: 'call mom!', rawTitle: 'call mom!', tag: 'General', schedule: is }
});
const TIMES = conflict('conflicting-time', at('2026-12-24', '15:00'), at('2026-12-24', '17:00'), 2);

let root: Root;
let box: HTMLElement;
const did = { onAsk: vi.fn(), onKeepExisting: vi.fn(), onUseIncoming: vi.fn(), onKeepBoth: vi.fn(), onCancel: vi.fn() };
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** The page around it: the line to type in with its button, the question, and something else. */
const show = (asked: Conflict | null, line = 'Call mom tomorrow 5pm', list = [TIMES.existing]) =>
  act(() =>
    root.render(
      <div className="rem-top">
        <form className="reminder-composer">
          <input aria-label="line" />
          <button type="button" className="go">
            Add
          </button>
        </form>
        <DuplicateQuestion conflict={asked} line={line} reminders={list} now={NOW} {...did} />
        <button>Something else</button>
      </div>
    )
  );
const button = (name: string) => [...box.querySelectorAll('button')].find((one) => one.textContent!.startsWith(name))!;
const press = (name: string) =>
  act(() => {
    button(name).click();
    vi.runAllTimers();
  });
const isOpen = () => box.querySelector('.doubles')!.classList.contains('is-on');

it('asks which one to keep, and says when each of them would be', () => {
  show(null);
  expect(isOpen()).toBe(false);
  expect(box.querySelector('[role="group"]')).toBeNull();
  show(TIMES);
  const question = box.querySelector('[role="group"]')!;
  const name = document.getElementById(question.getAttribute('aria-labelledby')!)!;
  expect(name.textContent).toBe('“Call mom” is in your list already, at another time. Which one do you want?');
  expect([...question.querySelectorAll('button')].map((one) => one.textContent)).toEqual([
    'Keep the one you have tomorrow, 3:00 PM · 2 steps',
    'Use the new one tomorrow, 5:00 PM · keeps the steps',
    'Keep both',
    'Cancel'
  ]);
  expect(document.activeElement).toBe(button('Keep the one you have'));
  expect(did.onAsk).toHaveBeenCalledTimes(1);
  // Rules compare the two, and no model does.
  expect(box.querySelector('.ai, .ai-stars')).toBeNull();
});

it.each([
  [conflict('conflicting-future-dates', at('2026-12-24', null), at('2026-12-25', null)), 'on another day', 'tomorrow', 'Friday'],
  [conflict('conflicting-repeat', at('2027-01-01', null, 'monthly'), at('2026-12-23', null, 'weekly')), 'but it repeats differently', 'Jan 1, monthly', 'today, weekly'],
  [conflict('conflicting-time', at('2026-12-24', '15:00'), at('2026-12-24', '17:00'), 1), 'at another time', 'tomorrow, 3:00 PM · 1 step', 'tomorrow, 5:00 PM · keeps the steps']
])('says what is different: %#', (asked, words, was, is) => {
  show(asked, undefined, [asked.existing]);
  expect(box.querySelector('p')!.textContent).toBe(`“Call mom” is in your list already, ${words}. Which one do you want?`);
  expect(button('Keep the one you have').textContent).toBe(`Keep the one you have ${was}`);
  expect(button('Use the new one').textContent).toBe(`Use the new one ${is}`);
});

it('has an answer behind every word', () => {
  show(TIMES);
  press('Keep the one you have');
  press('Use the new one');
  press('Keep both');
  expect([did.onKeepExisting, did.onUseIncoming, did.onKeepBoth].map((one) => one.mock.calls.length)).toEqual([1, 1, 1]);
  expect(did.onCancel).not.toHaveBeenCalled();
  press('Cancel');
  expect(did.onCancel).toHaveBeenCalledTimes(1);
});

it('goes away with Escape and with a press on something else, but not with another press on Add', () => {
  show(TIMES);
  press('Add');
  expect(did.onCancel).not.toHaveBeenCalled();
  press('Something else');
  expect(did.onCancel).toHaveBeenCalledTimes(1);
  act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(did.onCancel).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(box.querySelector('input'));
  expect(did.onKeepExisting).not.toHaveBeenCalled();
});

it('goes away when somebody writes on in the line, because an answer would empty it', () => {
  show(TIMES);
  show({ ...TIMES });
  expect(did.onCancel).not.toHaveBeenCalled();
  show(TIMES, 'Call mom tomorrow 5pm about Sunday');
  expect(did.onCancel).toHaveBeenCalledTimes(1);
});

it.each<[string, (was: ReminderItem) => ReminderItem[]]>([
  ['was taken back with Undo', () => []],
  ['is done', (was) => [{ ...was, completed: true }]],
  ['was moved', (was) => [{ ...was, schedule: at('2026-12-26', '15:00') }]],
  ['has another name', (was) => [{ ...was, title: 'Call dad' }]]
])('goes away when the one it is about %s, because an answer would lose the new words', (_, list) => {
  const was = TIMES.existing;
  show(TIMES);
  // Read again from the storage, with a step done: it is still the same.
  show(TIMES, undefined, [{ ...was, id: 'other' }, { ...was, subReminders: was.subReminders.slice(1), schedule: { ...was.schedule! } }]);
  expect(did.onCancel).not.toHaveBeenCalled();
  show(TIMES, undefined, list(was));
  expect(did.onCancel).toHaveBeenCalledTimes(1);
});

it('is not answered by the key that asked, when that is held a little longer', () => {
  show(TIMES);
  const hold = (repeat: boolean) => {
    const key = new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
    act(() => void button('Keep the one you have').dispatchEvent(key));
    return key.defaultPrevented;
  };
  expect([hold(true), hold(false)]).toEqual([true, false]);
});

it('can still be read while it closes, but not answered any more', () => {
  show(TIMES);
  box.querySelector('.doubles')!.getAnimations = () => [{ finished: new Promise(() => {}) } as unknown as Animation];
  show(null);
  expect(box.querySelector('p')!.textContent).toContain('Call mom');
  expect(box.querySelector('.doubles')!.hasAttribute('inert')).toBe(true);
});

it('keeps the selected answer focused and uses the latest cancellation when the page rerenders', () => {
  const firstAsk = vi.fn();
  const nextAsk = vi.fn();
  const firstCancel = vi.fn();
  const nextCancel = vi.fn();
  const render = (line: string, onAsk: () => void, onCancel: () => void) => act(() => root.render(
    <DuplicateQuestion
      {...did} conflict={TIMES} line={line} reminders={[TIMES.existing]} now={NOW}
      onAsk={onAsk} onCancel={onCancel}
    />
  ));
  render('Call mom', firstAsk, firstCancel);
  const both = button('Keep both');
  both.focus();
  render('Call mom', nextAsk, nextCancel);
  expect(document.activeElement).toBe(both);
  expect(firstAsk).toHaveBeenCalledOnce();
  expect(nextAsk).not.toHaveBeenCalled();
  expect(nextCancel).not.toHaveBeenCalled();
  render('Call mom later', nextAsk, nextCancel);
  expect(firstCancel).not.toHaveBeenCalled();
  expect(nextCancel).toHaveBeenCalledOnce();
});
