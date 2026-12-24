// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettlingList } from './SettlingList';

/** What can stand in a row: a circle to tick, or a row that can hold the keyboard itself. */
type Kind = 'circle' | 'itself' | 'title only';

let root: Root;
let box: HTMLElement;

const rowOf = (id: string, kind: Kind, tool: string) => (
  <div key={id} className="row" data-row={id} tabIndex={kind === 'itself' ? -1 : undefined}>
    <span role="button" tabIndex={0} aria-label={`title ${id}`} />
    {kind === 'circle' && <button className="tick" aria-label={`circle ${id}`} />}
    <button key={tool} aria-label={`${tool} ${id}`} />
  </div>
);
const show = (rows: ReactNode[], order: string) =>
  act(async () => root.render(<SettlingList order={order}>{rows}</SettlingList>));
/** Draws rows named by letters. `tools` says what the button in a row is called, when it is not "delete". */
const draw = (ids: string, kind: Kind, tools: Record<string, string> = {}) =>
  show([...ids].map((id) => rowOf(id, kind, tools[id] ?? 'delete')), ids);
const focus = (label: string) => box.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.focus();
const keyboard = () => {
  const on = document.activeElement as HTMLElement;
  return on.getAttribute('aria-label') ?? (on.dataset.row ? `row ${on.dataset.row}` : on.tagName);
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // There is no layout and no movement in these tests, so both are made up. With them a row that has
  // gone stands in the list once more, as its own fading picture.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  Element.prototype.animate = () => ({}) as Animation;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 300, height: 40 } as DOMRect);
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a list that closes up', () => {
  it('can be a list with a name for a screen reader', async () => {
    await act(async () =>
      root.render(
        <SettlingList order="a" className="notes-list" role="list" aria-label="Saved notes">
          <div className="row" role="listitem" />
        </SettlingList>
      )
    );
    const list = box.querySelector('[role="list"]')!;
    expect(list.className).toBe('rows notes-list');
    expect(list.getAttribute('aria-label')).toBe('Saved notes');
    expect(list.querySelector('[role="listitem"]')).not.toBeNull();
  });

  it.each([
    ['its circle', 'circle', 'circle b'],
    ['the row itself, when it has no circle and can hold it', 'itself', 'row b'],
    ['its title, when there is nothing else', 'title only', 'title b']
  ] as const)('gives the keyboard of a deleted row to the next one: to %s', async (_, kind, place) => {
    await draw('abc', kind);
    focus('delete a');
    await draw('bc', kind);
    expect(box.querySelectorAll('.ghost')).toHaveLength(1);
    expect(keyboard()).toBe(place);
  });

  it('gives it to the one above when the last row was deleted', async () => {
    await draw('abc', 'circle');
    focus('delete c');
    await draw('ab', 'circle');
    expect(keyboard()).toBe('circle b');
  });

  it('leaves it with a row that moved, also when the pressed button is another one now', async () => {
    await draw('abc', 'itself');
    focus('delete c');
    await draw('cab', 'itself');
    expect(keyboard()).toBe('delete c');

    await draw('cab', 'itself', { b: 'pin' });
    focus('pin b');
    await draw('bca', 'itself', { b: 'unpin' });
    expect(keyboard()).toBe('row b');
  });

  it('leaves it alone when a heading has gone, because what was pressed there shows something else now', async () => {
    const heading = <div key="heading" className="grp"><button aria-label="Show only these" /></div>;
    await show([heading, rowOf('a', 'circle', 'delete')], 'heading,a');
    focus('Show only these');
    await draw('a', 'circle');
    expect(document.activeElement).toBe(document.body);
  });

  it('takes it from nowhere else', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    await draw('abc', 'circle');
    field.focus();
    await draw('bc', 'circle');
    expect(document.activeElement).toBe(field);
  });
});
