// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { listEvent, setActiveUserScopeId } from '../../core/storage/scope';
import { Said } from '../../core/ui/Said';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { ReminderAlertsProvider } from './components/ReminderAlertsContext';
import { RemindersPage } from './RemindersPage';

/** Wednesday December 30, 2026, noon. */
const NOW = new Date(2026, 11, 30, 12, 0);

const daily = (id: string, title: string, time: string | null = null): ReminderItem => ({
  id,
  title,
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  schedule: { date: '2026-12-29', time, repeat: 'daily' },
  subReminders: []
});

/** On Tuesdays and Thursdays. Its turn yesterday was missed, today it has none, and the next one is tomorrow. */
const twiceAWeek = (id: string, title: string, time: string): ReminderItem => ({
  ...daily(id, title),
  schedule: { date: '2026-12-29', time, repeat: 'weekly', weeklyDays: [2, 4] }
});

let host: HTMLDivElement;
let root: Root;

const pass = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const saved = (id: string) =>
  (JSON.parse(localStorage.getItem(STORAGE_KEYS.REMINDERS) ?? '[]') as ReminderItem[]).find((one) => one.id === id)!;
/** The window that is open, or the page when there is none. */
const inFront = () => document.querySelector('[role="dialog"]') ?? document.body;
const press = async (name: string | RegExp) => {
  const button = [...inFront().querySelectorAll('button')].find((one) => {
    const words = one.getAttribute('aria-label') ?? one.textContent ?? '';
    return typeof name === 'string' ? words === name : name.test(words);
  });
  if (!button) throw new Error(`Nothing called ${name} in: ${inFront().textContent}`);
  act(() => button.click());
  // A press right after new buttons came up does not count, so the next one waits until it does.
  await pass(500);
};
const open = async (...reminders: ReminderItem[]) => {
  localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  await act(async () => {
    root.render(
      <ReminderAlertsProvider onOpenReminders={() => {}}>
        <RemindersPage onLaunchPomodoro={() => {}} />
        {/* The frame of the app has this line. What was said in a window goes on in it. */}
        <Said />
      </ReminderAlertsProvider>
    );
  });
  await pass(500);
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  host = document.body.appendChild(document.createElement('div'));
  host.id = 'root';
  root = createRoot(host.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  act(() => theWord.clear());
  setActiveUserScopeId(null);
  host.remove();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('one that repeats, done in a window', () => {
  it('says in the quick sprint when it comes back, and brings it back there', async () => {
    await open(twiceAWeek('pills', 'Take pills', '08:00'), twiceAWeek('plants', 'Water the plants', '09:00'));
    await press('2 from earlier');
    await press('Do it now');
    expect(inFront().textContent).toContain('1 of 2');
    await press('Done');
    // The next one is up already, and the words are in its window, where they can be pressed.
    expect(inFront().textContent).toContain('2 of 2');
    expect(inFront().textContent).toContain('Done: Take pills');
    await press('Bring it back tomorrow');
    expect(saved('pills')).toMatchObject({ completed: false, schedule: { date: '2026-12-31', time: '08:00', repeat: 'weekly' } });
    expect(saved('plants').completed).toBe(false);
  });

  it('says it after two minutes as well', async () => {
    await open(daily('pills', 'Take pills'));
    await press('Start 2-minute ignition for: Take pills');
    expect(inFront().getAttribute('role')).toBe('dialog');
    await press('Done');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('Done: Take pills');
    await press('Bring it back tomorrow');
    expect(saved('pills')).toMatchObject({ completed: false, schedule: { date: '2026-12-31', repeat: 'daily' } });
  });
});

it('does not count what was taken back in the sprint', async () => {
  await open(twiceAWeek('pills', 'Take pills', '08:00'));
  await press('1 from earlier');
  await press('Do it now');
  await press('Done');
  expect(inFront().textContent).toContain('1 done');
  await press('Undo');
  expect(saved('pills')).toMatchObject({ completed: false, schedule: { date: '2026-12-29' } });
  expect(inFront().textContent).toContain('Nothing was changed');
});

describe('the second press of a double click around the line to add one', () => {
  const line = () => host.querySelector<HTMLInputElement>('input[aria-label="New primary reminder"]')!;
  /** Whether a press there takes the keyboard out of the line, or begins to mark words. */
  const counts = (at: Element, detail: number) => {
    let isDone = true;
    act(() => void (isDone = at.dispatchEvent(new MouseEvent('mousedown', { detail, bubbles: true, cancelable: true }))));
    return isDone;
  };

  it('leaves the keyboard where it is when nothing is there to press or to mark', async () => {
    await open();
    const top = host.querySelector('.rem-top')!;
    expect(counts(top, 2)).toBe(false);
    expect(counts(top, 1)).toBe(true);
  });

  it('still marks words and still presses', async () => {
    await open();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(line(), 'Return the parcel tomorrow 3pm');
      line().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await pass(500);
    const words = host.querySelector('.rem-top .understood')!;
    expect(words.textContent).toContain('Tomorrow');
    expect(counts(words, 2)).toBe(true);
    expect(counts(line(), 2)).toBe(true);
    expect(counts(host.querySelector('.rem-top button svg')!, 2)).toBe(true);
  });
});

describe('a step that is typed but not entered yet', () => {
  const field = () => host.querySelector<HTMLInputElement>('input[aria-label="New step"]');
  const steps = (id: string) => saved(id)?.subReminders.map(({ title }) => title);
  /** Opens the field below the first one and types, with the keyboard in it like a person has it. */
  const type = async (words: string) => {
    await press('Add a step to: Pack the suitcase');
    expect(document.activeElement).toBe(field());
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
      field()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const key = async (name: string, at: Element = document.activeElement!) => {
    act(() => void at.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
    await pass(500);
  };
  const click = async (at: Element) => {
    act(() => void at.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true })));
    await pass(500);
  };
  const begin = () => open(
    { ...daily('case', 'Pack the suitcase'), schedule: null },
    { ...daily('cat', 'Feed the cat'), schedule: null }
  );

  it.each<[string, () => Promise<void> | void]>([
    ['Enter', () => act(() => field()!.form!.requestSubmit())],
    ['the button next to it', () => click(field()!.form!.querySelector('button')!)],
    ['a press on an empty place', () => click(host.querySelector('.reminders')!)],
    ['a press on another reminder', () => press('Add a step to: Feed the cat')],
    ['a press into the line to add', () => click(host.querySelector('.reminder-composer input')!)],
    ['the calendar of the same reminder', () => press('Schedule reminder: Pack the suitcase')],
    ['a second press on "Add a step"', () => press('Add a step to: Pack the suitcase')],
    ['its own tick', () => click(host.querySelector('[aria-label^="Toggle reminder: Pack the suitcase"]')!)],
    ['another page', () => act(() => root.render(<p>Home</p>))],
    ['closing the tab', () => act(() => void window.dispatchEvent(new Event('pagehide')))],
    ['Escape that was meant for something else', () => key('Escape', document.body)]
  ])('is added once by %s', async (_, leave) => {
    await begin();
    await type('  Take the charger ');
    await leave();
    await pass(500);
    expect(steps('case')).toEqual(['Take the charger']);
    expect(steps('cat')).toEqual([]);
    // Nothing is left that a later press could add once more.
    await click(document.body);
    expect(steps('case')).toEqual(['Take the charger']);
  });

  it('is thrown away by Escape in the field, and the next time the field is empty', async () => {
    await begin();
    await type('Take the charger');
    await key('Escape');
    expect(field()).toBeNull();
    expect(steps('case')).toEqual([]);
    await press('Add a step to: Pack the suitcase');
    expect(field()!.value).toBe('');
    await click(document.body);
    expect(steps('case')).toEqual([]);
  });

  it('is thrown away by Escape on the button next to the field as well', async () => {
    await begin();
    await type('Take the charger');
    await key('Escape', field()!.form!.querySelector('button')!);
    expect(field()).toBeNull();
    expect(steps('case')).toEqual([]);
  });

  it('stays while Escape only closes the list of signs, as when somebody types Japanese', async () => {
    await begin();
    await type('かばん');
    act(() => void field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
    await pass(500);
    expect(field()!.value).toBe('かばん');
    expect(steps('case')).toEqual([]);
    await click(document.body);
    expect(steps('case')).toEqual(['かばん']);
  });

  it('adds nothing when there are only spaces', async () => {
    await begin();
    await type('   ');
    await click(document.body);
    expect(field()).toBeNull();
    expect(steps('case')).toEqual([]);
  });

  it('goes along when its reminder is deleted, and comes back with it', async () => {
    await begin();
    await type('Take the charger');
    await press('Delete reminder: Pack the suitcase');
    expect(saved('case')).toBeUndefined();
    await press('Undo');
    await pass(500);
    expect(steps('case')).toEqual(['Take the charger']);
  });

  it('stays in the field when the row is drawn in another place, as when another tab moves it', async () => {
    await begin();
    await type('Take the char');
    const moved = { ...saved('case'), schedule: { date: '2026-12-31', time: null, repeat: 'none' }, updatedAt: Date.now() };
    localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([moved, saved('cat')]));
    act(() => void window.dispatchEvent(new CustomEvent(listEvent(STORAGE_KEYS.REMINDERS), { detail: { external: true } })));
    await pass(500);
    expect(host.textContent).toContain('tomorrow');
    expect(field()!.value).toBe('Take the char');
    await click(document.body);
    expect(steps('case')).toEqual(['Take the char']);
  });

  it('never reaches the next account', async () => {
    await begin();
    await type('A word only for me');
    // It even has the same reminder, as an account has that took over what a guest wrote.
    const same = saved('case');
    await act(async () => {
      setActiveUserScopeId('somebody-else');
      await localStore.set(STORAGE_KEYS.REMINDERS, [same]);
      window.dispatchEvent(new CustomEvent(listEvent(STORAGE_KEYS.REMINDERS), { detail: { external: true } }));
    });
    await pass(500);
    expect(host.textContent).toContain('Pack the suitcase');
    expect(host.textContent).not.toContain('Feed the cat');
    await click(document.body);
    act(() => root.render(<p>Home</p>));
    await pass(500);
    expect(JSON.stringify({ ...localStorage })).not.toContain('A word only for me');
  });
});
