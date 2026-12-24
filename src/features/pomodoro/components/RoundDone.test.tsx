// @vitest-environment jsdom
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appendFocusLogToNotes } from '../../../core/bridge/playgroundBridge';
import { Said } from '../../../core/ui/Said';
import { usePomodoroContext } from '../PomodoroContext';
import { RoundDone } from './RoundDone';

vi.mock('../../../core/bridge/playgroundBridge', () => ({ appendFocusLogToNotes: vi.fn() }));
vi.mock('../PomodoroContext', () => ({ usePomodoroContext: vi.fn() }));
const log = vi.mocked(appendFocusLogToNotes);

let host: HTMLElement;
let root: Root;
const openNotes = vi.fn();

/** The page with its main button, and a round that is over. */
function Page() {
  const [round, setRound] = useState<{ taskLabel: string; minutes: number } | null>({ taskLabel: 'Write the report', minutes: 25 });
  const start = useRef<HTMLButtonElement>(null);
  vi.mocked(usePomodoroContext).mockReturnValue({
    lastCompletedSprint: round,
    clearLastCompletedSprint: () => setRound(null)
  } as ReturnType<typeof usePomodoroContext>);
  return (
    <>
      <button ref={start}>Start</button>
      <RoundDone onOpenNotes={openNotes} onKeyboardFree={() => start.current?.focus()} />
      <Said />
    </>
  );
}
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((el) => el.textContent === name || el.getAttribute('aria-label') === name);
const press = (name: string) => act(async () => button(name)!.click());
const isAsked = () => host.querySelector('.timer-done') !== null;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  log.mockReset().mockResolvedValue('the-log');
  openNotes.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<Page />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('writes the round into the focus log, says so and offers the way to it', async () => {
  expect(host.textContent).toContain('Round done. Keep it in your focus log?');
  await press('Save to Notes');
  expect(log).toHaveBeenCalledExactlyOnceWith('Write the report', 25);
  expect(isAsked()).toBe(false);
  expect(host.textContent).toContain('Saved in your Daily Focus Log');
  await press('Open Notes');
  expect(openNotes).toHaveBeenCalledOnce();
});

it('goes away without writing anything', async () => {
  await press('Dismiss focus log prompt');
  expect(isAsked()).toBe(false);
  expect(log).not.toHaveBeenCalled();
});

it('writes one line for a double press', async () => {
  let saved = (_: string) => {};
  log.mockReturnValue(new Promise((resolve) => (saved = resolve)));
  await press('Save to Notes');
  await press('Save to Notes');
  await act(async () => saved('the-log'));
  expect(log).toHaveBeenCalledOnce();
  expect(isAsked()).toBe(false);
});

it('keeps the question when it could not be saved, so that nothing is lost', async () => {
  log.mockRejectedValueOnce(new Error('The storage is full'));
  await press('Save to Notes');
  expect(isAsked()).toBe(true);
  expect(host.textContent).toContain('That was not saved. The question is still here');
  await press('Save to Notes');
  expect(isAsked()).toBe(false);
  expect(log).toHaveBeenCalledTimes(2);
});

it('gives the keyboard to the main button, but takes it from nobody', async () => {
  button('Save to Notes')!.focus();
  await press('Save to Notes');
  expect(document.activeElement).toBe(button('Start'));

  await act(async () => root.render(<Page key="next" />));
  (document.activeElement as HTMLElement).blur();
  await press('Dismiss focus log prompt');
  expect(document.activeElement).toBe(document.body);
});
