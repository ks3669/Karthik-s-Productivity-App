// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DejaVuMatch } from '../../core/search/similarity';
import type { ReminderCategory } from '../../domain/reminders/types';
import { SuggestionLine } from './SuggestionLine';
import { useDejaVuMatches } from './memory/useDejaVuMatches';
import { useSmartSchedule, type SmartScheduleState } from './useSmartSchedule';

vi.mock('./useSmartSchedule', () => ({ useSmartSchedule: vi.fn() }));
vi.mock('./memory/useDejaVuMatches', () => ({ useDejaVuMatches: vi.fn() }));

const reminder = (itemId: string, title: string, score: number, meta = {}): DejaVuMatch =>
  ({ kind: 'reminder', itemId, title, score, meta: { completed: false, postponeCount: 0, ...meta } });
const TAXES = reminder('r-open', 'File taxes', 0.86);
const INVOICE = reminder('r-invoice', 'Send the invoice', 0.7, { postponeCount: 2 });
const DONE = reminder('r-done', 'Old tax return', 0.8, { completed: true });
const NOTE: DejaVuMatch = { kind: 'note', itemId: 'n-tax', title: 'Tax checklist', score: 0.78 };

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let props: ComponentProps<typeof SuggestionLine>;

const show = (next: Partial<typeof props> = {}) => {
  props = { ...props, ...next };
  act(() => root.render(<SuggestionLine {...props} />));
};
/** What the two models on this device say about the words. */
const say = (matches: DejaVuMatch[], category: ReminderCategory | null = null, more: Partial<SmartScheduleState> = {}, answered = true) => {
  vi.mocked(useDejaVuMatches).mockReturnValue({ matches, answered });
  vi.mocked(useSmartSchedule).mockReturnValue({
    status: category ? 'ready' : 'unsure',
    suggestion: category && { source: 'local-ml', schedule: null, displayLabel: null, category, dayType: null, confidence: 0.9 },
    isGuessing: false,
    downloadProgress: 0,
    canEnable: false,
    enableModel: vi.fn(),
    ...more
  });
};
const words = () => host.querySelector('.notice-text')?.textContent ?? '';
/** What has the pink stars. */
const starred = () => [...host.querySelectorAll('.ai')].map((one) => one.textContent);
const buttons = () => [...host.querySelectorAll('button')].map((button) => button.ariaLabel ?? button.textContent);
const press = (name: string) =>
  act(() => [...host.querySelectorAll('button')].find((button) => (button.ariaLabel ?? button.textContent) === name)!.click());
const close = () => press('Dismiss suggestion');
/** Long enough that the next press is not the second half of a double click. */
const look = () => act(() => { vi.advanceTimersByTime(400); });
const isOpen = () => host.querySelector('.unfold')!.classList.contains('is-on');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  host = document.createElement('div');
  root = createRoot(host);
  props = {
    title: 'Download 1099 form', reminders: [], schedule: null, category: null,
    onTakeCategory: vi.fn(), onDismissCategory: vi.fn(), onShowCategory: vi.fn(),
    onOpenNote: vi.fn(), onLinkNote: vi.fn(), onAddAsStep: vi.fn()
  };
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('offers one thing at a time, and the next one only after that one was closed', () => {
  say([TAXES, DONE, NOTE, INVOICE], 'finance');
  show();
  // The close ones can save a double. One that is hardly alike or finished waits behind the category.
  const all = ['Similar task: File taxes', 'Related note: Tax checklist', 'Finance might fit', 'Done before: Old tax return', 'Similar task: Send the invoice · moved a few times'];
  const pink = ['Similar task:', 'Related note:', 'Finance', 'Done before:', 'Similar task:'];
  all.forEach((one, at) => {
    expect(words()).toBe(one);
    expect(starred()).toEqual([pink[at]]);
    close();
    look();
  });
  expect(words()).toBe('');
  expect(props.onDismissCategory).toHaveBeenCalledExactlyOnceWith('finance');
});

