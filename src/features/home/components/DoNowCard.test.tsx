// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';

/** A stand-in for this device's storage. Nothing leaves this file. */
const fake = vi.hoisted(() => ({
  saved: new Map<string, unknown>(),
  failReads: false,
  /** While set, a read waits for it: storage that is still loading. */
  loading: null as Promise<void> | null
}));

vi.mock('../../../core/storage/localStore', () => ({
  localStore: {
    async get(key: string, fallback: unknown) {
      if (fake.loading) await fake.loading;
      if (fake.failReads) throw new Error('storage is not available');
      return fake.saved.has(key) ? structuredClone(fake.saved.get(key)) : fallback;
    }
  }
}));

import { useDailyBriefing } from '../../../core/ai/useDailyBriefing';
import { consumePendingSprint } from '../../../core/bridge/playgroundBridge';
import { announceWorkspace, setActiveUserScopeId } from '../../../core/storage/scope';
import type { DoNowSuggestion } from '../../../domain/reminders/doNow';
import { DoNowCard } from './DoNowCard';
import { rememberNotToday } from './notToday';

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
/** Wednesday December 23, 2026. */
const at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 23, hour, minute, second);

const PLANTS: DoNowSuggestion = {
  key: 'late:plants',
  kind: 'late',
  title: 'Water the plants',
  detail: 'Overdue · yesterday',
  ids: ['plants'],
  missed: false
};
const MEETING: DoNowSuggestion = {
  key: 'late:meeting',
  kind: 'late',
  title: 'Team meeting',
  detail: 'Overdue · today at 8:00 AM',
  ids: ['meeting'],
  missed: true
};
const CALLS: DoNowSuggestion = {
  key: 'batch:ctx:calls',
  kind: 'batch',
  title: '3 Quick Calls',
  detail: 'Call the dentist, Call mom back, Call the plumber',
  ids: ['c1', 'c2', 'c3'],
  missed: false
};
const REPORT: DoNowSuggestion = {
  key: 'next:report',
  kind: 'next',
  title: 'Write the report',
  detail: 'Next up today at 3:00 PM',
  ids: ['report'],
  missed: false
};
const ALL = [PLANTS, MEETING, CALLS, REPORT];

const onOpenService = vi.fn();
const prefetchService = vi.fn();
let root: Root | null = null;

/** Draws the card with these offers. Called again, it hands the same card new ones. */
async function show(suggestions: readonly DoNowSuggestion[], day = TODAY) {
  if (!root) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root!.render(
      <DoNowCard
        suggestions={suggestions}
        day={day}
        prefetchService={prefetchService}
        onOpenService={onOpenService}
      />
    );
  });
}

/** Leaves Home: the card is taken down, as when another page opens. */
async function leave() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}

/** Time passes with the page awake: the clock and the page's timers move together. */
async function passTime(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Long enough after a change for a press to count as meant for what is on screen now. */
const settle = () => passTime(350);

/** A text box somewhere else on the page, with the keyboard in it. */
function typeElsewhere() {
  const box = document.createElement('input');
  document.body.appendChild(box);
  box.focus();
  return box;
}

const card = () => document.querySelector('.do-now-card');
const title = () => document.querySelector('.do-now-title')?.textContent ?? null;
const detail = () => document.querySelector('.do-now-detail')?.textContent ?? null;
const buttons = () => Array.from(document.querySelectorAll('.do-now-card button')).map((b) => b.textContent);
const shield = () => document.querySelector('.do-now-shield');
const button = (name: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('.do-now-card button')).find(
    (b) => b.textContent === name
  ) ?? null;

async function press(name: string) {
  const target = button(name);
  if (!target) throw new Error(`There is no "${name}" button on the card`);
  await act(async () => target.click());
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.setSystemTime(at(10, 15));
  fake.saved.clear();
  fake.failReads = false;
  fake.loading = null;
  onOpenService.mockClear();
  prefetchService.mockClear();
  rememberNotToday(null);
  consumePendingSprint();
  setActiveUserScopeId(null);
});

