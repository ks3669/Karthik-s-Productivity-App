// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { ClearGuestWorkspace, DataGroup } from './DataGroup';

const app = vi.hoisted(() => ({
  user: null as { id: string } | null,
  sync: { state: 'synced' } as { state: string; lastError?: string },
  removed: [] as string[],
  reload: vi.fn<(uid: string, how: object) => Promise<void>>(),
  runExport: vi.fn<(scope: string, format: string) => Promise<{ name: string; missing: string[] }>>(),
  say: vi.fn()
}));
vi.mock('../../core/auth/AuthContext', () => ({
  useAuth: () => ({ status: app.user ? 'authenticated' : 'guest', user: app.user })
}));
vi.mock('../../core/storage/localStore', () => ({
  localStore: { remove: async (key: string) => void app.removed.push(key) },
  syncUserWorkspaceNow: app.reload,
  getSyncStatus: () => app.sync
}));
vi.mock('../../core/export/runExport', () => ({ runExport: app.runExport }));
vi.mock('../../core/ui/useSay', () => ({ useSay: () => app.say }));

const JSON_FILE = { name: 'productivity-hub-2026-12-23.json', missing: [] };
let host: HTMLElement;
let root: Root;
const show = (what: React.ReactNode) => act(async () => root.render(what));
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((one) => (one.getAttribute('aria-label') ?? one.textContent) === name)!;
const press = (name: string) =>
  act(async () => {
    button(name).focus();
    button(name).click();
  });
const row = (name: string) => [...host.querySelectorAll<HTMLElement>('.settings-row')].find((one) => one.textContent!.startsWith(name));
const said = (name: string) => row(name)!.querySelector('[role="status"]')!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(app, { user: null, sync: { state: 'synced' }, removed: [] });
  app.reload.mockReset().mockResolvedValue();
  app.runExport.mockReset().mockResolvedValue(JSON_FILE);
  app.say.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('asks before it clears the work of a guest, and only the answer deletes', async () => {
  const changed = vi.fn();
  window.addEventListener('playground:storage-scope-changed', changed);
  await show(<ClearGuestWorkspace />);
  // The bin is not emptied, and the words say so.
  expect(row('Clear guest workspace')!.textContent).toContain('Deletes the guest reminders, notes and statements on this device');
  expect(row('Clear guest workspace')!.textContent).toContain("sets the timer and today's minutes back. The Recycle Bin stays as it is.");
  await press('Clear data');
  await press('Clear data');
  expect(button('Clear data').getAttribute('aria-expanded')).toBe('false');
  await press('Clear data');
  await press('Keep them');
  expect(document.activeElement).toBe(button('Clear data'));
  // A double click opens it and leaves it open. It is never an answer.
  const click = (detail: number) =>
    act(async () => void button('Clear data').dispatchEvent(new MouseEvent('click', { bubbles: true, detail })));
  await click(1);
  await click(2);
  expect(button('Clear data').getAttribute('aria-expanded')).toBe('true');
  await click(1);
  expect(button('Clear data').getAttribute('aria-expanded')).toBe('false');
  expect([app.removed, app.say.mock.calls, changed.mock.calls]).toEqual([[], [], []]);

  await press('Clear data');
  expect(host.querySelector('.settings-ask')!.textContent).toContain('This cannot be undone.');
  await press('Delete all of it');
  expect(app.removed).toEqual([
    STORAGE_KEYS.BRIEFING_CACHE,
    STORAGE_KEYS.REMINDERS,
    STORAGE_KEYS.NOTES,
    STORAGE_KEYS.FINANCE,
    // The timer comes last. When it goes, another tab reads both again.
    STORAGE_KEYS.POMODORO_HISTORY,
    STORAGE_KEYS.POMODORO_STATE
  ]);
  expect(changed).toHaveBeenCalledOnce();
  expect(app.say).toHaveBeenCalledExactlyOnceWith('Your reminders, notes and statements here are deleted');
  expect(button('Clear data').getAttribute('aria-expanded')).toBe('false');
  window.removeEventListener('playground:storage-scope-changed', changed);
});