it('says that one was moved often, and never how often', () => {
  const said = [1, 2, 7].map((postponeCount) => {
    say([reminder(`r-${postponeCount}`, 'Send the invoice', 0.8, { postponeCount })]);
    show();
    return words();
  });
  const often = 'Similar task: Send the invoice · moved a few times';
  expect(said).toEqual(['Similar task: Send the invoice', often, often]);
});

it('adds the words as a step only to an open one', () => {
  say([TAXES, DONE]);
  show();
  expect(buttons()).toEqual(['Add as a step', 'Dismiss suggestion']);
  press('Add as a step');
  expect(props.onAddAsStep).toHaveBeenCalledExactlyOnceWith('r-open', 'File taxes');

  look();
  close();
  expect(words()).toBe('Done before: Old tax return');
  expect(buttons()).toEqual(['Dismiss suggestion']);

  show({ title: '', onAddAsStep: undefined });
  show({ title: 'Download 1099' });
  expect(words()).toBe('Similar task: File taxes');
  expect(buttons()).toEqual(['Dismiss suggestion']);
});

it('links or opens a note, and does not offer one that is linked already', () => {
  say([NOTE], 'finance');
  show();
  expect(buttons()).toEqual(['Link', 'Open', 'Dismiss suggestion']);
  press('Open');
  expect(props.onOpenNote).toHaveBeenCalledExactlyOnceWith('n-tax');
  look();
  press('Link');
  expect(props.onLinkNote).toHaveBeenCalledExactlyOnceWith({ noteId: 'n-tax', noteTitle: 'Tax checklist' });
  show({ linkedNoteId: 'n-tax' });
  expect(words()).toBe('Finance might fit');
});

it('takes a double click for one answer, although the next offer stands in the same place', () => {
  say([INVOICE], 'finance');
  show();
  press('Apply');
  show({ category: 'finance' });
  expect(words()).toContain('Send the invoice');
  press('Add as a step');
  close();
  expect(props.onAddAsStep).not.toHaveBeenCalled();
  expect(words()).toContain('Send the invoice');
  look();
  press('Add as a step');
  expect(props.onAddAsStep).toHaveBeenCalledTimes(1);
});

it('keeps closed what was closed until this reminder is added', () => {
  say([TAXES], 'finance');
  show();
  close();
  look();
  close();
  show({ title: 'Download 1099 form again' });
  expect(words()).toBe('');
  show({ title: '' });
  show({ title: 'Download the 1099 form' });
  expect(words()).toBe('Similar task: File taxes');
});

it('waits a moment for the similar ones, but not forever', () => {
  say([], 'finance', {}, false);
  show();
  expect(words()).toBe('');
  say([TAXES], 'finance');
  show();
  expect(words()).toBe('Similar task: File taxes');

  say([], 'finance', {}, false);
  show({ title: 'Download the other form' });
  expect(words()).toBe('');
  act(() => { vi.advanceTimersByTime(800); });
  expect(words()).toBe('Finance might fit');
  // Somebody reads this now, so a late one does not take its place.
  say([TAXES], 'finance');
  show();
  expect(words()).toBe('Finance might fit');
});

it('waits a moment for the category as well, before it shows something less helpful', () => {
  say([DONE], null, { isGuessing: true });
  show();
  expect(words()).toBe('');
  say([DONE], 'finance');
  show();
  expect(words()).toBe('Finance might fit');
  look();
  press('Dismiss suggestion');
  expect(words()).toBe('Done before: Old tax return');

  // A close one comes first anyway, so nobody waits for that.
  say([TAXES], null, { isGuessing: true });
  show({ title: 'Download the other form' });
  expect(words()).toBe('Similar task: File taxes');

  say([DONE], null, { isGuessing: true });
  show({ title: 'Download a third form' });
  expect(words()).toBe('');
  act(() => { vi.advanceTimersByTime(800); });
  expect(words()).toBe('Done before: Old tax return');
});

