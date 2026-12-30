// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { LeafPlaces } from '../../core/ui/LeafPlaces';
import { leaveLeaves, openLeaves } from '../../core/ui/leaves';
import { HeaderSlotProvider } from '../../core/ui/PageHeader';
import { Said } from '../../core/ui/Said';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { ReminderAlertsProvider } from './components/ReminderAlertsContext';
import { RemindersPage } from './RemindersPage';

/** Wednesday December 30, 2026, noon. */
const NOW = new Date(2026, 11, 30, 12, 0);
const one = (title: string, date: string | null, time: string | null = null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title, title, tag: 'General', completed: false, createdAt: 1, updatedAt: 1, subReminders: [],
  schedule: date ? { date, time, repeat: 'none' } : null, ...more
});
const SOME = [one('Dentist', '2026-12-30', '14:00'), one('Print', '2026-12-31', '09:00'), one('Passport', null)];

let host: HTMLDivElement;
let root: Root;
let isPhone = false;
const onShow = vi.fn();
const pass = (ms = 60) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.REMINDERS) ?? '[]') as ReminderItem[];
const nameOf = (part: Element) => part.getAttribute('aria-label') ?? part.textContent!.trim();
const find = (name: string | RegExp, place: ParentNode = document) =>
  [...place.querySelectorAll<HTMLElement>('button, [role="button"], input')].find((part) => (typeof name === 'string' ? nameOf(part) === name : name.test(nameOf(part))));
