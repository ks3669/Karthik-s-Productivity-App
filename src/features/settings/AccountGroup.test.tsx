// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { AccountGroup } from './AccountGroup';

const app = vi.hoisted(() => ({
  name: '' as string,
  called: undefined as string | undefined,
  settings: {} as { callMe?: string },
  change: vi.fn<(change: { callMe: string }) => void>(),
  sync: { state: 'idle' } as object,
  mail: vi.fn<(email: string) => Promise<void>>()
}));
vi.mock('../../core/auth/AuthContext', () => ({
  useAuth: () => ({
    status: app.name ? 'authenticated' : 'guest',
    user: app.name ? { id: app.name, username: app.name, called: app.called, email: `${app.name}@example.invalid`, provider: 'supabase' } : null,
    providerName: 'supabase',
    syncStatus: app.sync
  })
}));
vi.mock('../../core/theme/ThemeContext', () => ({ useAppTheme: () => ({ settings: app.settings, updateAccountSettings: app.change }) }));
vi.mock('../../core/auth/supabaseAuthAdapter', () => ({ sendSupabasePasswordReset: app.mail }));
vi.mock('../../core/avatar/AvatarEditor', () => ({ AvatarEditor: () => null }));
// Stands for a passphrase and a key that are not saved yet.
vi.mock('./E2eeSettingsSection', () => ({ E2eeSettingsSection: () => <input id="secret" /> }));

let host: HTMLElement;
let root: Root;
const show = (name: string) =>
  act(async () => {
    app.name = name;
    root.render(<AccountGroup onBackHome={() => {}} />);
  });
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => one.textContent === name)!;
const row = (name: string) => button(name).closest('.settings-row')!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(app, { sync: { state: 'idle' }, called: undefined, settings: {} });
  app.change.mockReset().mockImplementation((change) => { app.settings = change; });
  app.mail.mockReset().mockResolvedValue();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});

it('shows nothing of one account to the next one', async () => {
  await show('ann');
  await act(async () => button('Send reset email').click());
  expect(host.textContent).toContain('Reset link sent to ann@example.invalid');
  host.querySelector<HTMLInputElement>('#secret')!.value = 'Something of Ann';
  await show('ben');
  expect(host.textContent).toContain('Send a secure password reset link to ben@example.invalid.');
  expect(host.textContent).not.toContain('ann');
  expect(host.querySelector<HTMLInputElement>('#secret')!.value).toBe('');
});

it('keeps the keyboard on the button while the mail is sent, and sends one', async () => {
  let sent = () => {};
  app.mail.mockReturnValue(new Promise<void>((resolve) => { sent = resolve; }));
  await show('ann');
  button('Send reset email').focus();
  await act(async () => button('Send reset email').click());
  const busy = button('Sending…');
  expect([document.activeElement === busy, busy.disabled, busy.getAttribute('aria-disabled')]).toEqual([true, false, 'true']);
  await act(async () => busy.click());
  expect(app.mail).toHaveBeenCalledOnce();
  await act(async () => sent());
  expect(document.activeElement).toBe(button('Send reset email'));
});

const field = () => host.querySelector<HTMLInputElement>('[aria-label="What we call you"]')!;
const type = (words: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });

it('changes what to call somebody as soon as they go on, or press Enter', async () => {
  app.called = 'Ann';
  await show('ann.lee');
  expect([field().value, field().placeholder]).toEqual(['Ann', 'ann.lee']);
  await act(async () => { field().focus(); field().blur(); });
  expect(app.change).not.toHaveBeenCalled();

  field().focus();
  await type('  Annie ');
  expect(app.change).not.toHaveBeenCalled();
  await act(async () => field().blur());
  expect(app.change).toHaveBeenLastCalledWith({ callMe: 'Annie' });
  expect(field().value).toBe('Annie');

  // Without one Home greets with the username again, not with the first answer.
  await type('');
  await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(app.change).toHaveBeenLastCalledWith({ callMe: '' });
  expect(field().value).toBe('');
  expect(app.change).toHaveBeenCalledTimes(2);
});

it('keeps a name that was typed when the page goes away under it, but never in another account', async () => {
  setActiveUserScopeId('ann');
  await show('ann');
  await type('Annie');
  await act(async () => root.render(null));
  expect(app.change.mock.calls).toEqual([[{ callMe: 'Annie' }]]);

  // Nothing typed, nothing saved.
  await show('ann');
  await act(async () => root.render(null));
  expect(app.change).toHaveBeenCalledTimes(1);

  // Ben came in from another tab while Ann was typing.
  await show('ann');
  await type('Queen Ann');
  setActiveUserScopeId('ben');
  await show('ben');
  expect(app.change).toHaveBeenCalledTimes(1);
});

it('says how the sync is doing, and offers what helps', async () => {
  const says = async (sync: object, name: string) => {
    app.sync = sync;
    await show('ann');
    return [row(name).querySelector('.hint')!.textContent, button(name).disabled, row(name).querySelector('.is-late') !== null];
  };
  expect(await says({ state: 'idle' }, 'Sync now')).toEqual(['Syncs by itself when you are online', false, false]);
  expect(await says({ state: 'syncing' }, 'Syncing…')).toEqual(['Syncs by itself when you are online', true, false]);
  const when = new Date(2026, 11, 23, 9, 5).getTime();
  expect((await says({ state: 'synced', lastSyncedAt: when }, 'Sync now'))[0]).toMatch(/^Last synced at 9:05\sAM$/);
  expect(await says({ state: 'error', lastSyncedAt: when }, 'Retry sync')).toEqual(['Sync unavailable', false, true]);
  expect((await says({ state: 'error', lastError: 'The reason' }, 'Retry sync'))[0]).toBe('The reason');
});
