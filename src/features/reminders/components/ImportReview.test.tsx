// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImportReview } from './ImportReview';

type Props = ComponentProps<typeof ImportReview>;
type Item = Props['items'][number];

const NOW = new Date(2026, 11, 23, 9, 40);
const find = (title: string, more: Partial<Item> = {}): Item => ({
  id: title, title, date: null, time: null, tag: 'General', sourceSubject: '', reason: '', ...more
});
const INVOICE = find('Pay the invoice', {
  date: '2026-12-29', time: '09:00', tag: 'Urgent', sourceSubject: 'Invoice 118', reason: 'Due on December 29'
});
const FINDS = [INVOICE, find('Meet Lena', { date: '2026-12-24', time: '17:00' }), find('Return the books', { tag: 'Today' })];

let root: Root;
let box: HTMLElement;
const say = vi.fn();
const did = {
  onEdit: vi.fn(),
  onAdd: vi.fn(async () => {}),
  onAddAll: vi.fn(async () => {}),
  onDismiss: vi.fn(async () => {}),
  onDismissAll: vi.fn(async () => {})
};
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

const show = (items: Item[] = FINDS) => act(() => root.render(<ImportReview items={items} now={NOW} say={say} {...did} />));
const buttons = () => [...box.querySelectorAll('button')].map((one) => one.ariaLabel ?? one.textContent);
const press = async (name: string) => {
  const button = [...box.querySelectorAll('button')].find((one) => name === (one.ariaLabel ?? one.textContent));
  if (!button) throw new Error(`No button "${name}"`);
  await act(async () => button.click());
};
const field = (name: string) => box.querySelector<HTMLInputElement>(`.unfold.is-on [aria-label="${name}"]`)!;
const change = (name: string, value: string) =>
  act(() => {
    const one = field(name);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(one), 'value')!.set!.call(one, value);
    one.dispatchEvent(new Event(one.matches('select') ? 'change' : 'input', { bubbles: true }));
  });
const settled = () => act(() => vi.advanceTimersByTime(400));

it('says what was found, when it would be, and why', () => {
  show();
  const rows = [...box.querySelectorAll('[role="listitem"] .row-words')].map((row) => row.textContent);
  expect(rows).toEqual([
    'Pay the invoice Tuesday, 9:00 AMUrgentAdd“Invoice 118” · Due on December 29',
    'Meet Lena tomorrow, 5:00 PMAdd',
    'Return the books any dayTodayAdd'
  ]);
  expect(box.querySelector('.grp')!.textContent).toBe('From your emailFound earlier, 3 to reviewAdd allDismiss all');
  // An earlier version found them, and none of the models that are in the app now.
  expect(box.querySelector('.ai, .ai-stars')).toBeNull();
});

it('adds one, and says for when', async () => {
  show();
  await press('Add reminder: Pay the invoice');
  expect(did.onAdd.mock.calls).toEqual([['Pay the invoice']]);
  expect(say.mock.calls).toEqual([['Added for Tuesday, 9:00 AM']]);
});

it('takes the second press of a double click for the same answer, also when the next one moved up', async () => {
  show();
  await press('Add reminder: Pay the invoice');
  show(FINDS.slice(1));
  act(() => vi.advanceTimersByTime(300));
  await press('Add reminder: Meet Lena');
  await press('Dismiss all');
  expect(did.onAdd).toHaveBeenCalledTimes(1);
  expect(did.onDismissAll).not.toHaveBeenCalled();
  settled();
  await press('Add reminder: Meet Lena');
  expect(did.onAdd).toHaveBeenLastCalledWith('Meet Lena');
});

