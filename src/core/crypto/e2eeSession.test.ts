// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearE2eeSession, getActiveDek, getE2eeState, storeUnlockedDek } from './e2eeSession';
import { createVaultKeyring } from './e2eeVault';

const ann = 'ann';
let vault: Awaited<ReturnType<typeof createVaultKeyring>>;
let other: typeof vault;

/** What a browser tells this tab when another tab of the same browser saves something. */
const otherTabSaves = (key: string, value: unknown) =>
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: typeof value === 'string' ? value : JSON.stringify(value) }));

beforeAll(async () => {
  [vault, other] = await Promise.all([createVaultKeyring('synthetic example phrase'), createVaultKeyring('another synthetic phrase')]);
});
beforeEach(async () => {
  localStorage.clear();
  await clearE2eeSession();
  await storeUnlockedDek(ann, vault.keyring, vault.dek);
});

describe('A vault that is open in several tabs', () => {
  it('locks here when it was locked in another tab', () => {
    expect(getActiveDek(ann)).not.toBeNull();
    otherTabSaves('playground:lock', { uid: ann, nonce: '1' });
    expect(getE2eeState().status).toBe('locked');
    expect(getActiveDek(ann)).toBeNull();
  });

  it('locks here when another tab gave it a new key, and knows the new one', () => {
    otherTabSaves(`playground:vault:${ann}`, other.keyring);
    expect(getE2eeState()).toEqual({ userId: ann, status: 'locked', kid: other.keyring.kid });
    expect(getActiveDek(ann)).toBeNull();
  });

  it.each([
    ['somebody else locks', 'playground:lock', { uid: 'ben', nonce: '1' }],
    ['something else is saved', 'playground:notes', { uid: ann }],
    ['the same key is saved again', `playground:vault:${ann}`, null],
    ['the message is damaged', 'playground:lock', '{"uid":'],
    ['the new key is damaged', `playground:vault:${ann}`, { kid: 'x' }]
  ])('stays open when %s', (_, key, value) => {
    otherTabSaves(key, value ?? vault.keyring);
    expect(getE2eeState().status).toBe('unlocked');
    expect(getActiveDek(ann)?.kid).toBe(vault.keyring.kid);
  });
});
