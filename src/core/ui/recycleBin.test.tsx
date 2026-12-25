// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecycleBinPanel } from './RecycleBinPanel';
import { TrashNoticeBanner } from './TrashNoticeBanner';

let host: HTMLElement;
let root: Root;
const putBack = vi.fn();
const deleteForGood = vi.fn();
const button = (name: string, within: ParentNode = host) =>
  [...within.querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') ?? el.textContent) === name);
const press = (el: Element | undefined) => act(async () => (el as HTMLElement).click());
const row = (title: string) => [...host.querySelectorAll('.recycle-item')].find((el) => el.textContent?.includes(title))!;
const words = (title: string) => row(title).querySelector('.trash-meta')?.textContent;

const show = (items: Array<{ id: string; title: string; deletedAt: number }>, pending: string[] = []) =>
  act(async () =>
    root.render(
      <RecycleBinPanel
        service="notes"
        items={items}
        pendingIds={new Set(pending)}
        renderPreview={(item, deletedAt) => <><div className="trash-title">{item.title}</div><div className="trash-meta">{deletedAt}</div></>}
        onRestore={putBack}
        onDeletePermanently={deleteForGood}
        onBack={() => {}}
      />
    )
  );
const at = (...day: [number, number, number, number, number]) => new Date(...day).getTime();
const garden = { id: 'garden', title: 'Garden', deletedAt: at(2026, 11, 23, 7, 40) };
const soup = { id: 'soup', title: 'Soup', deletedAt: at(2026, 11, 22, 18, 5) };

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 9, 40), toFake: ['Date'] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says in plain words when it was deleted', async () => {
  await show([garden, soup, { id: 'old', title: 'Old', deletedAt: at(2026, 11, 11, 8, 0) }, { id: 'older', title: 'Ancient', deletedAt: at(2025, 1, 3, 8, 0) }]);
  expect(['Garden', 'Soup', 'Old', 'Ancient'].map(words)).toEqual([
    'deleted today, 7:40 AM', 'deleted yesterday, 6:05 PM', 'deleted Dec 11', 'deleted Feb 3, 2025'
  ]);
});

it('puts back with one press', async () => {
  await show([garden, soup]);
  await press(button('Put it back: Soup'));
  expect(putBack.mock.calls).toEqual([['soup']]);
  expect(deleteForGood).not.toHaveBeenCalled();
});

it('asks before something is gone for good, in the row it is about', async () => {
  await show([garden, soup]);
  await press(button('Delete permanently: Garden'));
  expect(deleteForGood).not.toHaveBeenCalled();
  expect(row('Garden').textContent).toContain('This cannot be undone.');
  expect(row('Soup').textContent).not.toContain('This cannot be undone.');

  await press(button('Keep it'));
  expect(button('Keep it')).toBeUndefined();
  expect(deleteForGood).not.toHaveBeenCalled();

  await press(button('Delete permanently: Garden'));
  await press(button('Delete permanently'));
  expect(deleteForGood.mock.calls).toEqual([['garden']]);
});

it('keeps the place of the keyboard: in the bin, and on the next line when one is gone', async () => {
  const pressWithKeyboard = async (name: string) => {
    button(name)!.focus();
    await press(button(name));
  };
  await show([garden, soup]);
  expect(document.activeElement).toBe(host.querySelector('.bin'));

  await pressWithKeyboard('Put it back: Garden');
  await show([soup]);
  expect(document.activeElement).toBe(row('Soup'));

  await press(button('Delete permanently: Soup'));
  await pressWithKeyboard('Delete permanently');
  await show([]);
  expect(document.activeElement).toBe(host.querySelector('.bin'));
});

it('leaves the keyboard alone when it is somewhere else by then', async () => {
  await show([garden, soup]);
  await press(button('Put it back: Garden'));
  button('Delete permanently: Soup')!.focus();
  await show([soup]);
  expect(document.activeElement).toBe(button('Delete permanently: Soup'));
});

it('Escape takes the question away, and nothing can be pressed twice', async () => {
  await show([garden]);
  await press(button('Delete permanently: Garden'));
  await act(async () => row('Garden').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(button('Keep it')).toBeUndefined();

  await press(button('Delete permanently: Garden'));
  await show([garden], ['garden']);
  expect(button('Deleting…')?.disabled).toBe(true);
  expect(button('Put it back: Garden')?.disabled).toBe(true);
});

it('offers to keep it first when it was just put back on another device', async () => {
  const notice = { type: 'warning' as const, itemId: 'soup', title: 'Soup', canForceDelete: true, message: 'Keep it, or delete it everywhere?' };
  const keep = vi.fn();
  await act(async () => root.render(<TrashNoticeBanner notice={notice} onDismiss={keep} onForceDelete={deleteForGood} />));
  expect([...host.querySelectorAll('button')].map((el) => el.getAttribute('aria-label') ?? el.textContent))
    .toEqual(['Keep it', 'Delete everywhere', 'Dismiss notice']);
  await press(button('Keep it'));
  expect(keep).toHaveBeenCalledOnce();
  expect(deleteForGood).not.toHaveBeenCalled();
  await press(button('Delete everywhere'));
  expect(deleteForGood.mock.calls).toEqual([['soup']]);
});