afterEach(async () => {
  await leave();
  setActiveUserScopeId(null);
  vi.useRealTimers();
});

describe('the "Do this now" card on Home', () => {
  it('offers the most pressing thing with its three buttons', async () => {
    await show(ALL);

    expect(card()?.getAttribute('aria-label')).toBe('Do this now');
    expect(title()).toBe('Water the plants');
    expect(detail()).toBe('Overdue · yesterday');
    expect(document.querySelector('.do-now-detail')?.classList.contains('is-late')).toBe(true);
    expect(buttons()).toEqual(['Start 2 minutes', 'Pick another', 'Not today']);
  });

  it('marks only an overdue task as late', async () => {
    await show([REPORT, CALLS]);
    expect(detail()).toBe('Next up today at 3:00 PM');
    expect(document.querySelector('.do-now-detail')?.classList.contains('is-late')).toBe(false);
  });

  it('is not there when nothing is worth offering', async () => {
    await show([]);
    expect(card()).toBeNull();
    expect(document.querySelectorAll('button').length).toBe(0);
    // Nothing came or went, so no press is held back either.
    expect(shield()).toBeNull();
  });

  it('goes through the offers in order with "Pick another", and starts over after the last', async () => {
    await show(ALL);
    const seen = [title()];
    for (let i = 0; i < 4; i += 1) {
      await settle();
      await press('Pick another');
      seen.push(title());
    }
    expect(seen).toEqual(['Water the plants', 'Team meeting', '3 Quick Calls', 'Write the report', 'Water the plants']);
  });

  it('has no "Pick another" when there is only one thing to offer', async () => {
    await show([CALLS]);
    expect(buttons()).toEqual(['Start 2 minutes', 'Not today']);
  });

  it('never offers "Start 2 minutes" for a missed meeting: it offers "Done or move it"', async () => {
    await show([MEETING, PLANTS]);
    expect(title()).toBe('Team meeting');
    expect(buttons()).toEqual(['Done or move it', 'Pick another', 'Not today']);

    await settle();
    await press('Pick another');
    expect(buttons()).toEqual(['Start 2 minutes', 'Pick another', 'Not today']);
  });

  it('starts the one task on the Reminders page', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');

    expect(onOpenService).toHaveBeenCalledTimes(1);
    expect(onOpenService).toHaveBeenCalledWith('reminder');
    expect(consumePendingSprint()).toEqual(['plants']);
  });

  it('starts every task of a batch, in order', async () => {
    await show([CALLS, REPORT]);
    await settle();
    await press('Start 2 minutes');

    expect(onOpenService).toHaveBeenCalledWith('reminder');
    expect(consumePendingSprint()).toEqual(['c1', 'c2', 'c3']);
  });

  it('hands a missed meeting to the Reminders page too, which asks about it', async () => {
    await show([MEETING]);
    await settle();
    await press('Done or move it');

    expect(onOpenService).toHaveBeenCalledWith('reminder');
    expect(consumePendingSprint()).toEqual(['meeting']);
  });

  it('starts what "Pick another" chose, not what was shown first', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await settle();
    await press('Pick another');
    await settle();
    await press('Start 2 minutes');

    expect(consumePendingSprint()).toEqual(['c1', 'c2', 'c3']);
  });

  it('changes nothing in the tasks and asks for nothing until a button is pressed', async () => {
    await show(ALL);
    await settle();
    expect(onOpenService).not.toHaveBeenCalled();
    expect(consumePendingSprint()).toBeNull();
  });

  it('loads the Reminders page early when the main button is pointed at or reached by keyboard', async () => {
    await show(ALL);
    const main = button('Start 2 minutes')!;
    expect(prefetchService).not.toHaveBeenCalled();

    await act(async () => {
      main.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(prefetchService).toHaveBeenLastCalledWith('reminder');

    prefetchService.mockClear();
    await act(async () => main.focus());
    expect(prefetchService).toHaveBeenLastCalledWith('reminder');
  });

  it('says which task the main button is for', async () => {
    await show(ALL);
    const main = button('Start 2 minutes')!;
    const described = document.getElementById(main.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('Water the plants');
  });
});

describe('a double tap on the "Do this now" card', () => {
  it('moves on by one with "Pick another", not by two', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await press('Pick another');
    expect(title()).toBe('Team meeting');

    // The same holds a moment later, just short of the wait.
    await passTime(349);
    await press('Pick another');
    expect(title()).toBe('Team meeting');

    await passTime(1);
    await press('Pick another');
    expect(title()).toBe('3 Quick Calls');
  });

  it('does not start or hide what "Pick another" has only just brought up', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');

    // The buttons are where they were, but they now stand for another task.
    await press('Done or move it');
    await press('Not today');
    expect(onOpenService).not.toHaveBeenCalled();
    expect(consumePendingSprint()).toBeNull();
    expect(title()).toBe('Team meeting');

    await settle();
    await press('Done or move it');
    expect(consumePendingSprint()).toEqual(['meeting']);
  });

  it('holds back a press on a card that has only just come up', async () => {
    await show(ALL);
    await press('Start 2 minutes');
    await press('Pick another');
    await press('Not today');
    expect(onOpenService).not.toHaveBeenCalled();
    expect(title()).toBe('Water the plants');

    await settle();
    await press('Start 2 minutes');
    expect(onOpenService).toHaveBeenCalledTimes(1);
  });

  it('holds back a press when fresh data changes what the card offers', async () => {
    await show([REPORT, CALLS]);
    await settle();

    // The meeting's time passes: the card now offers something else under the same finger.
    await show([MEETING, REPORT, CALLS]);
    expect(title()).toBe('Team meeting');
    await press('Done or move it');
    expect(onOpenService).not.toHaveBeenCalled();

    await settle();
    await press('Done or move it');
    expect(consumePendingSprint()).toEqual(['meeting']);
  });

  it('does not hold back a press when fresh data leaves the card as it was', async () => {
    await show(ALL);
    await settle();

    await show([...ALL]);
    expect(shield()).toBeNull();
    await press('Start 2 minutes');
    expect(onOpenService).toHaveBeenCalledTimes(1);
  });

  it('covers the page for a moment whenever the card comes, changes or goes', async () => {
    // Comes: the rest of Home moves down.
    await show(ALL);
    expect(shield()).not.toBeNull();
    await passTime(349);
    expect(shield()).not.toBeNull();
    await passTime(1);
    expect(shield()).toBeNull();

    // Changes.
    await press('Pick another');
    expect(shield()).not.toBeNull();
    await settle();
    expect(shield()).toBeNull();

    // Goes: the rest of Home moves up, to where "Not today" was.
    await press('Not today');
    expect(card()).toBeNull();
    expect(shield()).not.toBeNull();
    await settle();
    expect(shield()).toBeNull();
  });

  it('keeps the page covered for the whole wait when the card changes twice in a row', async () => {
    await show([REPORT]);
    await passTime(200);
    await show([MEETING, REPORT]);
    await passTime(200);
    // 400 ms after the first change, but only 200 ms after the second.
    expect(shield()).not.toBeNull();
    await passTime(150);
    expect(shield()).toBeNull();
  });

  it('covers the part of the page it is given, and only that', async () => {
    // Home hands over itself: everything that moves when the card comes or goes.
    const home = document.createElement('section');
    const bar = document.createElement('nav');
    document.body.append(bar, home);
    const container = document.createElement('div');
    home.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <DoNowCard
          suggestions={ALL}
          day={TODAY}
          pageArea={home}
          prefetchService={prefetchService}
          onOpenService={onOpenService}
        />
      );
    });

    expect(shield()?.parentElement).toBe(home);
    expect(bar.contains(shield())).toBe(false);
    await settle();
    expect(shield()).toBeNull();
    expect(home.contains(card())).toBe(true);
  });

  it('lifts the cover in development mode too, where every effect is run twice when the card is first drawn', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <StrictMode>
          <DoNowCard suggestions={ALL} day={TODAY} prefetchService={prefetchService} onOpenService={onOpenService} />
        </StrictMode>
      );
    });
    expect(shield()).not.toBeNull();
    await passTime(349);
    expect(shield()).not.toBeNull();
    await passTime(1);
    expect(shield()).toBeNull();

    // And the card works from there on.
    await press('Pick another');
    expect(title()).toBe('Team meeting');
    expect(shield()).not.toBeNull();
    await settle();
    expect(shield()).toBeNull();
    await leave();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cannot be seen or reached by a screen reader, and takes no keyboard focus', async () => {
    await show(ALL);
    expect(shield()?.getAttribute('aria-hidden')).toBe('true');
    expect(shield()?.textContent).toBe('');
    expect(shield()?.hasAttribute('tabindex')).toBe(false);
  });

  it('starts once when "Start 2 minutes" is pressed twice', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    await press('Start 2 minutes');

    // Both presses ask for the same task. The page was already on its way there.
    expect(onOpenService.mock.calls).toEqual([['reminder'], ['reminder']]);
    expect(consumePendingSprint()).toEqual(['plants']);
    expect(consumePendingSprint()).toBeNull();
  });

  it('does not leave the buttons dead when the device clock is set back', async () => {
    await show(ALL);
    vi.setSystemTime(at(9, 0));
    await press('Pick another');
    expect(title()).toBe('Team meeting');
  });

  it('stops its clock when Home is left', async () => {
    await show(ALL);
    expect(vi.getTimerCount()).toBe(1);
    await leave();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('"Not today" on the "Do this now" card', () => {
  it('takes the card away, and starts nothing', async () => {
    await show(ALL);
    await settle();
    await press('Not today');

    expect(card()).toBeNull();
    expect(onOpenService).not.toHaveBeenCalled();
    expect(consumePendingSprint()).toBeNull();
  });

  it('keeps it away after a visit to another page', async () => {
    await show(ALL);
    await settle();
    await press('Not today');
    await leave();

    await show(ALL);
    expect(card()).toBeNull();
    // Nothing came or went this time.
    expect(shield()).toBeNull();
  });

  it('keeps it away when the tasks change later that day', async () => {
    await show(ALL);
    await settle();
    await press('Not today');

    await show([MEETING]);
    await show([REPORT, CALLS]);
    expect(card()).toBeNull();
  });

  it('brings it back the next day, starting again with the most pressing task', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await settle();
    await press('Not today');
    expect(card()).toBeNull();

    await show(ALL, TOMORROW);
    expect(title()).toBe('Water the plants');
    expect(buttons()).toEqual(['Start 2 minutes', 'Pick another', 'Not today']);
  });

  it('holds for the account it was pressed in, not for another one', async () => {
    setActiveUserScopeId('account-a');
    await show(ALL);
    await settle();
    await press('Not today');
    expect(card()).toBeNull();
    await leave();

    setActiveUserScopeId('account-b');
    await show(ALL);
    expect(title()).toBe('Water the plants');
    await leave();

    setActiveUserScopeId(null);
    await show(ALL);
    expect(title()).toBe('Water the plants');
    await leave();

    setActiveUserScopeId('account-a');
    await show(ALL);
    expect(card()).toBeNull();
  });

  it('tells the keyboard and a screen reader where the card went', async () => {
    await show(ALL);
    await settle();
    button('Not today')!.focus();
    await press('Not today');

    const note = document.activeElement as HTMLElement;
    expect(note.textContent).toBe('“Do this now” is hidden for today.');
    // It can be read, but Tab does not stop on it again.
    expect(note.getAttribute('tabindex')).toBe('-1');
    expect(note.classList.contains('sr-only')).toBe(true);
  });

  it('leaves the keyboard where it is when Home reads its data again', async () => {
    await show(ALL);
    await settle();
    await press('Not today');
    const box = typeElsewhere();

    // Home has no summary for a moment (another tab saved something), then has it again.
    await show([], '');
    expect(document.activeElement).toBe(box);
    await show(ALL);
    expect(document.activeElement).toBe(box);
    expect(card()).toBeNull();

    // And again, for as long as Home stays open.
    await show([], '');
    await show(ALL);
    expect(document.activeElement).toBe(box);
    expect(card()).toBeNull();
  });

  it('keeps the line under the keyboard while Home reads its data again', async () => {
    await show(ALL);
    await settle();
    button('Not today')!.focus();
    await press('Not today');
    const note = document.activeElement as HTMLElement;
    expect(note.textContent).toBe('“Do this now” is hidden for today.');

    // If the line were taken away for that moment, the keyboard would be left with nothing.
    await show([], '');
    expect(note.isConnected).toBe(true);
    expect(document.activeElement).toBe(note);
    await show(ALL);
    expect(note.isConnected).toBe(true);
    expect(document.activeElement).toBe(note);
  });

  it('moves the keyboard to the line on the press only, not when the line comes back by itself', async () => {
    setActiveUserScopeId('account-a');
    await show(ALL);
    await settle();
    await press('Not today');
    const box = typeElsewhere();

    // Another account takes over while Home stays open. The line was about the first account.
    setActiveUserScopeId('account-b');
    await show([], '');
    expect(document.body.textContent).not.toContain('hidden for today');
    await show(ALL);
    expect(title()).toBe('Water the plants');
    expect(document.body.textContent).not.toContain('hidden for today');

    // The first account is back. Its card is still hidden for today and the line says so
    // again, but nobody pressed anything: the keyboard stays where it is.
    setActiveUserScopeId('account-a');
    await show([], '');
    await show(ALL);
    expect(card()).toBeNull();
    expect(document.body.textContent).toContain('hidden for today');
    expect(document.activeElement).toBe(box);
  });

  it('never shows the line next to a card that is up', async () => {
    await show(ALL);
    await settle();
    await press('Not today');
    expect(document.body.textContent).toContain('hidden for today');

    // Offers with no day to go with them: the card cannot tell that it is still the same day.
    await show(ALL, '');
    expect(title()).toBe('Water the plants');
    expect(document.body.textContent).not.toContain('hidden for today');
  });

  it('takes the line away the next day, also when there is nothing to offer then', async () => {
    await show(ALL);
    await settle();
    await press('Not today');
    expect(document.body.textContent).toContain('hidden for today');

    // Home stayed open over midnight, and the new day has nothing worth offering.
    await show([], TOMORROW);
    expect(card()).toBeNull();
    expect(document.body.textContent).not.toContain('hidden for today');
  });

  it('says nothing about it on a later visit, or the next day', async () => {
    await show(ALL);
    await settle();
    await press('Not today');
    expect(document.body.textContent).toContain('hidden for today');

    await show(ALL, TOMORROW);
    expect(document.body.textContent).not.toContain('hidden for today');

    await leave();
    rememberNotToday({ scope: null, day: TODAY });
    await show(ALL);
    expect(card()).toBeNull();
    expect(document.body.textContent).toBe('');
  });
});

describe('what the "Do this now" card keeps showing as the tasks change', () => {
  it('stays on what "Pick another" chose while that is still on offer', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await settle();
    await press('Pick another');
    expect(title()).toBe('3 Quick Calls');
    await settle();

    // A new overdue task arrives ahead of it, and another one leaves.
    const fresh: DoNowSuggestion = { ...PLANTS, key: 'late:bins', title: 'Take out the bins', ids: ['bins'] };
    await show([fresh, PLANTS, CALLS, REPORT]);
    expect(title()).toBe('3 Quick Calls');
    // Nothing moved under the finger, so no press is held back.
    expect(shield()).toBeNull();

    await press('Pick another');
    expect(title()).toBe('Write the report');
  });

  it('goes back to the most pressing one when what was chosen is no longer on offer', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await settle();
    await press('Pick another');
    expect(title()).toBe('3 Quick Calls');

    await show([PLANTS, MEETING, REPORT]);
    expect(title()).toBe('Water the plants');
  });

  it('forgets what "Pick another" chose when the day changes', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await settle();
    await press('Pick another');
    expect(title()).toBe('3 Quick Calls');

    await show(ALL, TOMORROW);
    expect(title()).toBe('Water the plants');
  });

  it('shows the new details of the same offer without holding anything back', async () => {
    await show([CALLS]);
    await settle();

    await show([{ ...CALLS, title: '4 Quick Calls', ids: ['c1', 'c2', 'c3', 'c4'] }]);
    expect(title()).toBe('4 Quick Calls');
    expect(shield()).toBeNull();
    await press('Start 2 minutes');
    expect(consumePendingSprint()).toEqual(['c1', 'c2', 'c3', 'c4']);
  });

  it('goes away by itself when the last offer is gone, and comes back with a new one', async () => {
    await show([REPORT]);
    await settle();

    await show([]);
    expect(card()).toBeNull();
    expect(shield()).not.toBeNull();
    await settle();

    await show([CALLS]);
    expect(title()).toBe('3 Quick Calls');
  });
});

