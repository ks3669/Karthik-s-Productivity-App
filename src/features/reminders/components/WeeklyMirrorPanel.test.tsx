// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import { buildWeeklyMirror } from '../../../domain/reminders/weeklyMirror';
import { WeeklyMirrorPanel } from './WeeklyMirrorPanel';

const NOW = new Date(2026, 11, 23, 9, 40).getTime();
const HOUR = 3_600_000;
const reminder = (title: string, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: null, ...more
});
const done = (title: string, moves = 0) => reminder(title, { completed: true, completedAt: NOW - HOUR, postponeCount: moves });
const moved = (title: string, times: number, hour: number, more = {}) =>
  reminder(title, { postponeCount: times, lastPostponedAt: new Date(2026, 11, 20, hour).getTime(), ...more });

const WEEK = [
  done('Water the plants'), done('Answer Lena'), done('Wash the car', 2),
  moved('Tidy the cellar', 3, 18, { category: 'home' }), moved('Call the insurance', 5, 19, { category: 'finance' }), reminder('Read')
];

let root: Root;
let box: HTMLElement;
let time: number;
const did = { onStartIgnition: vi.fn(), onShrink: vi.fn(), onLetGo: vi.fn(), onClose: vi.fn() };
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  time = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const show = (reminders: ReminderItem[], open = true) => {
  act(() => root.render(<WeeklyMirrorPanel open={open} stats={buildWeeklyMirror(reminders, NOW)} {...did} />));
  // Everything has been there long enough to be read.
  time += 1000;
};
const lines = () => [...box.querySelectorAll('li')].map((line) => line.querySelector('.row-line')!);
const words = (line: Element) => line.textContent!.replace(/\s+/g, ' ');
const press = (name: string) => {
  const button = [...box.querySelectorAll('button')].find((one) => name === (one.ariaLabel ?? one.textContent));
  if (!button) throw new Error(`No button "${name}"`);
  button.focus();
  act(() => button.click());
};

it('says every number of the week in kind words', () => {
  show(WEEK);
  expect(box.querySelector('section')!.getAttribute('aria-label')).toBe('Your week');
  const [firstTry, afterMoving, when, waiting] = lines().map(words);
  expect(firstTry).toBe('2done on the first try');
  expect(afterMoving).toBe('1moved first, then done');
  expect(when).toBe('Evenings (5–9 PM) are when you move things most');
  expect(waiting).toContain('2still waiting moved 3 times or more');
  expect(waiting).toContain('Call the insurance moved most often, 5 times so far');
  // Nothing here is a fault, and nothing here was decided by a model.
  expect(box.textContent).not.toMatch(/overdue|postpone|resched|stuck|late\b|fail/i);
  expect(box.querySelector('.ai, .ai-stars')).toBeNull();
});

it.each([
  [8, 'Mornings (before noon)'],
  [13, 'Afternoons (12–5 PM)'],
  [18, 'Evenings (5–9 PM)'],
  [23, 'Late nights (after 9 PM)']
])('names the time of day when most is moved: %i o’clock', (hour, name) => {
  show([moved('One', 1, hour), moved('Two', 1, hour)]);
  expect(words(lines()[2])).toBe(`${name} are when you move things most`);
});

it('keeps a number that is zero, but quietly, and leaves out a time it does not know', () => {
  show([moved('Tidy the cellar', 3, 18)]);
  expect(lines().map(words)).toEqual([
    '0done on the first try',
    '0moved first, then done',
    expect.stringMatching(/^1still waiting moved 3 times or moreTidy the cellar moved 3 times so far/)
  ]);
  const quiet = () => lines().map((line) => line.parentElement!.classList.contains('week-none'));
  expect(quiet()).toEqual([true, true, false]);
  show([done('Water the plants')]);
  expect(quiet()).toEqual([false, true, true]);
  expect(lines().map(words)).toEqual(['1done on the first try', '0moved first, then done', '0still waiting moved 3 times or more']);
  expect(box.querySelector('li:last-child .week-most, li:last-child button')).toBeNull();
});

it('has a friendly sentence while there is nothing to tell', () => {
  show([reminder('Read')]);
  expect(lines()).toHaveLength(0);
  expect(box.textContent).toContain('Once you have done or moved a few reminders, your week shows up here.');
  press('Close Your week');
  expect(did.onClose).toHaveBeenCalledOnce();
});

it('offers a small start for the one that was moved most, and says which step it would add', () => {
  show(WEEK);
  const insurance = WEEK[4];
  expect(box.textContent).toContain('A small start: Open the bill or account page');
  press('Start 2 minutes');
  expect(did.onStartIgnition).toHaveBeenCalledExactlyOnceWith(insurance);
  press('Add it as a step');
  expect(did.onShrink).toHaveBeenCalledExactlyOnceWith(insurance, 'Open the bill or account page');
  press('Let go');
  expect(did.onLetGo).toHaveBeenCalledExactlyOnceWith(insurance);
});

it('lets go of one with two quick presses, and never of the next one too', () => {
  show(WEEK);
  press('Let go');
  act(() => root.render(<WeeklyMirrorPanel open stats={buildWeeklyMirror(WEEK.filter((one) => one !== WEEK[4]), NOW)} {...did} />));
  expect(box.textContent).toContain('Tidy the cellar');
  // The keyboard is on the row, so a key that is held does not press the button again.
  expect(document.activeElement).toBe(lines().at(-1)!.parentElement);
  time += 200;
  press('Let go');
  expect(did.onLetGo).toHaveBeenCalledExactlyOnceWith(WEEK[4]);
  time += 200;
  press('Let go');
  expect(did.onLetGo).toHaveBeenLastCalledWith(WEEK[3]);
});

it('comes into sight when it is opened from far down in a list, and not when the page is drawn again', () => {
  const stage = document.body.appendChild(document.createElement('div'));
  stage.className = 'ws-stage-body';
  stage.append(box);
  const scrollTo = vi.fn();
  stage.scrollTo = scrollTo;
  stage.scrollTop = 900;
  show(WEEK);
  expect(scrollTo).not.toHaveBeenCalled();
  show(WEEK, false);
  show(WEEK);
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'smooth' });
  show([...WEEK, done('Sort the photos')]);
  expect(scrollTo).toHaveBeenCalledOnce();
  document.body.append(box);
  stage.remove();
});

it.each([[524, 2], [0, 1]])('goes on when the page stopped on the way up: at %i it is moved %i times', (stoppedAt, times) => {
  vi.useFakeTimers();
  const stage = document.body.appendChild(document.createElement('div'));
  stage.className = 'ws-stage-body';
  stage.append(box);
  stage.scrollTop = 900;
  const scrollTo = vi.fn(() => { stage.scrollTop = stoppedAt; });
  stage.scrollTo = scrollTo as typeof stage.scrollTo;
  show(WEEK, false);
  show(WEEK);
  vi.advanceTimersByTime(1000);
  expect(scrollTo).toHaveBeenCalledTimes(times);
  vi.useRealTimers();
  document.body.append(box);
  stage.remove();
});

it('is not on the page while it is closed', () => {
  show(WEEK, false);
  expect(box.querySelector('section, button, li')).toBeNull();
});
