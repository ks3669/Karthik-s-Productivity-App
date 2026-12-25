// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VaultBoundary } from './VaultUnlockModal';

const app = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  vault: { userId: 'ann', status: 'locked' },
  locked: true,
  loaded: false,
  ring: { kid: 'k' } as object | null,
  syncNow: vi.fn(),
  signOut: vi.fn(),
  withPassphrase: vi.fn(),
  withKey: vi.fn(),
  reset: vi.fn(),
  keep: vi.fn(),
  upload: vi.fn(),
  load: vi.fn()
}));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => app.auth }));
vi.mock('../auth/DeleteAccount', () => ({ DeleteAccount: ({ locked }: { locked?: boolean }) => <p>{locked && 'Delete my account'}</p> }));
vi.mock('../storage/localStore', () => ({ syncUserWorkspaceNow: app.load, uploadKeyringSlotUpdate: app.upload }));
vi.mock('../storage/scope', () => ({ getActiveUserScopeId: () => 'ann' }));
vi.mock('../storage/accountStore', () => ({ isAccountLoaded: () => app.loaded, subscribeAccountLoaded: () => () => {} }));
vi.mock('../storage/cloudSyncAdapter', () => ({ isCloudSyncConfigured: () => true }));
vi.mock('./e2eeSession', () => ({
  getCachedKeyring: () => app.ring,
  storeUnlockedDek: app.keep,
  subscribeE2eeState: () => () => {},
  getE2eeState: () => app.vault,
  isVaultLockedForUser: () => app.locked
}));
vi.mock('./e2eeVault', () => ({
  MIN_VAULT_PASSPHRASE_LENGTH: 10,
  resetPassphraseWithRecoveryKey: app.reset,
  unlockKeyringWithPassphrase: app.withPassphrase,
  unlockKeyringWithRecoveryKey: app.withKey
}));