describe('the "Do this now" card with what is really saved', () => {
  function one(title: string, date: string | null, time: string | null = null) {
    return {
      id: title,
      title,
      tag: 'General',
      completed: false,
      subReminders: [],
      schedule: date === null && time === null ? null : { date, time, repeat: 'none' }
    };
  }

  function saveReminders(reminders: unknown[]) {
    fake.saved.set(STORAGE_KEYS.REMINDERS, reminders);
  }

  /** The two lines of Home that feed the card. */
  function CardOnHome() {
    const { briefing, doNow } = useDailyBriefing();
    return (
      <DoNowCard
        suggestions={doNow}
        day={briefing?.dateKey ?? ''}
        prefetchService={prefetchService}
        onOpenService={onOpenService}
      />
    );
  }

  async function openHome() {
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<CardOnHome />);
    });
    await passTime(0);
  }

  async function announce(target: EventTarget, name: string) {
    await act(async () => {
      target.dispatchEvent(new Event(name));
    });
    await passTime(0);
  }

  it('offers an overdue task first, then the batch, then the next task, then the other overdue task', async () => {
    saveReminders([
      one('Write the report', TODAY, '15:00'),
      one('Call the dentist', null),
      one('Call mom back', null),
      one('Call the plumber', null),
      one('Team meeting', TODAY, '08:00'),
      one('Water the plants', '2026-12-22')
    ]);
    await openHome();

    const seen: Array<[string | null, string | null, string | null]> = [];
    for (let i = 0; i < 4; i += 1) {
      seen.push([title(), detail(), buttons()[0]]);
      await settle();
      await press('Pick another');
    }
    expect(seen).toEqual([
      ['Water the plants', 'Overdue · yesterday', 'Start 2 minutes'],
      ['3 Quick Calls', 'Call the dentist, Call mom back, Call the plumber', 'Start 2 minutes'],
      ['Write the report', 'Next up today at 3:00 PM', 'Start 2 minutes'],
      ['Team meeting', 'Overdue · today at 8:00 AM', 'Done or move it']
    ]);
    expect(title()).toBe('Water the plants');
  });

  it('starts the tasks it names', async () => {
    saveReminders([one('Call the dentist', null), one('Call mom back', null), one('Buy milk', null)]);
    await openHome();
    expect(title()).toBe('2 Quick Calls');

    await settle();
    await press('Start 2 minutes');
    expect(consumePendingSprint()).toEqual(['Call the dentist', 'Call mom back']);
  });

  it('is not there when no task is overdue, due today or part of a batch', async () => {
    saveReminders([one('Buy milk', null), one('Dentist', TOMORROW, '14:30')]);
    await openHome();
    expect(card()).toBeNull();
  });

  it('is not there when nothing is saved at all', async () => {
    saveReminders([]);
    await openHome();
    expect(card()).toBeNull();
  });

  it('turns the next task into a missed one by itself, the minute after its time', async () => {
    saveReminders([one('Team meeting', TODAY, '10:30')]);
    await openHome();
    expect([title(), detail(), buttons()]).toEqual([
      'Team meeting',
      'Next up today at 10:30 AM',
      ['Start 2 minutes', 'Not today']
    ]);

    await passTime(16 * 60_000);
    expect([title(), detail(), buttons()]).toEqual([
      'Team meeting',
      'Overdue · today at 10:30 AM',
      ['Done or move it', 'Not today']
    ]);
  });

  it('does not offer "Start 2 minutes" for a missed time with no day, and shows the next thing instead', async () => {
    // A time but no day, tagged Today: its time has passed, but a quick sprint would start the timer.
    saveReminders([
      { ...one('Morning pages', null, '08:00'), tag: 'Today' },
      one('Write the report', TODAY, '15:00')
    ]);
    await openHome();
    expect([title(), detail(), buttons()]).toEqual([
      'Write the report',
      'Next up today at 3:00 PM',
      ['Start 2 minutes', 'Not today']
    ]);
  });

  it('leaves the keyboard alone after "Not today" when the same account is told to read its data again', async () => {
    saveReminders([one('Water the plants', '2026-12-22'), one('Write the report', TODAY, '15:00')]);
    await openHome();
    await settle();
    await press('Not today');
    expect(card()).toBeNull();
    const box = typeElsewhere();

    // What a save in another tab or a cloud download sends: the same account, read again.
    for (let times = 0; times < 2; times += 1) {
      await act(async () => announceWorkspace(null));
      await passTime(600);
      expect(document.activeElement).toBe(box);
      expect(card()).toBeNull();
    }
  });

  it('drops a task that was just ticked', async () => {
    saveReminders([one('Water the plants', '2026-12-22'), one('Write the report', TODAY, '15:00')]);
    await openHome();
    expect(title()).toBe('Water the plants');

    saveReminders([{ ...one('Water the plants', '2026-12-22'), completed: true }, one('Write the report', TODAY, '15:00')]);
    await announce(window, 'playground:reminders-updated');
    await passTime(2_000);
    expect(title()).toBe('Write the report');
  });

  it('is cleared at once when another account takes over, and shows that account its own', async () => {
    saveReminders([one('Water the plants', '2026-12-22')]);
    await openHome();
    expect(title()).toBe('Water the plants');

    // The other account's tasks take a moment to load. The card must not wait for them.
    let loaded = () => {};
    fake.loading = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    saveReminders([one('Pay the rent', TODAY)]);
    await act(async () => {
      setActiveUserScopeId('account-b');
    });
    expect(card()).toBeNull();

    fake.loading = null;
    await act(async () => loaded());
    await passTime(0);
    expect([title(), detail()]).toEqual(['Pay the rent', 'Due today']);
  });

  it('is not there when storage cannot be read', async () => {
    fake.failReads = true;
    saveReminders([one('Water the plants', '2026-12-22')]);
    await openHome();
    expect(card()).toBeNull();
  });

  it('goes away when storage stops answering, rather than offer tasks it can no longer vouch for', async () => {
    saveReminders([one('Water the plants', '2026-12-22')]);
    await openHome();
    expect(title()).toBe('Water the plants');

    fake.failReads = true;
    await announce(window, 'playground:reminders-updated');
    await passTime(2_000);
    expect(card()).toBeNull();
  });

  it('starts a new day at midnight: "Not today" is over, and yesterday is overdue', async () => {
    vi.setSystemTime(at(23, 59, 30));
    saveReminders([one('Write the report', TODAY)]);
    await openHome();
    expect([title(), detail()]).toEqual(['Write the report', 'Due today']);

    await settle();
    await press('Not today');
    expect(card()).toBeNull();

    await passTime(40_000);
    expect([title(), detail()]).toEqual(['Write the report', 'Overdue · yesterday']);
  });
});
