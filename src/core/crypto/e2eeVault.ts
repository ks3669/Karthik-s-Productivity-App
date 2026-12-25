/**
 * Client-side End-to-End Encryption (E2EE) vault primitives using Web Crypto API.
 * Zero external dependencies. Keys are wrapped into two independent slots
 * (vault passphrase + recovery key) so both Google OAuth and password-reset flows
 * keep encrypted workspaces recoverable without exposing keys to the server.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const E2EE_PBKDF2_ITERATIONS = 310_000;
export const MIN_VAULT_PASSPHRASE_LENGTH = 10;

// Ambiguity-free Crockford-style base32 alphabet (no I, L, O, U).
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface E2eeEnvelope {
  __e2ee: 1;
  alg: 'AES-GCM-256';
  comp: 'gzip' | 'none';
  kid: string;
  iv: string;
  ct: string;
}

export interface E2eeKeySlot {
  salt: string;
  iterations: number;
  iv: string;
  wrappedKey: string;
}

export interface E2eeKeyring {
  __e2ee_keyring: 1;
  kid: string;
  createdAt: number;
  passphrase: E2eeKeySlot;
  recovery: E2eeKeySlot;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isValidKeySlot(slot: unknown): slot is E2eeKeySlot {
  if (!isObject(slot)) return false;
  return (
    typeof slot.salt === 'string' &&
    slot.salt.length >= 16 &&
    typeof slot.iterations === 'number' &&
    slot.iterations >= 100_000 &&
    typeof slot.iv === 'string' &&
    slot.iv.length >= 12 &&
    typeof slot.wrappedKey === 'string' &&
    slot.wrappedKey.length >= 32
  );
}

export function isE2eeEnvelope(value: unknown): value is E2eeEnvelope {
  if (!isObject(value)) return false;
  return (
    value.__e2ee === 1 &&
    value.alg === 'AES-GCM-256' &&
    (value.comp === 'gzip' || value.comp === 'none') &&
    typeof value.kid === 'string' &&
    typeof value.iv === 'string' &&
    typeof value.ct === 'string'
  );
}

export function isE2eeKeyring(value: unknown): value is E2eeKeyring {
  if (!isObject(value)) return false;
  return (
    value.__e2ee_keyring === 1 &&
    typeof value.kid === 'string' &&
    typeof value.createdAt === 'number' &&
    isValidKeySlot(value.passphrase) &&
    isValidKeySlot(value.recovery)
  );
}

/**
 * Generates a high-entropy 256-bit recovery key formatted in 4-character groups.
 */
export function generateRecoveryKey(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  let bits = 0;
  let bitCount = 0;
  let chars = '';
  for (let i = 0; i < raw.length; i += 1) {
    bits = (bits << 8) | raw[i];
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      chars += RECOVERY_ALPHABET[(bits >> bitCount) & 31];
    }
  }
  if (bitCount > 0) {
    chars += RECOVERY_ALPHABET[(bits << (5 - bitCount)) & 31];
  }
  return chars.match(/.{1,4}/g)?.join('-') ?? chars;
}

export function normalizeRecoveryKey(input: string): string {
  return input.trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
}

async function deriveKek(
  secret: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256'
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey']
  );
}

async function wrapDekIntoSlot(
  dek: CryptoKey,
  secret: string,
  iterations = E2EE_PBKDF2_ITERATIONS
): Promise<E2eeKeySlot> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await deriveKek(secret, salt, iterations);
  const wrapped = await crypto.subtle.wrapKey('raw', dek, kek, {
    name: 'AES-GCM',
    iv: iv as BufferSource
  });
  return {
    salt: bytesToBase64(salt),
    iterations,
    iv: bytesToBase64(iv),
    wrappedKey: bytesToBase64(new Uint8Array(wrapped))
  };
}

async function unwrapDekFromSlot(
  slot: E2eeKeySlot,
  secret: string,
  extractable: boolean
): Promise<CryptoKey> {
  const salt = base64ToBytes(slot.salt);
  const iv = base64ToBytes(slot.iv);
  const wrapped = base64ToBytes(slot.wrappedKey);
  const kek = await deriveKek(secret, salt, slot.iterations);
  return crypto.subtle.unwrapKey(
    'raw',
    wrapped as BufferSource,
    kek,
    { name: 'AES-GCM', iv: iv as BufferSource },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt']
  );
}

async function gzipCompress(bytes: Uint8Array): Promise<{ bytes: Uint8Array; comp: 'gzip' | 'none' }> {
  if (typeof CompressionStream === 'undefined' || bytes.byteLength < 128) {
    return { bytes, comp: 'none' };
  }
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    if (compressed.byteLength < bytes.byteLength) {
      return { bytes: compressed, comp: 'gzip' };
    }
    return { bytes, comp: 'none' };
  } catch {
    return { bytes, comp: 'none' };
  }
}

