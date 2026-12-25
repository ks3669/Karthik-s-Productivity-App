// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHeldRows } from '../../../core/ui/useHeldRows';
import { theWord, useSay } from '../../../core/ui/useSay';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useRowPart } from './useRowPart';

const reminder = (id: string): ReminderItem => ({
  id,
  title: `Task ${id}`,
  tag: 'General',
  completed: false,
  createdAt: 1,
  schedule: null,
  subReminders: []
});
const LIST = [reminder('a'), reminder('b')];

let root: Root;
let box: HTMLElement;
let list: ReminderItem[];
const onScheduled = vi.fn();
const onStep = vi.fn();

function Page() {
  const rows = useHeldRows(list);
  const say = useSay();
  const below = useRowPart(rows, onScheduled, onStep);
  return (
    <>
      {list.map((one) => (
        // A row keeps a press on its tools for itself.
        <div key={one.id} data-reminder-id={one.id} onClick={(event) => event.stopPropagation()}>
          <button onClick={() => below.toggle(one, 'date')}>date {one.id}</button>
          <button
            onClick={() => {
              below.leave(one, 620);
              say(`Done: ${one.id}`);
            }}
          >
            tick {one.id}
          </button>
          <button onClick={() => below.toggle(one, 'category')}>category {one.id}</button>
          <button onClick={() => below.leave(one)}>delete {one.id}</button>
          {below.openPart(one.id) && <em>{`${below.openPart(one.id)} of ${one.id}`}</em>}
          {below.openPart(one.id) === 'date' && <DayThatGoes />}
          {rows.held.has(one.id) && <i>{rows.held.get(one.id)!.schedule?.date ?? 'no day'}</i>}
        </div>
      ))}
      <button className="said">undo</button>
      <button>somewhere else</button>
    </>
  );
}

/** Like the calendar: what was pressed is drawn anew right away, so it is not in the page any more. */
function DayThatGoes() {
  return (
    <button
      onClick={(event) => {
        event.currentTarget.replaceWith(event.currentTarget.cloneNode(true));
      }}
    >
      day
    </button>
  );
}

const press = (name: string, wait = 1000) => {
  act(() => [...box.querySelectorAll('button')].find((one) => one.textContent === name)!.click());
  act(() => vi.advanceTimersByTime(wait));
};
const key = (name: string) =>
  act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
const open = () => [...box.querySelectorAll('em')].map((one) => one.textContent);
/** The days that the rows are still sorted by, although they may have others by now. */
const stands = () => [...box.querySelectorAll('i')].map((one) => one.textContent);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  list = LIST;
  onScheduled.mockClear();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<Page />));
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
});

describe('what is open below a row', () => {
  it('is one thing at a time, and the same press closes it again', () => {
    press('category a');
    expect(open()).toEqual(['category of a']);
    press('date a');
    expect(open()).toEqual(['date of a']);
    press('category b');
    expect(open()).toEqual(['category of b']);
    press('category b');
    expect(open()).toEqual([]);
  });

  it('closes with a press anywhere else and with Escape, but not with Undo', () => {
    press('category a');
    press('undo');
    expect(open()).toEqual(['category of a']);
    press('somewhere else');
    expect(open()).toEqual([]);
    press('category a');
    key('Tab');
    expect(open()).toEqual(['category of a']);
    key('Escape');
    expect(open()).toEqual([]);
  });

  it('stays open while a day is chosen, also when that day is drawn anew', () => {
    press('date a');
    press('day');
    expect(open()).toEqual(['date of a']);
    expect(onScheduled).not.toHaveBeenCalled();
  });

  it('says once where a reminder went, when its calendar closes and another one opens', () => {
    press('date a');
    press('date b');
    expect(open()).toEqual(['date of b']);
    expect(onScheduled).toHaveBeenCalledExactlyOnceWith(LIST[0]);
    press('somewhere else');
    expect(onScheduled).toHaveBeenLastCalledWith(LIST[1]);
    expect(onScheduled).toHaveBeenCalledTimes(2);
  });

  it('leaves the last word to what was pressed, because that is what Undo should take back', () => {
    press('date a');
    press('tick b');
    expect(open()).toEqual([]);
    expect(theWord.now()?.words).toBe('Done: b');
    expect(onScheduled).not.toHaveBeenCalled();
  });

  it('closes with a tick, and the reminder stays for that moment where its calendar found it', () => {
    press('date a');
    const onAnotherDay = { ...LIST[0], schedule: { date: '2026-12-29', time: null, repeat: 'none' as const } };
    list = [onAnotherDay, LIST[1]];
    act(() => root.render(<Page />));
    press('tick a', 100);
    expect(open()).toEqual([]);
    expect(stands()).toEqual(['no day']);
    act(() => vi.advanceTimersByTime(600));
    expect(stands()).toEqual([]);
    expect(onScheduled).not.toHaveBeenCalled();
  });

  it('says nothing about the day of a reminder that is deleted', () => {
    press('date a');
    press('delete a');
    expect(open()).toEqual([]);
    expect(stands()).toEqual([]);
    expect(onScheduled).not.toHaveBeenCalled();
  });
});
