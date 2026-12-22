import { buildKeyAad, encryptPayload, isE2eeEnvelope, type E2eeKeyring } from '../crypto/e2eeVault';
import { E2EE_KEYRING_KEY, PRIVATE_KEYS } from './keys';

export type StagedVault = { keyring: E2eeKeyring; dek: CryptoKey };

// Only cloud versions can replace existing cloud data. Local-only records are
// included in the same transaction. The server compares the exact set of timestamps.
export async function migrateVault(
  uid: string, staged: StagedVault, url: string, headers: Record<string, string>,
  readLocal: (base: string) => Promise<unknown>, stillCurrent: () => boolean
) {
  const keys = [...PRIVATE_KEYS, E2EE_KEYRING_KEY].join(',');
  const res = await fetch(
    `${url}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(uid)}&key=in.(${keys})&select=key,value,updated_at`,
    { headers }
  );
  if (!res.ok) throw new Error('Could not verify your cloud copy. Reconnect and retry.');
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) throw new Error('Unexpected workspace response.');
  const versions: Record<string, string> = {};
  const values = new Map<string, unknown>();
  for (const row of rows) {
    if (row.key === E2EE_KEYRING_KEY || isE2eeEnvelope(row.value)) {
      throw new Error('A vault already exists. Reload to unlock it.');
    }
    if (!PRIVATE_KEYS.has(row.key)) continue;
    if (!row.updated_at || row.value == null || values.has(row.key)) throw new Error('Invalid cloud record.');
    versions[row.key] = row.updated_at;
    values.set(row.key, row.value);
  }
  const payloads: Record<string, unknown> = {};
  for (const base of PRIVATE_KEYS) {
    const value = values.has(base) ? values.get(base) : await readLocal(base);
    if (value == null) continue;
    values.set(base, value);
    payloads[base] = await encryptPayload(staged.dek, value, {
      aad: buildKeyAad(uid, base), kid: staged.keyring.kid
    });
  }
  if (!stillCurrent()) throw new Error('Changes are pending. Sync before enabling encryption.');
  const commit = await fetch(url + '/rest/v1/rpc/enable_workspace_vault', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ account: uid, ring: staged.keyring, versions, payloads })
  });
  if (!commit.ok) throw new Error('Vault setup was not confirmed. Sync and retry. Keep your recovery key.');
  return values;
}
