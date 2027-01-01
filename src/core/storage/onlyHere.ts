import { isVaultLockedForUser } from '../crypto/e2eeSession';
import { canKeepOnDevice, saveOnlyHere } from './accountStore';
import { readLarge, saveLarge } from './deviceStore';
import { getPrivateAccountId, getScopedStorageKey } from './scope';

/**
 * Whether something that is kept on this device only, like imported statements, can be saved right now.
 * For an account that needs its key, which comes with the sign-in, and an open vault. For a guest only trying tells.
 * `localStore.set` fails when such a value did not reach the device, so the person can always be told.
 */
export function canSaveHere(key: string): boolean {
  const uid = getPrivateAccountId(key);
  return uid ? canKeepOnDevice(uid) && !isVaultLockedForUser(uid) : true;
}

/** What somebody saved here without an account, or undefined. */
export const readGuestCopy = (key: string): Promise<unknown> => readLarge(getScopedStorageKey(key, null));

/** Saves for the person who is signed in what was the guest's. The guest's copy goes at the same moment, or it all stays as it was. */
export async function takeGuestCopy(key: string, value: unknown): Promise<void> {
  const uid = getPrivateAccountId(key);
  const [own, guest] = [getScopedStorageKey(key), getScopedStorageKey(key, null)];
  if (own === guest) throw new Error('Nobody is signed in.');
  return uid ? saveOnlyHere(uid, key, value, guest) : saveLarge(own, value, guest);
}