let host: HTMLElement;
let root: Root;
const show = () => act(async () => root.render(<VaultBoundary>The app</VaultBoundary>));
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => one.textContent === name)!;
const press = (name: string) => act(async () => button(name).click());
const fields = () => [...host.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
const type = (...values: string[]) =>
  act(async () => {
    for (const [i, value] of values.entries()) {
      const one = fields()[i];
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(one), 'value')!.set!.call(one, value);
      one.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
const answer = () => host.querySelector('.auth-text > [role="alert"]')?.textContent;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = vi.fn();
  for (const one of [app.syncNow, app.signOut, app.withPassphrase, app.withKey, app.reset, app.keep, app.upload, app.load]) one.mockReset().mockResolvedValue('key');
  Object.assign(app, { vault: { userId: 'ann', status: 'locked' }, locked: true, loaded: false, ring: { kid: 'k' } });
  app.auth = { status: 'authenticated', user: { id: 'ann' }, syncStatus: { state: 'synced' }, signOut: app.signOut, syncNow: app.syncNow, accountNotice: 'Sign-in was canceled. Nothing was deleted.' };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('shows the app only to a guest or when the account is there', async () => {
  const shown = async (change: object, auth: object = {}) => {
    Object.assign(app, change);
    Object.assign(app.auth, auth);
    await show();
    return [host.querySelector('h1, [role="status"]')?.textContent ?? host.textContent, [...host.querySelectorAll('button')].map((one) => one.textContent)];
  };
  vi.useFakeTimers();
  expect(await shown({}, { status: 'loading' })).toEqual(['', []]);
  // On a slow connection nobody has to look at an empty page.
  await act(async () => void vi.advanceTimersByTime(1000));
  expect(host.textContent).toBe('Loading your workspace…');
  vi.useRealTimers();
  expect(await shown({ locked: false }, { status: 'authenticated', syncStatus: { state: 'syncing' } })).toEqual(['Loading your workspace…', []]);
  expect(await shown({}, { syncStatus: { state: 'error' } })).toEqual(['Your workspace could not be loaded', ['Retry sync', 'Sign out here']]);
  expect(host.textContent).toContain('It is safe online, and changes saved on this device are still here.');
  await press('Retry sync');
  await press('Sign out here');
  expect([app.syncNow.mock.calls, app.signOut.mock.calls]).toEqual([[[]], [['local']]]);
  // Locked, but the server has not said how to open it yet.
  expect((await shown({ locked: true, vault: { userId: 'ann', status: 'unknown' } }))[0]).toBe('Your vault needs a connection');
  expect((await shown({ locked: false, loaded: true }))[0]).toBe('The app');
  expect((await shown({ loaded: false }, { status: 'guest', user: null }))[0]).toBe('The app');
});

it('starts the app afresh for another person, and never for the same one', async () => {
  let starts = 0;
  const App = () => <>{`start ${useState(() => ++starts)[0]}`}</>;
  const shown = async (auth: object, change: object = {}) => {
    Object.assign(app, change);
    app.auth = { ...app.auth, ...auth };
    await act(async () => root.render(<VaultBoundary><App /></VaultBoundary>));
    return host.textContent;
  };
  expect(await shown({ status: 'guest', user: null }, { locked: false })).toBe('start 1');
  // The next account loads before anybody is signed in. The guest is still there meanwhile.
  expect(await shown({}, { loaded: true })).toBe('start 1');
  expect(await shown({ status: 'authenticated', user: { id: 'ann' } })).toBe('start 2');

  // Still the same person: another name, no connection, and a vault that is turned on.
  expect(await shown({ user: { id: 'ann', username: 'ann' } })).toBe('start 2');
  expect(await shown({ syncStatus: { state: 'error' } })).toBe('start 2');
  expect(await shown({}, { ring: null, vault: { userId: 'ann', status: 'off' } })).toBe('start 2');
  expect(await shown({}, { ring: { kid: 'k' }, vault: { userId: 'ann', status: 'unlocked' } })).toBe('start 2');
  // A locked vault takes the app away, as it always did. It comes back once, and stays.
  expect(await shown({}, { locked: true, vault: { userId: 'ann', status: 'locked' } })).toContain('Unlock your private vault');
  expect(await shown({}, { locked: false, vault: { userId: 'ann', status: 'unlocked' } })).toBe('start 3');
  expect(await shown({ syncStatus: { state: 'synced' } })).toBe('start 3');

  expect(await shown({ user: { id: 'ben' } })).toBe('start 4');
  expect(await shown({ status: 'guest', user: null })).toBe('start 5');
});

it('opens the vault with the passphrase, or says why not', async () => {
  await show();
  expect(host.textContent).not.toContain('The app');
  expect(host.textContent).toContain('Sign-in was canceled. Nothing was deleted.');
  expect(host.textContent).toContain('Delete my account');
  expect(fields().map((one) => one.labels![0].textContent)).toEqual(['Vault passphrase']);
  expect(document.activeElement).toBe(fields()[0]);

  app.withPassphrase.mockRejectedValueOnce(new Error('Incorrect vault passphrase. Please try again.'));
  await type('Made up for a test');
  await press('Unlock vault');
  expect(answer()).toBe('Incorrect vault passphrase. Please try again.');
  expect(app.keep).not.toHaveBeenCalled();

  let finish = (_key: string) => {};
  app.withPassphrase.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await press('Unlock vault');
  expect(['Unlocking…', 'Forgot it? Use the recovery key', 'Sign out here'].map((name) => button(name).disabled)).toEqual([true, true, true]);
  await act(async () => finish('key'));
  expect(app.withPassphrase).toHaveBeenLastCalledWith({ kid: 'k' }, 'Made up for a test');
  expect(app.keep).toHaveBeenCalledExactlyOnceWith('ann', { kid: 'k' }, 'key');
  expect(app.load).toHaveBeenCalledExactlyOnceWith('ann', { forceDispatch: true, fullRefresh: true });
  await press('Sign out here');
  expect(app.signOut).toHaveBeenCalledExactlyOnceWith('local');
});

it('opens it with the recovery key too, and can set a new passphrase with it', async () => {
  await show();
  app.withPassphrase.mockRejectedValueOnce(new Error('Incorrect vault passphrase. Please try again.'));
  await type('Made up for a test');
  await press('Unlock vault');
  await press('Forgot it? Use the recovery key');
  // The other way starts empty and without the old answer.
  expect(answer()).toBeUndefined();
  expect(fields().map((one) => [one.labels![0].firstChild!.textContent, one.value])).toEqual([['Recovery key', ''], ['New vault passphrase (optional)', '']]);
  expect(document.activeElement).toBe(fields()[0]);

  await type('ABCD-EFGH');
  await press('Unlock with recovery key');
  expect(app.withKey).toHaveBeenCalledExactlyOnceWith({ kid: 'k' }, 'ABCD-EFGH');
  expect(app.keep).toHaveBeenCalledOnce();

  await type('ABCD-EFGH', 'short');
  await press('Unlock with recovery key');
  expect(answer()).toBe('New passphrase must be at least 10 characters.');
  expect(app.reset).not.toHaveBeenCalled();
  app.reset.mockResolvedValue({ keyring: 'new ring', dek: 'key' });
  await type('ABCD-EFGH', 'Made up and new');
  await press('Unlock with recovery key');
  expect(app.reset).toHaveBeenCalledExactlyOnceWith({ kid: 'k' }, 'ABCD-EFGH', 'Made up and new');
  expect(app.upload).toHaveBeenCalledExactlyOnceWith('ann', 'new ring', 'key');

  await press('Use the passphrase instead');
  expect(fields().map((one) => one.value)).toEqual(['']);
  app.ring = null;
  await type('Made up for a test');
  await press('Unlock vault');
  expect(answer()).toBe('Keyring metadata is missing. Please sign in again.');
});
