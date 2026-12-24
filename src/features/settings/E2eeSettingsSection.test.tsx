// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { E2eeStateSnapshot } from '../../core/crypto/e2eeSession';
import { E2eeSettingsSection } from './E2eeSettingsSection';

const KEY = 'TEST-ONLY-KEY0-0000';
const vault = vi.hoisted(() => ({
  tell: (_state: object) => {},
  make: vi.fn<(passphrase: string) => Promise<object>>(),
  enable: vi.fn<(uid: string, staged: object) => Promise<void>>(),
  lock: vi.fn(),
  saved: true
}));
vi.mock('../../core/crypto/e2eeSession', () => ({
  lockVaultForUser: vault.lock,
  subscribeE2eeState: (tell: (state: object) => void) => {
    vault.tell = tell;
    return () => {};
  }
}));
vi.mock('../../core/crypto/e2eeVault', () => ({ MIN_VAULT_PASSPHRASE_LENGTH: 10, createVaultKeyring: vault.make }));
vi.mock('../../core/storage/localStore', () => ({
  enableAccountE2ee: vault.enable,
  saveBeforeLeaving: async () => vault.saved
}));

let host: HTMLElement;
let root: Root;
const tell = (status: E2eeStateSnapshot['status'], userId = 'ann') =>
  act(async () => vault.tell({ userId, status, kid: null }));
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => one.textContent === name);
const press = (name: string) =>
  act(async () => {
    button(name)!.focus();
    button(name)!.click();
  });
const fields = () => [...host.querySelectorAll<HTMLInputElement>('input[type="password"]')];
const type = (...words: string[]) =>
  act(async () =>
    words.forEach((word, index) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(fields()[index], word);
      fields()[index].dispatchEvent(new Event('input', { bubbles: true }));
    })
  );
const wrong = () => host.querySelector('[role="alert"]')?.textContent;
const toStepTwo = async () => {
  await press('Turn on vault');
  await type('Made up for a test', 'Made up for a test');
  await press('Continue to recovery key');
};

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vault.make.mockReset().mockResolvedValue({ keyring: { kid: 'k', createdAt: 1 }, recoveryKey: KEY, dek: {} });
  vault.enable.mockReset().mockResolvedValue();
  vault.lock.mockReset();
  vault.saved = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<E2eeSettingsSection userId="ann" />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('says where the vault stands, and offers only what is possible then', async () => {
  const shown = () => [host.querySelector('.settings-name')!.textContent, [...host.querySelectorAll('button')].map((one) => one.textContent)];
  expect(shown()).toEqual(['Private vault · Waiting for sync', []]);
  await tell('unencrypted', 'somebody else');
  expect(shown()).toEqual(['Private vault · Waiting for sync', []]);
  await tell('unencrypted');
  expect(shown()).toEqual(['Private vault · Off', ['Turn on vault']]);
  // Nobody may think that it is on already.
  expect(host.querySelector('.hint')!.textContent).toMatch(/^With the vault on, /);
  await tell('unlocked');
  expect(shown()).toEqual(['Private vault · On', ['Lock vault']]);
  await tell('locked');
  expect(shown()).toEqual(['Private vault · Locked', []]);
});

it('explains what losing the key means before anything is typed, and says what is wrong in one fixed place', async () => {
  await tell('unencrypted');
  await press('Turn on vault');
  expect(document.activeElement!.textContent).toContain('Losing both means losing access to encrypted records.');
  expect(fields().map((one) => one.labels![0].textContent)).toEqual(['New vault passphrase', 'Confirm vault passphrase']);
  const rule = () => host.querySelector('#vault-rule')!;
  const place = [...rule().parentElement!.children].indexOf(rule());
  expect(rule().textContent).toBe('10 or more characters, the same in both fields.');

  await type('short', 'short');
  await press('Continue to recovery key');
  expect(wrong()).toBe('Vault passphrase must be at least 10 characters.');
  await type('Made up for a test', 'Made up for a tset');
  await press('Continue to recovery key');
  expect(wrong()).toBe('Passphrases do not match.');
  expect([...rule().parentElement!.children].indexOf(rule())).toBe(place);
  expect(vault.make).not.toHaveBeenCalled();
});

it('encrypts only after the key was saved, and forgets the key', async () => {
  await tell('unencrypted');
  await toStepTwo();
  expect(vault.make).toHaveBeenCalledExactlyOnceWith('Made up for a test');
  expect(document.activeElement!.textContent).toContain('nobody can open your notes again, not even us');
  expect(host.querySelector('[aria-label="Generated recovery key"]')!.textContent).toBe(KEY);
  expect(button('Encrypt my workspace now')!.disabled).toBe(true);

  // The server does not confirm. The key is still needed, so it stays in sight.
  vault.enable.mockRejectedValueOnce(new Error('Vault setup was not confirmed. Sync and retry. Keep your recovery key.'));
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await press('Encrypt my workspace now');
  expect(wrong()).toContain('Keep your recovery key.');
  expect(host.textContent).toContain(KEY);
  // A lost connection may mean that the server did it. A browser alone would only say "Failed to fetch".
  vault.enable.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await press('Encrypt my workspace now');
  expect(wrong()).toContain('Keep your recovery key.');
  expect(host.textContent).toContain(KEY);

  vault.enable.mockImplementationOnce(async () => vault.tell({ userId: 'ann', status: 'unlocked', kid: 'k' }));
  await press('Encrypt my workspace now');
  expect(host.textContent).not.toContain(KEY);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('End-to-end encryption is now active for your private cloud sync.');
  // Not on "Lock vault": one more Enter would lock it at once.
  expect(document.activeElement!.textContent).toBe('Private vault · On');
});

it('throws the passphrase and the key away with Cancel', async () => {
  await tell('unencrypted');
  await toStepTwo();
  await press('Cancel');
  expect(host.textContent).not.toContain(KEY);
  expect(document.activeElement).toBe(button('Turn on vault'));
  expect(vault.enable).not.toHaveBeenCalled();
  await press('Turn on vault');
  expect(fields().map((one) => one.value)).toEqual(['', '']);
});

it('copies the key, or says how to do it by hand', async () => {
  const write = vi.fn().mockRejectedValueOnce(new Error('not allowed')).mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText: write } });
  await tell('unencrypted');
  await toStepTwo();
  await press('Copy key');
  expect(wrong()).toBe('Could not copy automatically. Select the key above to copy.');
  await press('Copy key');
  expect(write).toHaveBeenLastCalledWith(KEY);
  expect(button('Copied')).toBeTruthy();
  expect(wrong()).toBeUndefined();

  // What the server answered stays, also after copying: it says to keep the key.
  vault.enable.mockRejectedValueOnce(new Error('Vault setup was not confirmed. Sync and retry. Keep your recovery key.'));
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await press('Encrypt my workspace now');
  await press('Copied');
  expect(wrong()).toContain('Keep your recovery key.');
});

it('asks before it locks the vault while something is not saved yet', async () => {
  const ask = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  vi.stubGlobal('confirm', ask);
  await tell('unlocked');
  vault.saved = false;
  await press('Lock vault');
  expect(vault.lock).not.toHaveBeenCalled();
  await press('Lock vault');
  expect(vault.lock).toHaveBeenCalledExactlyOnceWith('ann');
  vault.saved = true;
  await press('Lock vault');
  expect(ask).toHaveBeenCalledTimes(2);
});
