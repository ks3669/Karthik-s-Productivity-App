// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rename } from '../components/Rename';
import { useCarry, type CarryPlace, type InHand } from './useCarry';

/** Three places next to each other, each 100 wide. The third one takes nothing. */
const PLACES: CarryPlace[] = [
  { key: 'home', words: 'at home' },
  { key: 'friday', words: 'Friday' },
  { key: 'past', refuses: 'That day is over' }
];
/** Where it stands before it is lifted. */
let home: CarryPlace;
const placeAt = vi.fn(({ x }: { x: number }) => PLACES[Math.floor(x / 100)] ?? null);
const putDown = vi.fn();
const show = vi.fn();
const say = vi.fn();
const pressed = vi.fn();
const renamed = vi.fn();
let inHand: InHand<CarryPlace> | null;
let root: Root;
let box: HTMLElement;

function Page() {
  const page = useRef<HTMLElement>(null);
  inHand = useCarry(page, {
    pick: (on, by) =>
      by === 'mouse' && on.closest('button') ? null : { id: 'milk', words: box.querySelector('b')!, place: home },
    placeAt,
    placeBeside: (from, way) => (way === 1 && from === PLACES[0] ? PLACES[1] : null),
    putDown,
    wordsOf: () => box.querySelector('b'),
    show,
    say
  });
  return (
    <section ref={page} onClick={pressed}>
      <b tabIndex={0}>Buy milk</b>
      <button type="button">any time</button>
      {/* As in the calendar: the card of the same reminder, which goes away while that is in the hand. */}
      {!inHand && <Rename words="Buy milk" label="Edit title" max={120} onSave={renamed} />}
    </section>
  );
}

