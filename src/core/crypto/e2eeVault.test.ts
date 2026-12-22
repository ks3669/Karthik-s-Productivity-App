// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearE2eeSession,
  getActiveDek,
  getE2eeState,
  isVaultLockedForUser,
  lockVaultForUser,
  registerServerKeyring,
  storeUnlockedDek
} from './e2eeSession';
import {
  buildKeyAad,
  createVaultKeyring,
  decryptPayload,
  encryptPayload,
  isE2eeEnvelope,
  isE2eeKeyring,
  normalizeRecoveryKey,
  resetPassphraseWithRecoveryKey,
  unlockKeyringWithPassphrase,
  unlockKeyringWithRecoveryKey
} from './e2eeVault';

describe('e2eeVault Web Crypto primitives', () => {
  afterEach(async () => {
    await clearE2eeSession();
  });

  it('creates a valid dual-slot keyring with a non-extractable DEK and round-trips payloads', async () => {
    const created = await createVaultKeyring('correct horse battery staple');
    expect(isE2eeKeyring(created.keyring)).toBe(true);
    expect(created.dek.extractable).toBe(false);
    expect(created.recoveryKey).toContain('-');
    expect(normalizeRecoveryKey(created.recoveryKey).length).toBeGreaterThanOrEqual(50);

    const aad = buildKeyAad('user-1', 'karthik_playground_notes_v1');
    const bigPayload = Array.from({ length: 12 }, (_, i) => ({
      id: `note-${i}`,
      title: `Private note ${i}`,
      html: '<p>Confidential content that must never leave the device in plaintext.</p>'
    }));

    const env = await encryptPayload(created.dek, bigPayload, {
      aad,
      kid: created.keyring.kid
    });
    expect(isE2eeEnvelope(env)).toBe(true);
    expect(env.ct).not.toContain('Confidential');

    const decoded = await decryptPayload<typeof bigPayload>(created.dek, env, { aad });
    expect(decoded).toEqual(bigPayload);

    // Small payload round-trips cleanly too
    const smallEnv = await encryptPayload(created.dek, { ok: true }, { aad, kid: created.keyring.kid });
    expect(smallEnv.comp).toBe('none');
    expect(await decryptPayload(created.dek, smallEnv, { aad })).toEqual({ ok: true });
  });

  it('rejects wrong passphrase, wrong recovery key, AAD swaps, and tampered ciphertext', async () => {
    const created = await createVaultKeyring('strong-vault-pass-99');
    const aad = buildKeyAad('user-a', 'karthik_playground_reminders_v1');
    const env = await encryptPayload(created.dek, [{ id: 'r1', title: 'Secret' }], {
      aad,
      kid: created.keyring.kid
    });

    await expect(unlockKeyringWithPassphrase(created.keyring, 'wrong-passphrase')).rejects.toThrow(
      /Incorrect vault passphrase/i
    );
    await expect(
      unlockKeyringWithRecoveryKey(created.keyring, 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111')
    ).rejects.toThrow(/Invalid recovery key/i);

    // Swapping user_id or key name must fail AES-GCM authentication
    await expect(
      decryptPayload(created.dek, env, { aad: buildKeyAad('user-b', 'karthik_playground_reminders_v1') })
    ).rejects.toThrow();
    await expect(
      decryptPayload(created.dek, env, { aad: buildKeyAad('user-a', 'karthik_playground_notes_v1') })
    ).rejects.toThrow();

    // Tampering with ciphertext must fail authentication
    const tampered = { ...env, ct: env.ct.slice(0, -2) + (env.ct.endsWith('A=') ? 'B=' : 'A=') };
    await expect(decryptPayload(created.dek, tampered, { aad })).rejects.toThrow();
  });

  it('unlocks via Recovery Key and resets Vault Passphrase without re-encrypting data', async () => {
    const created = await createVaultKeyring('old-passphrase-123');
    const aad = buildKeyAad('oauth-user', 'karthik_playground_notes_v1');
    const env = await encryptPayload(created.dek, [{ id: 'n1', title: 'Google OAuth note' }], {
      aad,
      kid: created.keyring.kid
    });

    const recoveredDek = await unlockKeyringWithRecoveryKey(created.keyring, created.recoveryKey);
    expect(await decryptPayload(recoveredDek, env, { aad })).toEqual([
      { id: 'n1', title: 'Google OAuth note' }
    ]);

    const reset = await resetPassphraseWithRecoveryKey(
      created.keyring,
      created.recoveryKey,
      'brand-new-passphrase-456'
    );
    await expect(unlockKeyringWithPassphrase(reset.keyring, 'old-passphrase-123')).rejects.toThrow();
    const newDek = await unlockKeyringWithPassphrase(reset.keyring, 'brand-new-passphrase-456');
    expect(await decryptPayload(newDek, env, { aad })).toEqual([
      { id: 'n1', title: 'Google OAuth note' }
    ]);
  });

  it('tracks locked/unlocked states cleanly and wipes keys on lock & sign-out', async () => {
    const created = await createVaultKeyring('session-test-pass');
    expect(getE2eeState().status).toBe('unencrypted');

    const reg = await registerServerKeyring('u-1', created.keyring);
    expect(reg.unlocked).toBe(false);
    expect(isVaultLockedForUser('u-1')).toBe(true);
    expect(getE2eeState().status).toBe('locked');

    await storeUnlockedDek('u-1', created.keyring, created.dek);
    expect(isVaultLockedForUser('u-1')).toBe(false);
    expect(getActiveDek('u-1')?.kid).toBe(created.keyring.kid);
    expect(getE2eeState().status).toBe('unlocked');

    await lockVaultForUser('u-1');
    expect(isVaultLockedForUser('u-1')).toBe(true);
    expect(getActiveDek('u-1')).toBeNull();

    await clearE2eeSession('u-1');
    expect(isVaultLockedForUser('u-1')).toBe(false);
    expect(getE2eeState().status).toBe('unencrypted');
  });
});
