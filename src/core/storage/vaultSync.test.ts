// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildKeyAad, createVaultKeyring, decryptPayload, encryptPayload, isE2eeEnvelope, unlockKeyringWithRecoveryKey } from '../crypto/e2eeVault';
import { clearE2eeSession, isVaultLockedForUser, lockVaultForUser, storeUnlockedDek } from '../crypto/e2eeSession';
import { E2EE_KEYRING_KEY, STORAGE_KEYS as K } from './keys';
import * as auth from '../auth/supabaseAuthAdapter';
import { forgetAccountKey, loadAccountKey } from './accountKey';
import { openText } from '../crypto/sealedBox';
import { hasUnprotectedWork, listSlots, putAccountValue } from './accountStore';
import { ServerRows } from './pretendServer';
import { getScopedStorageKey, setActiveUserScopeId } from './scope';
import {
  enableAccountE2ee, flushPendingUserSync, getPullCursor, getSyncStatus,
  hydrateUserWorkspaceFromServer, localStore, syncUserWorkspaceNow
} from './localStore';

let uid: string;
let vault: Awaited<ReturnType<typeof createVaultKeyring>>;
let duringCommit: (() => Promise<void>) | undefined;
let offline: boolean;
let rejectSetup: boolean;
const cloud = new ServerRows();
const notes = [{ id: '1', title: 'Before', html: 'text', updatedAt: 10 }];
const later = [{ ...notes[0], title: 'Later', updatedAt: 20 }];
const seed = (key: string, value: unknown) => putAccountValue(uid, key, value);
const deviceKey = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i + 1)));
const onDevice = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join();

beforeEach(async () => {
  uid = crypto.randomUUID();
  cloud.clear();
  offline = rejectSetup = false;
  duringCommit = undefined;
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
  localStorage.clear();
  localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
    access_token: 'synthetic', refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600,
    user: { id: uid, email: 'test@example.invalid' }
  }));
  setActiveUserScopeId(uid);
  seed(K.NOTES, notes);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).endsWith('/rpc/enable_workspace_vault')) {
      const { ring, payloads, versions } = JSON.parse(String(init?.body));
      expect(versions).not.toHaveProperty(K.AVATAR);
      expect(String(init?.body)).not.toContain('Before');
      if (rejectSetup) return new Response(null, { status: 409 });
      await duringCommit?.();
      cloud.set(E2EE_KEYRING_KEY, ring);
      for (const [key, value] of Object.entries(payloads)) cloud.set(key, value);
      return new Response(null, { status: 204 });
    }
    if (String(url).endsWith('/rpc/account_device_key')) return Response.json(deviceKey);
    if (offline && !init?.method) return new Response(null, { status: 503 });
    return cloud.answer(String(url), init);
  });
  // The app always has this key before anyone can open the vault settings.
  expect(await loadAccountKey(uid, 'https://mock.supabase.co', {})).toBe(true);
  vault = await createVaultKeyring('synthetic example phrase');
});

