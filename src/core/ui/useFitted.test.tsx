// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useFitted } from './useFitted';

/** How high the words are at each size, for a room of 100 pixels. jsdom draws nothing, so the test says it. */
let heights: number[];
let root: Root;
const onFit = vi.fn();

function Title({ words }: { words: string }) {
  return <h2 ref={useFitted<HTMLHeadingElement>(words)} style={{ maxHeight: 100 }}>{words}</h2>;
}
function Line({ words }: { words: string }) {
  return <textarea ref={useFitted<HTMLTextAreaElement>(words, onFit)} style={{ maxHeight: 100 }} readOnly value={words} />;
}
const part = () => document.querySelector<HTMLElement>('h2, textarea')!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  onFit.mockClear();
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return heights[Number((this as HTMLElement).dataset.fit ?? 0)];
  });
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps short words big, and makes long ones only as small as they have to be', () => {
  heights = [40, 30, 20, 20, 20];
  act(() => root.render(<Title words="Call mom" />));
  expect(part().dataset.fit).toBe('0');
  heights = [400, 180, 100, 80, 60];
  act(() => root.render(<Title words="A much longer one" />));
  expect(part().dataset.fit).toBe('2');
  heights = [40, 30, 20, 20, 20];
  act(() => root.render(<Title words="Short again" />));
  expect(part().dataset.fit).toBe('0');
});

it('takes the room that the styles give each size', () => {
  document.head.insertAdjacentHTML('beforeend', '<style>h2 { max-height: 100px } h2[data-fit="3"] { max-height: 160px }</style>');
  heights = [500, 400, 300, 150, 120];
  function Styled() {
    return <h2 ref={useFitted<HTMLHeadingElement>('Long')}>Long</h2>;
  }
  act(() => root.render(<Styled />));
  expect(part().dataset.fit).toBe('3');
  document.head.innerHTML = '';
});

it('stops at the smallest size, where the rest is scrolled', () => {
  heights = [900, 800, 700, 600, 500];
  act(() => root.render(<Title words="Endless" />));
  expect(part().dataset.fit).toBe('4');
  expect(part().style.height).toBe('');
});

it('makes a field as high as its words, says so, and fits them again when the window changes', () => {
  heights = [140, 90, 80, 70, 60];
  act(() => root.render(<Line words="Two or three lines" />));
  expect([part().dataset.fit, part().style.height]).toEqual(['1', '90px']);
  expect(onFit).toHaveBeenLastCalledWith(part());
  heights = [60, 50, 40, 40, 40];
  act(() => void window.dispatchEvent(new Event('resize')));
  expect([part().dataset.fit, part().style.height]).toEqual(['0', '60px']);
});

it('fits them again when only the room for them changes, like by a card of a reminder that comes in', () => {
  const looks: (() => void)[] = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(look: () => void) { looks.push(look); }
    observe() {}
    disconnect() {}
  });
  heights = [90, 80, 70, 60, 50];
  act(() => root.render(<Line words="Two or three lines" />));
  expect(part().dataset.fit).toBe('0');
  part().style.maxHeight = '75px';
  act(() => looks.forEach((look) => look()));
  expect([part().dataset.fit, part().style.height]).toEqual(['2', '70px']);
  // It also hears of its own new height. That is no reason to begin again.
  onFit.mockClear();
  act(() => looks.forEach((look) => look()));
  expect(onFit).not.toHaveBeenCalled();
});