/** Tells the page about the mouse or a finger. Gives back whether the page keeps the event for itself. */
function hand(type: string, x = 10, { y = 10, on = 'b', finger = false, ...more } = {}) {
  const event = new PointerEvent(type, {
    bubbles: true, cancelable: true, clientX: x, clientY: y, isPrimary: true, pointerId: 1, pointerType: finger ? 'touch' : 'mouse', ...more
  });
  act(() => void box.querySelector(on)!.dispatchEvent(event));
  return event.defaultPrevented;
}
const key = (name: string, more: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more });
  act(() => void box.querySelector('b')!.dispatchEvent(event));
  return event.defaultPrevented;
};
/** Lets the next frame come, in which the page looks where the hand is. */
const frame = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const capsule = () => document.querySelector('.carry');
const lift = async (to = 150) => {
  hand('pointerdown');
  hand('pointermove', 20);
  hand('pointermove', to);
  await frame();
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.clearAllMocks();
  home = PLACES[0];
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<Page />));
});
afterEach(() => {
  act(() => root.unmount());
  // For a moment after a carry the next press is still swallowed. That must not reach into the next test.
  vi.advanceTimersByTime(100);
  box.remove();
  expect(capsule()).toBeNull();
  expect(document.body.className).toBe('');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('with a mouse', () => {
  it('lifts once it is pulled a little, says what it would become, and puts it down', async () => {
    hand('pointerdown');
    hand('pointermove', 14);
    expect(inHand).toBeNull();
    hand('pointermove', 20);
    expect(inHand).toEqual({ id: 'milk', place: PLACES[0] });
    expect(capsule()!.textContent).toBe('Buy milk');
    expect(capsule()!.getAttribute('aria-hidden')).toBe('true');
    expect(document.body.className).toBe('is-carrying');

    hand('pointermove', 150);
    await frame();
    expect(inHand!.place).toBe(PLACES[1]);
    expect(capsule()!.textContent).toBe('Buy milkFriday');
    expect(putDown).not.toHaveBeenCalled();
    hand('pointerup', 150);
    expect(putDown).toHaveBeenCalledExactlyOnceWith('milk', PLACES[1]);
    expect(inHand).toBeNull();
    // Nothing moves in this test, so nobody saw it land.
    expect(show).toHaveBeenCalledExactlyOnceWith('milk');
  });

  it('has a small capsule from the start where there is little room', async () => {
    hand('pointerdown');
    hand('pointermove', 20);
    expect(capsule()!.matches('.is-small')).toBe(false);
    hand('pointerup', 20);

    home = { ...PLACES[0], room: 104 };
    hand('pointerdown');
    hand('pointermove', 20);
    expect(capsule()!.matches('.is-small')).toBe(true);
    expect(capsule()!.textContent).toBe('Buy milk');
    hand('pointerup', 20);
  });

  it('does not press what lies below at the end, but takes the next press', async () => {
    await lift();
    hand('pointerup', 150);
    hand('click', 150);
    expect(pressed).not.toHaveBeenCalled();
    await wait(60);
    hand('click', 150);
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('takes a new press at once, with the hand or a key, however quick it comes', async () => {
    await lift();
    hand('pointerup', 150);
    hand('click', 150);
    expect(pressed).not.toHaveBeenCalled();
    // "Undo", pressed while the page is still busy with putting it down.
    hand('pointerdown', 150);
    hand('pointerup', 150);
    hand('click', 150);
    expect(pressed).toHaveBeenCalledOnce();

    await lift();
    hand('pointerup', 150);
    key('Enter');
    hand('click', 150);
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it('does not press either when the next one is picked up at once', async () => {
    await lift();
    hand('pointerup', 150);
    await wait(30);
    await lift();
    await wait(40);
    hand('pointerup', 150);
    hand('click', 150);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('leaves a plain press, another button and what is for pressing alone', async () => {
    hand('pointerdown');
    hand('pointerup');
    hand('click');
    expect(pressed).toHaveBeenCalledOnce();
    hand('pointermove', 90);
    for (const more of [{ button: 2 }, { ctrlKey: true }, { on: 'button' }]) {
      hand('pointerdown', 10, more);
      hand('pointermove', 90);
      expect(inHand).toBeNull();
      hand('pointerup');
    }
  });

  it('changes nothing where it was, where nothing is, and where it is refused with a reason', async () => {
    await lift(60);
    // What it is already is not news.
    expect(capsule()!.textContent).toBe('Buy milk');
    hand('pointerup', 60);
    await lift(900);
    expect(capsule()!.classList.contains('is-no')).toBe(true);
    hand('pointerup', 900);
    expect(say).not.toHaveBeenCalled();
    await lift(250);
    expect(capsule()!.classList.contains('is-no')).toBe(true);
    hand('pointerup', 250);
    expect(say).toHaveBeenCalledExactlyOnceWith('That day is over');
    expect(putDown).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('takes it back with Escape, and nobody else hears that Escape', async () => {
    const others = vi.fn();
    document.addEventListener('keydown', others);
    await lift();
    expect(key('Escape')).toBe(true);
    expect(inHand).toBeNull();
    expect(others).not.toHaveBeenCalled();
    hand('pointerup', 150);
    expect(putDown).not.toHaveBeenCalled();
    key('Escape');
    expect(others).toHaveBeenCalledOnce();
    document.removeEventListener('keydown', others);
  });

  it('takes it back when the window or the page goes away', async () => {
    await lift();
    act(() => void window.dispatchEvent(new Event('blur')));
    expect(inHand).toBeNull();
    await lift();
    act(() => root.unmount());
    expect(capsule()).toBeNull();
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 150, pointerId: 1 }));
    expect(putDown).not.toHaveBeenCalled();
  });
});

it('leaves nothing waiting behind when the page goes away', () => {
  act(() => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
});

describe('with a finger', () => {
  const finger = { finger: true };
  /** Would the page scroll now? */
  const scrolls = () => !hand('touchmove');

  it('lifts when it rests, and only then the page holds still', async () => {
    hand('pointerdown', 10, finger);
    hand('pointermove', 16, finger);
    await wait(370);
    expect(inHand).toBeNull();
    expect(scrolls()).toBe(true);
    await wait(20);
    expect(inHand).not.toBeNull();
    expect(scrolls()).toBe(false);
    expect(hand('contextmenu')).toBe(true);
    hand('pointermove', 150, finger);
    hand('pointerup', 150, finger);
    expect(putDown).toHaveBeenCalledExactlyOnceWith('milk', PLACES[1]);
    expect(scrolls()).toBe(true);
  });

  it('also rests on what a mouse would press', async () => {
    hand('pointerdown', 10, { on: 'button', ...finger });
    await wait(400);
    expect(inHand).not.toBeNull();
    hand('pointercancel', 10, finger);
    expect(inHand).toBeNull();
  });

  it('scrolls when it moves first, and a short press stays a press', async () => {
    hand('pointerdown', 10, finger);
    hand('pointermove', 10, { y: 30, ...finger });
    await wait(500);
    expect(inHand).toBeNull();
    hand('pointerup', 10, finger);
    hand('pointerdown', 10, finger);
    await wait(100);
    hand('pointerup', 10, finger);
    hand('click', 10, finger);
    await wait(500);
    expect(inHand).toBeNull();
    expect(pressed).toHaveBeenCalledOnce();
  });

  it('changes nothing as long as it only rests, also when the page has moved below it', async () => {
    hand('pointerdown', 150, finger);
    await wait(500);
    expect(placeAt).not.toHaveBeenCalled();
    hand('pointerup', 150, finger);
    expect(putDown).not.toHaveBeenCalled();
  });
});

describe('with the keyboard', () => {
  it('moves it to the next place, and the keyboard stays on its words', () => {
    expect(key('ArrowDown', { altKey: true })).toBe(true);
    expect(putDown).toHaveBeenCalledExactlyOnceWith('milk', PLACES[1]);
    expect(inHand).toBeNull();
    expect(document.activeElement).toBe(box.querySelector('b'));
  });

  it('does nothing at the end, and leaves all other keys alone', () => {
    key('ArrowUp', { altKey: true });
    expect(key('ArrowDown')).toBe(false);
    expect(key('ArrowDown', { altKey: true, metaKey: true })).toBe(false);
    expect(putDown).not.toHaveBeenCalled();
    expect(inHand).toBeNull();
  });
});

describe('while somebody writes', () => {
  /** Opens the title and types. A finger that presses elsewhere leaves the keyboard in it. */
  const write = (words: string) => {
    act(() => box.querySelector<HTMLElement>('.row-title')!.click());
    const field = box.querySelector<HTMLElement>('[role="textbox"]')!;
    expect(document.activeElement).toBe(field);
    field.textContent = words;
  };

  it('keeps the words when a finger lifts the reminder they belong to', async () => {
    write('Buy oat milk');
    hand('pointerdown', 10, { finger: true });
    expect(renamed).not.toHaveBeenCalled();
    await wait(400);
    expect(inHand).toEqual({ id: 'milk', place: PLACES[0] });
    expect(renamed).toHaveBeenCalledExactlyOnceWith('Buy oat milk');
    hand('pointerup', 10, { finger: true });
    expect(renamed).toHaveBeenCalledOnce();
  });

  it('leaves the keyboard where it is when it is not in a field', async () => {
    box.querySelector('b')!.focus();
    hand('pointerdown', 10, { finger: true });
    await wait(400);
    expect(inHand).not.toBeNull();
    expect(document.activeElement).toBe(box.querySelector('b'));
    hand('pointerup', 10, { finger: true });
  });
});