afterEach(async () => {
  await clearE2eeSession();
  setActiveUserScopeId(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function cloudNotes() {
  const record = cloud.get(K.NOTES);
  if (!isE2eeEnvelope(record)) throw new Error('Missing encrypted record');
  return decryptPayload(vault.dek, record, { aad: buildKeyAad(uid, K.NOTES) });
}

it('includes cloud-only reminders and uses the latest remote note', async () => {
  cloud.set(K.REMINDERS, [{ id: 'remote' }]);
  cloud.set(K.NOTES, later);
  await enableAccountE2ee(uid, vault);
  expect(isE2eeEnvelope(cloud.get(K.REMINDERS))).toBe(true);
  expect(await cloudNotes()).toEqual(later);
  expect(await localStore.get(K.NOTES, [])).toEqual(later);
});

it('synchronously mirrors unencrypted writes to localStorage so instant refresh never loses edits', async () => {
  await clearE2eeSession();
  setActiveUserScopeId(null);
  const key = K.REMINDERS;
  const scoped = getScopedStorageKey(key);
  const pending = [{ id: 'keep-1', title: 'Call Jordan tomorrow 8pm', schedule: null }];
  const writePromise = localStore.set(key, pending);
  // Immediately after calling set (before awaiting IDB), localStorage must hold the new value.
  expect(JSON.parse(localStorage.getItem(scoped) || 'null')).toEqual(pending);
  expect(localStorage.getItem('karthik_pg_pending_idb_v1')).not.toBeNull();
  await writePromise;
  expect(await localStore.get(key, [])).toEqual(pending);
});

it('sets up a vault when search has saved text from shared notes, without uploading that text', async () => {
  await localStore.set(K.SHARED_SEARCH_CACHE, [{ id: 'shared', title: 'Shared words' }]);
  await enableAccountE2ee(uid, vault);
  expect(cloud.has(K.NOTES)).toBe(true);
  expect(cloud.has(K.SHARED_SEARCH_CACHE)).toBe(false);
});

it('protects unsent work with the vault too, so the key kept online cannot open it', async () => {
  await enableAccountE2ee(uid, vault);
  await localStore.set(K.NOTES, later);
  const [slot] = await listSlots(uid);
  const key = Uint8Array.from(atob(deviceKey), char => char.charCodeAt(0));
  const inside = openText(key, `${uid}::${K.NOTES}`, slot.box);
  expect(inside).toContain('"wrapped"');
  expect(inside).not.toContain('Later');
});

it('retains edits made after the setup request was sent', async () => {
  duringCommit = () => localStore.set(K.NOTES, later);
  await enableAccountE2ee(uid, vault);
  await flushPendingUserSync();
  expect(await cloudNotes()).toEqual(later);
});

it('leaves avatars usable during setup and subsequent profile updates', async () => {
  cloud.set(K.NOTES, notes);
  cloud.set(K.AVATAR, 12);
  await hydrateUserWorkspaceFromServer(uid);
  await enableAccountE2ee(uid, vault);
  expect(cloud.get(K.AVATAR)).toBe(12);
  await localStore.set(K.AVATAR, 13);
  await flushPendingUserSync();
  expect(cloud.get(K.AVATAR)).toBe(13);
});

it('keeps unsynced work local when the first pull fails', async () => {
  cloud.set(E2EE_KEYRING_KEY, vault.keyring);
  offline = true;
  await localStore.set(K.NOTES, later);
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  expect(cloud.has(K.NOTES)).toBe(false);
  expect(await localStore.get(K.NOTES, [])).toEqual(later);
});

it('hides local data on lock and restores a fresh device with recovery', async () => {
  await enableAccountE2ee(uid, vault);
  await lockVaultForUser(uid);
  expect(await localStore.get(K.NOTES, [])).toEqual([]);
  expect(onDevice()).not.toContain('Before');
  await clearE2eeSession();
  await hydrateUserWorkspaceFromServer(uid, { fullRefresh: true });
  expect(isVaultLockedForUser(uid)).toBe(true);
  const dek = await unlockKeyringWithRecoveryKey(vault.keyring, vault.recoveryKey);
  await storeUnlockedDek(uid, vault.keyring, dek);
  await hydrateUserWorkspaceFromServer(uid, { fullRefresh: true });
  expect(await localStore.get(K.NOTES, [])).toEqual(notes);
  setActiveUserScopeId('different');
  expect(await localStore.get(K.NOTES, [])).toEqual([]);
});

it.each([true, false])('locks and keeps its words when another device has turned the vault on meanwhile (this one sends first: %s)', async (sendsFirst) => {
  cloud.set(K.NOTES, notes);
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  cloud.set(E2EE_KEYRING_KEY, vault.keyring);
  cloud.set(K.NOTES, await encryptPayload(vault.dek, notes, { aad: buildKeyAad(uid, K.NOTES), kid: vault.keyring.kid }));
  const sealed = structuredClone(cloud.get(K.NOTES));
  await localStore.set(K.NOTES, later);
  const readable = () => vi.mocked(fetch).mock.calls.filter(([, init]) => String(init?.body).includes('Later')).length;
  if (sendsFirst) expect(await flushPendingUserSync()).toBe(false);
  else await syncUserWorkspaceNow(uid);
  expect(isVaultLockedForUser(uid)).toBe(true);
  // The save that finds out about the vault is refused. After that, nothing readable leaves this device.
  expect(readable()).toBe(sendsFirst ? 1 : 0);
  await localStore.set(K.NOTES, [{ ...later[0], title: 'Later still' }]);
  await flushPendingUserSync();
  await syncUserWorkspaceNow(uid);
  expect(readable()).toBe(sendsFirst ? 1 : 0);
  expect(cloud.get(K.NOTES)).toEqual(sealed);
  expect(await localStore.get(K.NOTES, [])).toEqual([]);
  expect(onDevice()).not.toContain('Later');
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  await flushPendingUserSync();
  expect(await cloudNotes()).toEqual(later);
});

it('rejects partial pulls without advancing the cursor or allowing a push', async () => {
  await enableAccountE2ee(uid, vault);
  cloud.set(K.REMINDERS, cloud.get(K.NOTES));
  await hydrateUserWorkspaceFromServer(uid, { fullRefresh: true });
  expect(getPullCursor(uid)).toBeNull();
  expect(getSyncStatus().state).toBe('error');
  await localStore.set(K.NOTES, later);
  expect(await flushPendingUserSync()).toBe(false);
  expect(await cloudNotes()).toEqual(notes);
});

it('does not activate a rejected setup or discard pending changes', async () => {
  rejectSetup = true;
  await expect(enableAccountE2ee(uid, vault)).rejects.toThrow('not confirmed');
  expect(await localStore.get(K.NOTES, [])).toEqual(notes);
  expect(cloud.size).toBe(0);
  await localStore.set(K.NOTES, later);
  await expect(enableAccountE2ee(uid, vault)).rejects.toThrow('Finish syncing');
});

it('keeps the last rapid edit encrypted even when immediately locked', async () => {
  await enableAccountE2ee(uid, vault);
  const first = localStore.set(K.NOTES, notes);
  const second = localStore.set(K.NOTES, later);
  await lockVaultForUser(uid);
  await Promise.all([first, second]);
  expect(await localStore.get(K.NOTES, [])).toEqual([]);
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  expect(await localStore.get(K.NOTES, [])).toEqual(later);
});

it('preserves other-device additions during a concurrent local edit', async () => {
  const remote = { ...notes[0], id: '2', title: 'Phone' };
  cloud.set(K.NOTES, [...notes, remote]);
  duringCommit = () => localStore.set(K.NOTES, later);
  await enableAccountE2ee(uid, vault);
  expect(await cloudNotes()).toEqual(expect.arrayContaining([...later, remote]));
});

it('does not repeatedly download a locked workspace during background sync', async () => {
  await enableAccountE2ee(uid, vault);
  await lockVaultForUser(uid);
  vi.mocked(fetch).mockClear();
  await syncUserWorkspaceNow(uid);
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects activation if the signed-in account changes during the snapshot', async () => {
  vi.mocked(fetch).mockImplementationOnce(async () => {
    setActiveUserScopeId('different');
    return Response.json([]);
  });
  await expect(enableAccountE2ee(uid, vault)).rejects.toThrow();
  expect(cloud.size).toBe(0);
});

it('keeps an edit that could not be stored when the vault locks, and returns it after unlocking', async () => {
  await enableAccountE2ee(uid, vault);
  forgetAccountKey();
  await localStore.set(K.NOTES, later);
  await lockVaultForUser(uid);
  expect(await localStore.get(K.NOTES, [])).toEqual([]);
  expect(onDevice()).not.toContain('Later');
  expect(hasUnprotectedWork()).toBe(true);
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  expect(await localStore.get(K.NOTES, [])).toEqual(later);
});

it.each([
  ['wrote something else', '<p>Train at nine. Buy tickets.</p>', ['<p>Train at nine. Bring water.</p>', '<p>Train at nine. Buy tickets.</p>']],
  ['only ticked or changed nothing', '<p>Train at nine.</p>', ['<p>Train at nine. Bring water.</p>']]
])('keeps the words of a locked device when another one %s', async (_, theirs, expected) => {
  const saying = (html: string, updatedAt: number) => [{ ...notes[0], html, updatedAt }];
  cloud.set(K.NOTES, saying('<p>Train at nine.</p>', 10));
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  await enableAccountE2ee(uid, vault);
  // Written here, and locked before it could be sent. What this device knew of the server is forgotten then.
  await localStore.set(K.NOTES, saying('<p>Train at nine. Bring water.</p>', 20));
  await lockVaultForUser(uid);
  cloud.set(K.NOTES, await encryptPayload(vault.dek, saying(theirs, 15), { aad: buildKeyAad(uid, K.NOTES), kid: vault.keyring.kid }));
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  await flushPendingUserSync();
  const kept = await localStore.get<Array<{ html: string }>>(K.NOTES, []);
  expect(kept.map(({ html }) => html)).toEqual(expected);
  expect(await cloudNotes()).toEqual(kept);
});

it('asks whether the account was deleted when its vault is gone after unlocking', async () => {
  await enableAccountE2ee(uid, vault);
  await lockVaultForUser(uid);
  cloud.clear(); // Deleted on another device while this one showed the unlock screen.
  localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
    access_token: `e30.${btoa(JSON.stringify({ sub: uid }))}.x`, refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600,
    user: { id: uid, email: 'test@example.invalid' }
  }));
  const answer = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => String(url).endsWith('/auth/v1/user')
    ? Response.json({ code: 'user_not_found' }, { status: 403 }) : answer(url, init));
  const deleted = vi.fn();
  window.addEventListener('playground:account-deleted', deleted);
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  await syncUserWorkspaceNow(uid, { forceDispatch: true, fullRefresh: true });
  await vi.waitFor(() => expect(deleted).toHaveBeenCalledTimes(1));
  window.removeEventListener('playground:account-deleted', deleted);
});

