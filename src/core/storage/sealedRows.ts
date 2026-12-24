import { openBytes, sealBytes, toBase64 } from '../crypto/sealedBox';
import { getAccountKey } from './accountKey';

/**
 * Encrypted rows for the search indexes and category memory. Even the row's name is
 * hidden for accounts, because it can be derived from the text it describes.
 */
export interface SealedRow { key: string; scopeId: string; box: Uint8Array }
interface VectorRow { key: string; scopeId: string; vector: Float32Array | Int8Array }

const GUEST = 'guest';
const label = (scopeId: string, store: string) => `${scopeId}::${store}`;

/** Guest rows keep their name. Returns null while the account's key is unavailable. */
export async function rowName(store: string, scopeId: string, name: string): Promise<string | null> {
  if (scopeId === GUEST) return name;
  const key = getAccountKey(scopeId);
  if (!key) return null;
  const mac = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const text = new TextEncoder().encode(`${store}:${name}`);
  return toBase64(new Uint8Array(await crypto.subtle.sign('HMAC', mac, text)));
}

export async function sealRow<T extends VectorRow>(store: string, row: T): Promise<T | SealedRow | null> {
  if (row.scopeId === GUEST) return row;
  const name = await rowName(store, row.scopeId, row.key);
  const key = getAccountKey(row.scopeId);
  if (!name || !key) return null;
  const { vector, ...rest } = row;
  const details = new TextEncoder().encode(JSON.stringify(rest));
  const numbers = new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
  const plain = new Uint8Array(4 + details.length + numbers.length);
  new DataView(plain.buffer).setUint32(0, details.length);
  plain.set(details, 4);
  plain.set(numbers, 4 + details.length);
  return { key: name, scopeId: row.scopeId, box: sealBytes(key, label(row.scopeId, store), plain) };
}

/**
 * Returns the readable rows. Rows that cannot be opened are left out, and rebuild by themselves.
 * `Numbers` is the kind of array that was sealed.
 */
export function openRows<T extends VectorRow>(
  store: string, scopeId: string, rows: Array<T | SealedRow>,
  Numbers: new (bytes: ArrayBuffer) => Float32Array | Int8Array = Float32Array
): T[] {
  if (scopeId === GUEST) return rows as T[];
  const key = getAccountKey(scopeId);
  if (!key) return [];
  return rows.flatMap((row) => {
    if (!('box' in row)) return [];
    try {
      const plain = openBytes(key, label(scopeId, store), row.box);
      const split = 4 + new DataView(plain.buffer, plain.byteOffset).getUint32(0);
      const details = JSON.parse(new TextDecoder().decode(plain.subarray(4, split)));
      return [{ ...details, vector: new Numbers(plain.slice(split).buffer) } as T];
    } catch {
      return [];
    }
  });
}
