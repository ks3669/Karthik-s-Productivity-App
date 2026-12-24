// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { theWord, useSay } from '../../../core/ui/useSay';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useHeldRows } from './useRowMoments';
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

function Page() {
  const rows = useHeldRows(list);
  const say = useSay();
  const below = useRowPart(rows, onScheduled);
  return (
    <>
      {list.map((one) => (
        // A row keeps a press on its tools for itself.
        <div key={one.id} data-reminder-id={one.id} onClick={(event) => event.stopPropagation()}>
          <button onClick={() => below.toggle(one, 'date')}>date {one.id}</button>
          <button onClick={() => say(`Done: ${one.id}`)}>tick {one.id}</button>
          <button onClick={() => below.toggle(one, 'category')}>category {one.id}</button>
          <button onClick={() => below.forget(one.id)}>delete {one.id}</button>
          {below.openPart(one.id) && <em>{`${below.openPart(one.id)} of ${one.id}`}</em>}
          {below.openPart(one.id) === 'date' && <DayThatGoes />}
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

const press = (name: string) => {
  act(() => [...box.querySelectorAll('button')].find((one) => one.textContent === name)!.click());
  act(() => vi.runAllTimers());
};
const key = (name: string) =>
  act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
const open = () => [...box.querySelectorAll('em')].map((one) => one.textContent);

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

  it('says nothing about the day of a reminder that is deleted', () => {
    press('date a');
    press('delete a');
    expect(open()).toEqual([]);
    expect(onScheduled).not.toHaveBeenCalled();
  });
});