/** The first upload finds that the session has ended. This happens while a new one is asked for. */
function whileRenewing(event: () => Promise<void>) {
  vi.spyOn(auth, 'refreshSupabaseSession').mockImplementationOnce(async () => {
    await event();
    return 'renewed';
  });
  const server = vi.mocked(fetch).getMockImplementation()!;
  const uploads: string[] = [];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    // A new row is a POST, and a change to one that is there already is a PATCH.
    if (!['POST', 'PATCH'].includes(init?.method ?? 'GET') || !String(url).includes('playground_kv')) return server(url, init);
    uploads.push(String(init?.body));
    return uploads.length === 1 ? new Response(null, { status: 401 }) : server(url, init);
  });
  return uploads;
}

it('sends nothing again when the vault was locked meanwhile, and the edit goes up after unlocking', async () => {
  await enableAccountE2ee(uid, vault);
  const uploads = whileRenewing(() => lockVaultForUser(uid));
  await localStore.set(K.NOTES, later);
  expect(await flushPendingUserSync()).toBe(false);
  expect(uploads).toHaveLength(1);
  expect(getSyncStatus().lastError).toBe('Vault locked. Unlock to resume encrypted sync.');
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  await flushPendingUserSync();
  expect(await cloudNotes()).toEqual(later);
});