async function gzipDecompress(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress encrypted data.');
  }
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Generates a fresh 256-bit DEK and wraps it with both the user's vault passphrase
 * and a newly generated offline recovery key. Returns a non-extractable runtime DEK.
 */
export async function createVaultKeyring(passphrase: string): Promise<{
  keyring: E2eeKeyring;
  recoveryKey: string;
  dek: CryptoKey;
}> {
  if (passphrase.length < MIN_VAULT_PASSPHRASE_LENGTH) {
    throw new Error(`Vault passphrase must be at least ${MIN_VAULT_PASSPHRASE_LENGTH} characters.`);
  }
  const rawKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const extractableDek = await crypto.subtle.importKey(
    'raw',
    rawKeyBytes as BufferSource,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const recoveryKey = generateRecoveryKey();
  const normalizedRecovery = normalizeRecoveryKey(recoveryKey);
  const kid = `k_${Date.now().toString(36)}_${bytesToBase64(crypto.getRandomValues(new Uint8Array(4))).replace(/[^a-zA-Z0-9]/g, '')}`;

  const [passphraseSlot, recoverySlot] = await Promise.all([
    wrapDekIntoSlot(extractableDek, passphrase),
    wrapDekIntoSlot(extractableDek, normalizedRecovery)
  ]);

  const nonExtractableDek = await crypto.subtle.importKey(
    'raw',
    rawKeyBytes as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  rawKeyBytes.fill(0);

  return {
    keyring: {
      __e2ee_keyring: 1,
      kid,
      createdAt: Date.now(),
      passphrase: passphraseSlot,
      recovery: recoverySlot
    },
    recoveryKey,
    dek: nonExtractableDek
  };
}

export async function unlockKeyringWithPassphrase(
  keyring: E2eeKeyring,
  passphrase: string
): Promise<CryptoKey> {
  try {
    return await unwrapDekFromSlot(keyring.passphrase, passphrase, false);
  } catch {
    throw new Error('Incorrect vault passphrase. Please try again.');
  }
}

export async function unlockKeyringWithRecoveryKey(
  keyring: E2eeKeyring,
  recoveryKeyInput: string
): Promise<CryptoKey> {
  const normalized = normalizeRecoveryKey(recoveryKeyInput);
  if (normalized.length < 32) {
    throw new Error('Please enter the full recovery key.');
  }
  try {
    return await unwrapDekFromSlot(keyring.recovery, normalized, false);
  } catch {
    throw new Error('Invalid recovery key. Please check for typos and try again.');
  }
}

/**
 * Replaces the passphrase slot using the offline recovery key without re-encrypting
 * any synced notes or reminders.
 */
export async function resetPassphraseWithRecoveryKey(
  keyring: E2eeKeyring,
  recoveryKeyInput: string,
  newPassphrase: string
): Promise<{ keyring: E2eeKeyring; dek: CryptoKey }> {
  if (newPassphrase.length < MIN_VAULT_PASSPHRASE_LENGTH) {
    throw new Error(`Vault passphrase must be at least ${MIN_VAULT_PASSPHRASE_LENGTH} characters.`);
  }
  const normalized = normalizeRecoveryKey(recoveryKeyInput);
  let extractableDek: CryptoKey;
  try {
    extractableDek = await unwrapDekFromSlot(keyring.recovery, normalized, true);
  } catch {
    throw new Error('Invalid recovery key. Could not reset passphrase.');
  }

  const nextPassphraseSlot = await wrapDekIntoSlot(extractableDek, newPassphrase);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', extractableDek));
  const nonExtractableDek = await crypto.subtle.importKey(
    'raw',
    raw as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  raw.fill(0);

  return {
    keyring: {
      ...keyring,
      passphrase: nextPassphraseSlot
    },
    dek: nonExtractableDek
  };
}

export async function encryptPayload(
  dek: CryptoKey,
  payload: unknown,
  options: { aad: string; kid: string }
): Promise<E2eeEnvelope> {
  const jsonBytes = textEncoder.encode(JSON.stringify(payload));
  const { bytes, comp } = await gzipCompress(jsonBytes);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: textEncoder.encode(options.aad) as BufferSource
    },
    dek,
    bytes as BufferSource
  );
  return {
    __e2ee: 1,
    alg: 'AES-GCM-256',
    comp,
    kid: options.kid,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertext))
  };
}

export async function decryptPayload<T = unknown>(
  dek: CryptoKey,
  envelope: E2eeEnvelope,
  options: { aad: string }
): Promise<T> {
  const iv = base64ToBytes(envelope.iv);
  const ct = base64ToBytes(envelope.ct);
  const plainBuf = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: textEncoder.encode(options.aad) as BufferSource
    },
    dek,
    ct as BufferSource
  );
  let bytes: Uint8Array = new Uint8Array(plainBuf);
  if (envelope.comp === 'gzip') {
    bytes = await gzipDecompress(bytes);
  }
  return JSON.parse(textDecoder.decode(bytes)) as T;
}

export function buildKeyAad(userId: string, key: string): string {
  return `${userId}:${key}`;
}