const press = async (part: Element | undefined | null) => {
  if (!part) throw new Error(`Nothing to press in: ${document.body.textContent}`);
  act(() => (part as HTMLElement).click());
  await pass();
};
const line = () => document.querySelector<HTMLInputElement>('.reminder-composer input[type="text"], .reminder-composer > input');
const write = async (words: string, field = line()!) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, words);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await pass();
};
const key = async (name: string, on: Element) => {
  await act(async () => void on.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
  await pass();
};

/** Enter in the line. The test browser does not send a form by itself. */
const enter = async () => {
  await act(async () => line()!.form!.requestSubmit());
  await pass(500);
};

function Frame({ isCalendar }: { isCalendar: boolean }) {
  return (
    <ReminderAlertsProvider onOpenReminders={() => {}}>
      <HeaderSlotProvider value={document.getElementById('bar')}>
        <RemindersPage isCalendar={isCalendar} onShow={onShow} onLaunchPomodoro={() => {}} />
        <LeafPlaces page={isCalendar ? 'Calendar' : 'Reminders'} />
        <Said />
      </HeaderSlotProvider>
    </ReminderAlertsProvider>
  );
}
const open = async (reminders: ReminderItem[] = SOME, isCalendar = true) => {
  localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  await act(async () => root.render(<Frame isCalendar={isCalendar} />));
  await pass(500);
};

beforeEach(() => {
  isPhone = false;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: isPhone && query.includes('max-width: 700px'), media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  onShow.mockClear();
  document.body.innerHTML = '<header id="bar"></header>';
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await pass(500);
  act(leaveLeaves);
  act(() => root.unmount());
  act(() => theWord.clear());
  setActiveUserScopeId(null);
  document.body.innerHTML = '';
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the calendar on its own page', () => {
  it('has the month, today, and one button to add something, and the line only when somebody wants it', async () => {
    await open();
    expect([document.querySelector('.page-title')?.textContent, document.title]).toEqual(['December 2026', 'Calendar · Productivity Hub']);
    expect(document.querySelector('.cal-card h2')?.textContent).toBe('Today');
    expect(line()).toBeNull();
    const add = find('Add a reminder', document.getElementById('bar')!)!;
    expect(add.getAttribute('aria-expanded')).toBe('false');
    await press(add);
    expect([document.activeElement === line(), add.getAttribute('aria-expanded')]).toEqual([true, 'true']);
    await press(add);
    expect(line()).toBeNull();
  });

  it('adds to the day that is looked at, and to today when that one is over', async () => {
    await open();
    const add = async (words: string) => {
      await press(find('Add a reminder'));
      await write(words);
      await enter();
      const { title, schedule } = saved().find((each) => words.startsWith(each.title))!;
      return [title, schedule?.date, schedule?.time, line()];
    };
    expect(await add('Buy milk')).toEqual(['Buy milk', '2026-12-30', null, null]);
    await press(document.querySelector('[data-day="2027-01-01"] .cal-num'));
    expect(await add('Swim 8am')).toEqual(['Swim', '2027-01-01', '08:00', null]);
    // The words win over the day that is open.
    expect(await add('Call Sam tomorrow')).toEqual(['Call Sam', '2026-12-31', null, null]);
    await press(document.querySelector('[data-day="2026-12-21"] .cal-num'));
    expect(await add('Rest')).toEqual(['Rest', '2026-12-30', null, null]);
    expect(find('Add something')).toBeUndefined();
  });

  it('begins one for the day of the card with its own button, and for no day under "Any day"', async () => {
    await open();
    await press(find(/^Any day, 1 without/));
    await press(find('Add something'));
    await write('Fix the shelf');
    await enter();
    expect(saved().find(({ title }) => title === 'Fix the shelf')!.schedule?.date ?? null).toBeNull();
  });

  it('keeps words that were typed when the line closes, and gives the keyboard back', async () => {
    await open();
    const add = find('Add a reminder')!;
    add.focus();
    await press(add);
    await write('Half a thought');
    await key('Escape', line()!);
    expect([line(), document.activeElement]).toEqual([null, add]);
    await press(add);
    expect(line()!.value).toBe('Half a thought');
  });

  it('opens a reminder on its own from its day and from the card, and ticks it in the card', async () => {
    await open();
    await press(document.querySelector('[data-day="2026-12-31"] .cal-ev'));
    expect(openLeaves().map(({ key: name }) => name)).toEqual(['reminder:Print']);
    act(leaveLeaves);
    await press(document.querySelector('.cal-card .row-title'));
    expect(openLeaves().map(({ key: name }) => name)).toEqual(['reminder:Dentist']);
    act(leaveLeaves);
    await press(find('Toggle reminder: Dentist'));
    expect(saved()[0].completed).toBe(true);
    // The way back stays for a moment where it was pressed. Then it is only there to look back.
    expect(document.querySelector('.cal-card .row')?.textContent).toContain('Dentist');
    await pass(7000);
    expect([...document.querySelectorAll('.cal-card .cal-part')].map((name) => name.textContent)).toEqual(['Done']);
    expect(document.querySelector('[data-day="2026-12-30"] .cal-ev.is-done')?.textContent).toContain('Dentist');
  });

  it('has the filters, the search and everything of the menu, as the list does', async () => {
    await open();
    await press(find('More', document.getElementById('bar')!));
    const menu = [...document.querySelectorAll('#bar .menu-item')].map((item) => item.textContent!.trim());
    for (const words of ['Alerts on', 'Test alert', 'Filter and sort', 'Your week', 'Recycle Bin']) expect(menu.some((item) => item.includes(words)), words).toBe(true);
    await press(find(/^Filter and sort/));
    expect(document.querySelector('.filter-line, .rem-filters, [aria-label="Filter reminders"]') ?? find(/^Today/)).toBeTruthy();
    await write('dent', document.querySelector<HTMLInputElement>('input[type="search"]')!);
    expect(document.querySelector('.cal-found h2')?.textContent).toBe('1 task found');
    await write('zebra', document.querySelector<HTMLInputElement>('input[type="search"]')!);
    expect(document.querySelector('.cal-found h2')?.textContent).toBe('Nothing found');
    await press(find('Add it'));
    await pass(500);
    expect(saved().some(({ title }) => title === 'zebra')).toBe(true);
  });

  it('asks nothing about what is late. That waits on the list', async () => {
    const late = [one('Old bill', '2026-12-28'), one('Dentist', '2026-12-30', '14:00')];
    await open(late);
    expect(find(/from earlier/)).toBeUndefined();
    expect(document.querySelector('.cal-card')?.textContent).toContain('From before');
    await act(async () => root.render(<Frame isCalendar={false} />));
    await pass(500);
    expect(find(/from earlier/)).toBeDefined();
  });

  it('leads from the list to the calendar and back with the signs that were always there', async () => {
    await open(SOME, false);
    await press(find(/calendar/i));
    expect(onShow).toHaveBeenLastCalledWith('calendar');
  });
});

describe('on a phone', () => {
  it('adds something on the page of a day, right there, and the same button closes the line again', async () => {
    isPhone = true;
    await open();
    await press(document.querySelector('[data-day="2026-12-31"]'));
    const page = document.querySelector('.leaf-place.is-top')!;
    const add = find('Add something', page)!;
    await press(add);
    expect([page.contains(line()), add.getAttribute('aria-expanded')]).toEqual([true, 'true']);
    await press(add);
    expect(line()).toBeNull();
    await press(add);
    await write('Pack the bags');
    await enter();
    expect(saved().find(({ title }) => title === 'Pack the bags')?.schedule?.date).toBe('2026-12-31');
    expect(page.textContent).toContain('Pack the bags');
  });
});
