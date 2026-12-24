// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OrderKey } from '../../../domain/reminders/ownOrder';
import { useDragToPlace } from './useDragToPlace';

const reorder = vi.fn();
let root: Root;
let box: HTMLElement;

function Rows() {
  const dragToPlace = useDragToPlace(reorder);
  const rows: Array<[string, OrderKey]> = [['a', 'today'], ['b', 'today'], ['c', 'anyDay']];
  return rows.map(([id, group]) => {
    const drag = dragToPlace(id, group);
    return <div key={id} id={id} className={`row${drag.look}`} {...drag.handlers} />;
  });
}

/** Gives back whether the row takes what is dragged over it. */
const tell = (id: string, kind: string) => {
  const event = Object.assign(new Event(kind, { bubbles: true, cancelable: true }), { dataTransfer: {}, relatedTarget: null });
  act(() => void document.getElementById(id)!.dispatchEvent(event));
  return event.defaultPrevented;
};
const looks = () => [...box.children].map((row) => row.className);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  reorder.mockClear();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<Rows />));
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

it('puts a row where another one of its group stands, and shows where', () => {
  tell('b', 'dragstart');
  expect(tell('a', 'dragenter')).toBe(true);
  expect(looks()).toEqual(['row is-drop', 'row is-dragged', 'row']);
  expect(tell('a', 'drop')).toBe(true);
  expect(reorder).toHaveBeenCalledExactlyOnceWith('b', 'a', 'today');
  expect(looks()).toEqual(['row', 'row', 'row']);
});

it('does not land on itself, in another group, or when nothing of the list is dragged', () => {
  expect(tell('a', 'dragover')).toBe(false);
  tell('b', 'dragstart');
  for (const id of ['b', 'c']) {
    expect(tell(id, 'dragover')).toBe(false);
    expect(tell(id, 'drop')).toBe(false);
  }
  expect(reorder).not.toHaveBeenCalled();
});

it('leaves no mark behind when it is let go somewhere else', () => {
  tell('b', 'dragstart');
  tell('a', 'dragover');
  tell('b', 'dragend');
  expect(looks()).toEqual(['row', 'row', 'row']);
  expect(tell('a', 'drop')).toBe(false);
  expect(reorder).not.toHaveBeenCalled();
});