it('tells which category can be seen, so that nothing is learned from one that never was', () => {
  const seen = () => vi.mocked(props.onShowCategory!).mock.lastCall?.[0];
  say([TAXES], 'finance');
  show();
  expect(seen()).toBeNull();
  close();
  expect(seen()).toBe('finance');
  look();
  close();
  expect(seen()).toBeNull();
});

it('holds its place while somebody writes on, and gives it back after the last answer', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(54);
  const room = () => host.querySelector<HTMLElement>('.unfold > div > div')?.style.minHeight;
  say([]);
  show();
  expect(isOpen()).toBe(false);
  say([], 'finance');
  show();
  expect([isOpen(), room()]).toEqual([true, '']);
  // The next letter: nothing is known about the new words yet, and the page below stays where it is.
  say([]);
  show({ title: 'Download 1099 forms' });
  expect([words(), isOpen(), room()]).toEqual(['', true, '54px']);
  // What comes next takes the room it needs, not the room of the last one.
  say([], 'work');
  show();
  expect([words(), room()]).toEqual(['Work might fit', '']);
  show({ title: '' });
  expect(isOpen()).toBe(false);

  say([], 'finance');
  show({ title: 'Download 1099 form' });
  press('Apply');
  show({ category: 'finance' });
  expect([words(), isOpen()]).toEqual(['', false]);
  // Other words may bring something new.
  say([], 'work');
  show({ title: 'Download 1099 form for Sam' });
  expect([words(), isOpen()]).toEqual(['Work might fit', true]);
});

it('cuts a very long name, and shows all of it near the mouse', () => {
  const name = 'Ask the landlord about the heating, the broken window in the kitchen and the new lock for the front door';
  say([reminder('r-long', name, 0.9)]);
  show();
  expect(words()).toBe('Similar task: Ask the landlord about the heating, the broken window in the kitchen and the new…');
  expect(host.querySelector('.notice-text span[title]')?.getAttribute('title')).toBe(name);
});

it('says quietly that this kind of thing is often moved', () => {
  say([], 'finance');
  show({ getCategoryHint: () => 'Often moved (Finance) · start small' });
  expect(words()).toBe('Finance might fit · Often moved (Finance) · start small');
  expect(host.querySelector('.ai')?.textContent).toBe('Finance');
  expect(host.querySelector('.count')?.getAttribute('title')).toBe('Often moved (Finance) · start small');
});

it('can be turned on, says how far it is, and can be tried again', () => {
  const enableModel = vi.fn();
  say([], null, { status: 'needs-opt-in', canEnable: true, enableModel });
  show();
  expect(words()).toBe('Smart categories run privately on your device');
  press('Enable smart categories (26 MB)');
  expect(enableModel).toHaveBeenCalledTimes(1);
  say([], null, { status: 'downloading', downloadProgress: 45 });
  show();
  expect([words(), starred()]).toEqual(['Downloading smart categories… 45%', []]);
  // Between the download and the first answer nothing is said, but the place stays open for it.
  say([], null, { status: 'idle' });
  show();
  expect([words(), isOpen()]).toEqual(['', true]);
  say([], null, { status: 'downloading', downloadProgress: 99 });
  show();
  expect(words()).toBe('Almost ready…');
  say([], null, { status: 'model-error', enableModel });
  show();
  expect([words(), starred()]).toEqual(['Smart categories couldn’t load.', []]);
  look();
  press('Retry');
  expect(enableModel).toHaveBeenCalledTimes(2);
});

it('also offers it for words with a day, which are understood without a model', () => {
  say([], null, { status: 'ready', canEnable: true });
  show({ title: 'Pay rent tomorrow' });
  expect(buttons()).toEqual(['Enable smart categories (26 MB)', 'Dismiss suggestion']);
});

it('is not put up anew, and read out, with every letter', () => {
  say([], null, { status: 'needs-opt-in', canEnable: true });
  show({ title: 'Water the' });
  const offer = host.querySelector('.notice-text');
  expect(offer).not.toBeNull();
  show({ title: 'Water the c' });
  show({ title: 'Water the cactus' });
  expect(host.querySelector('.notice-text')).toBe(offer);
});
