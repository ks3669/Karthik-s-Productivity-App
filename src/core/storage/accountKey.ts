import { fromBase64 } from '../crypto/sealedBox';

// Each account has one key, kept online and deleted with the account. The browser
// holds it in this variable only, so data left on a device cannot be read later.
let held: { uid: string; key: Uint8Array } | null = null;
let request: { uid: string; result: Promise<boolean> } | null = null;

export function getAccountKey(uid: string): Uint8Array | null {
  return held?.uid === uid ? held.key : null;
}

export function forgetAccountKey(): void {
  held?.key.fill(0);
  held = null;
  request = null;
}

/** Resolves to false when the key could not be fetched. Nothing is written unencrypted instead. */
export function loadAccountKey(uid: string, supabaseUrl: string, headers: Record<string, string>): Promise<boolean> {
  if (getAccountKey(uid)) return Promise.resolve(true);
  if (request?.uid === uid) return request.result;
  const current = { uid, result: Promise.resolve(false) };
  current.result = (async () => {
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/rpc/account_device_key`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}'
      });
      if (!res.ok) return false;
      const value: unknown = await res.json();
      const key = typeof value === 'string' ? fromBase64(value) : null;
      // The account may have changed while this was loading.
      if (key?.length !== 32 || request !== current) return false;
      held = { uid, key };
      return true;
    } catch {
      return false;
    } finally {
      if (request === current) request = null;
    }
  })();
  request = current;
  return current.result;
}
