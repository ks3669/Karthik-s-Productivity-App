// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountGroup } from './AccountGroup';

const app = vi.hoisted(() => ({
  name: '' as string,
  sync: { state: 'idle' } as object,
  mail: vi.fn<(email: string) => Promise<void>>()
}));
vi.mock('../../core/auth/AuthContext', () => ({
  useAuth: () => ({
    status: app.name ? 'authenticated' : 'guest',
    user: app.name ? { id: app.name, username: app.name, email: `${app.name}@example.invalid`, provider: 'supabase' } : null,
    providerName: 'supabase',
    syncStatus: app.sync
  })
}));
vi.mock('../../core/auth/supabaseAuthAdapter', () => ({ sendSupabasePasswordReset: app.mail }));
vi.mock('../../core/avatar/AvatarEditor', () => ({ AvatarEditor: () => null }));
// Stands for a passphrase and a key that are not saved yet.
vi.mock('./E2eeSettingsSection', () => ({ E2eeSettingsSection: () => <input /> }));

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
  app.sync = { state: 'idle' };
  app.mail.mockReset().mockResolvedValue();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('shows nothing of one account to the next one', async () => {
  await show('ann');
  await act(async () => button('Send reset email').click());
  expect(host.textContent).toContain('Reset link sent to ann@example.invalid');
  host.querySelector('input')!.value = 'Something of Ann';
  await show('ben');
  expect(host.textContent).toContain('Send a secure password reset link to ben@example.invalid.');
  expect(host.textContent).not.toContain('ann');
  expect(host.querySelector('input')!.value).toBe('');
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
