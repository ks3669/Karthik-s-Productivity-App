import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';

// Synchronous on purpose. The browser's own crypto only works asynchronously, so an
// edit made just before a tab closes could be lost while it was still encrypting.
const NONCE_BYTES = 24;
const CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Encrypts bytes. `label` ties the result to one account and record, so it cannot be moved. */
export function sealBytes(key: Uint8Array, label: string, plain: Uint8Array): Uint8Array {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const cipher = xchacha20poly1305(key, nonce, new TextEncoder().encode(label)).encrypt(plain);
  const out = new Uint8Array(NONCE_BYTES + cipher.length);
  out.set(nonce);
  out.set(cipher, NONCE_BYTES);
  return out;
}

/** Throws if the key or label is wrong, or if anything was changed. */
export function openBytes(key: Uint8Array, label: string, box: Uint8Array): Uint8Array {
  return xchacha20poly1305(key, box.subarray(0, NONCE_BYTES), new TextEncoder().encode(label))
    .decrypt(box.subarray(NONCE_BYTES));
}

export function sealText(key: Uint8Array, label: string, plain: string): string {
  return toBase64(sealBytes(key, label, new TextEncoder().encode(plain)));
}

export function openText(key: Uint8Array, label: string, box: string): string {
  return new TextDecoder().decode(openBytes(key, label, fromBase64(box)));
}