it('reloads from the cloud only after a yes, and never says it worked when it did not', async () => {
  await show(<DataGroup />);
  expect(row('Reload from the cloud')).toBeUndefined();
  app.user = { id: 'ann' };
  await show(<DataGroup />);
  await press('Reload');
  await press('Not now');
  expect(app.reload).not.toHaveBeenCalled();

  let finish = () => {};
  app.reload.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await press('Reload');
  await press('Yes, reload');
  // It says that it works, and a second press while it does starts nothing.
  await press('Loading…');
  expect(app.reload).toHaveBeenCalledExactlyOnceWith('ann', { forceDispatch: true, fullRefresh: true });
  expect(button('Not now').disabled).toBe(true);
  expect(app.say).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(app.say).toHaveBeenCalledExactlyOnceWith('Everything is loaded again');
  expect(document.activeElement).toBe(button('Reload'));

  app.sync = { state: 'error', lastError: 'Could not reach your account. Check your connection and retry.' };
  await press('Reload');
  await press('Yes, reload');
  expect(app.say).toHaveBeenCalledOnce();
  expect(said('Reload from the cloud').textContent).toBe('Could not reach your account. Check your connection and retry.');
  expect(said('Reload from the cloud').className).toContain('is-wrong');

  // The next account finds neither the answer nor an open question of the one before.
  await press('Reload');
  app.user = { id: 'ben' };
  await show(<DataGroup />);
  expect(said('Reload from the cloud').textContent).toContain('Loads your notes and reminders again from the cloud');
  expect(button('Reload').getAttribute('aria-expanded')).toBe('false');
});

it('makes one file at a time, and says which one, or that it did not work', async () => {
  await show(<DataGroup />);
  expect([...row('Backup')!.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['PDF', 'Word', 'CSV', 'Markdown', 'JSON']);
  let finish = (_file: typeof JSON_FILE) => {};
  app.runExport.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await press('Download everything as JSON');
  expect(app.runExport).toHaveBeenCalledExactlyOnceWith('all', 'json');
  expect(button('Download everything as PDF').disabled).toBe(true);
  await act(async () => finish(JSON_FILE));
  expect(app.say).toHaveBeenCalledExactlyOnceWith('Downloaded productivity-hub-2026-12-23.json');
  expect(button('Download everything as PDF').disabled).toBe(false);

  app.runExport.mockRejectedValueOnce(new Error('no room'));
  await press('Download everything as PDF');
  expect(app.say).toHaveBeenCalledOnce();
  expect(said('Backup').textContent).toBe('The file could not be made. Please try again.');
  await press('Download everything as PDF');
  expect(said('Backup').textContent).toBe('Download all your notes and reminders in one file. Statements are exported on the Finance page.');
});

it('says when a PDF is not complete, and keeps that in sight until the next file', async () => {
  await show(<DataGroup />);
  app.runExport.mockResolvedValueOnce({ name: 'productivity-hub-2026-12-23.pdf', missing: ['த', '🥛'] });
  await press('Download everything as PDF');
  expect(app.say).toHaveBeenLastCalledWith('Downloaded, but a PDF cannot show everything here');
  expect(said('Backup').textContent).toBe('Downloaded, but a PDF has no signs like “த” or “🥛”. Word and Markdown have it all.');
  // It is no failure, so it is not red.
  expect(said('Backup').className).not.toContain('is-wrong');

  app.runExport.mockResolvedValueOnce({ name: 'productivity-hub-2026-12-23.pdf', missing: [] });
  await press('Download everything as PDF');
  expect(app.say).toHaveBeenLastCalledWith('Downloaded productivity-hub-2026-12-23.pdf');
  expect(said('Backup').textContent).toBe('Download all your notes and reminders in one file. Statements are exported on the Finance page.');
});
