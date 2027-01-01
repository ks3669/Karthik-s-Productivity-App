// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Still } from './Still';

let root: Root;
let page: HTMLElement;

/** jsdom lays nothing out, so each part says itself how high it is. They stand below each other, and the page is scrolled. */
function layOut() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const heightOf = (part: Element) => Number(part.getAttribute('data-h') ?? 0);
    let top = -page.scrollTop;
    for (const part of page.querySelectorAll('[data-h]')) {
      if (part === this) break;
      top += heightOf(part);
    }
    if (this === page) top = 0;
    return { top, bottom: top + heightOf(this) } as DOMRect;
  });
}
const draw = (when: number, above: number) => act(async () => root.render(
  <Still when={when}>
    <div className="finance-card" data-h={above} />
    <div className="finance-day"><div className="row" data-h={40} /><div className="row" data-h={40} /></div>
  </Still>
));

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  page = document.createElement('div');
  page.className = 'ws-stage-body';
  document.body.append(page);
  root = createRoot(page);
  layOut();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the first line that is seen where it is, when something above it gets higher', async () => {
  await draw(0, 300);
  page.scrollTop = 310;
  await draw(1, 320);
  expect(page.scrollTop).toBe(330);
});

it('does nothing when somebody pressed something, and nothing at the top of the page', async () => {
  await draw(0, 300);
  page.scrollTop = 310;
  await draw(0, 320);
  expect(page.scrollTop).toBe(310);
  page.scrollTop = 0;
  await draw(1, 500);
  expect(page.scrollTop).toBe(0);
});