it('knows the second press of a double click also on a machine that is slow', async () => {
  show();
  await press('Add reminder: Pay the invoice');
  show(FINDS.slice(1));
  settled();
  for (const name of ['Add reminder: Meet Lena', 'Dismiss: Meet Lena']) {
    await act(async () => void box.querySelector(`[aria-label="${name}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
  }
  expect([did.onAdd.mock.calls, did.onDismiss.mock.calls]).toEqual([[['Pay the invoice']], []]);
});

it('waits with the next answer until the last one is saved', async () => {
  let saved = () => {};
  did.onAdd.mockImplementationOnce(() => new Promise<void>((resolve) => (saved = resolve)));
  show();
  await press('Add reminder: Pay the invoice');
  settled();
  await press('Dismiss: Meet Lena');
  expect(did.onDismiss).not.toHaveBeenCalled();
  await act(async () => saved());
  settled();
  await press('Dismiss: Meet Lena');
  expect(did.onDismiss.mock.calls).toEqual([['Meet Lena']]);
  expect(say).toHaveBeenLastCalledWith('Dismissed: Meet Lena');
});

it('says so when nothing becomes of one without a title', async () => {
  show([find('  ', { id: 'empty' })]);
  expect(box.querySelector('.row-title')!.textContent).toBe('No title');
  await press('Add reminder: No title');
  expect(did.onAdd.mock.calls).toEqual([['empty']]);
  expect(say.mock.calls).toEqual([['It had no title, so nothing was added']]);
});

it('says so when it could not be saved', async () => {
  did.onAdd.mockImplementationOnce(async () => {
    throw new Error('full');
  });
  show();
  await press('Add reminder: Pay the invoice');
  expect(say).toHaveBeenLastCalledWith('That could not be saved');
});

it('answers all at once, as soon as there are several', async () => {
  show([INVOICE]);
  expect(buttons()).toEqual([
    'Add reminder: Pay the invoice', 'Change it before adding: Pay the invoice', 'Dismiss: Pay the invoice', 'More for: Pay the invoice'
  ]);
  show();
  await press('Add all');
  expect(did.onAddAll).toHaveBeenCalledTimes(1);
  expect(say).toHaveBeenLastCalledWith('Added all 3');
  settled();
  show([...FINDS, find('', { id: 'empty' })]);
  await press('Add all');
  expect(say).toHaveBeenLastCalledWith('Added 3 of 4');
  settled();
  await press('Dismiss all');
  expect(did.onDismissAll).toHaveBeenCalledTimes(1);
  expect(say).toHaveBeenLastCalledWith('Dismissed all 4');
});

it('changes one at a time in place, and every change counts at once', async () => {
  show();
  await press('Change it before adding: Pay the invoice');
  expect(document.activeElement).toBe(field('Title'));
  expect(field('Title').maxLength).toBe(120);
  expect(['Title', 'Date', 'Time', 'Tag'].map((name) => field(name).value)).toEqual([
    'Pay the invoice', '2026-12-29', '09:00', 'Urgent'
  ]);
  change('Title', 'Pay the plumber');
  change('Date', '2026-12-30');
  change('Date', '');
  change('Time', '');
  change('Tag', 'General');
  // All that is written is passed on each time, so a slow save of the letter before can not take anything back.
  const saved = { title: 'Pay the plumber', date: '2026-12-29' as string | null, time: '09:00' as string | null, tag: 'Urgent' };
  expect(did.onEdit.mock.calls.map(([id, all]) => [id, all])).toEqual([
    ['Pay the invoice', saved],
    ['Pay the invoice', { ...saved, date: '2026-12-30' }],
    ['Pay the invoice', { ...saved, date: null }],
    ['Pay the invoice', { ...saved, date: null, time: null }],
    ['Pay the invoice', { ...saved, date: null, time: null, tag: 'General' }]
  ]);
  expect(field('Title').value).toBe('Pay the plumber');
  await press('Change it before adding: Meet Lena');
  expect(box.querySelectorAll('.unfold.is-on')).toHaveLength(1);
  expect(field('Title').value).toBe('Meet Lena');
});

it.each(['Done', 'Enter', 'Escape', 'Change it'])('closes the fields again with %s', async (how) => {
  show();
  await press('Change it before adding: Meet Lena');
  if (how === 'Done') await press('Done');
  if (how === 'Change it') await press('Change it before adding: Meet Lena');
  if (how === 'Enter') act(() => box.querySelector('form')!.requestSubmit());
  if (how === 'Escape') act(() => field('Date').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(box.querySelector('.unfold.is-on')).toBeNull();
  expect(did.onAdd).not.toHaveBeenCalled();
});