it('sends nothing when the vault is locked while a note is being encrypted, and nothing is lost', async () => {
  await enableAccountE2ee(uid, vault);
  await localStore.set(K.NOTES, later);
  vi.mocked(fetch).mockClear();
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'encrypt').mockImplementationOnce(async (...all) => {
    const sealed = await encrypt(...all);
    await lockVaultForUser(uid);
    return sealed;
  });
  expect(await flushPendingUserSync()).toBe(false);
  expect(vi.mocked(fetch).mock.calls.filter(([, init]) => ['POST', 'PATCH'].includes(init?.method ?? ''))).toEqual([]);
  await storeUnlockedDek(uid, vault.keyring, vault.dek);
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  await flushPendingUserSync();
  expect(await cloudNotes()).toEqual(later);
});

it('does not tell the next person about the vault of the one before', async () => {
  await enableAccountE2ee(uid, vault);
  const uploads = whileRenewing(async () => {
    setActiveUserScopeId(crypto.randomUUID());
    await clearE2eeSession(uid);
  });
  await localStore.set(K.NOTES, later);
  expect(await flushPendingUserSync()).toBe(false);
  expect(uploads).toHaveLength(1);
  expect(getSyncStatus().state).not.toBe('error');
});

it('never sends readable words again when the account got a vault meanwhile', async () => {
  await syncUserWorkspaceNow(uid, { fullRefresh: true });
  const uploads = whileRenewing(() => storeUnlockedDek(uid, vault.keyring, vault.dek));
  await localStore.set(K.NOTES, later);
  expect(await flushPendingUserSync()).toBe(false);
  expect(uploads).toHaveLength(1);
});
