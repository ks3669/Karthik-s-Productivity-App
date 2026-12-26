const PBKDF2_ITERATIONS = 150_000;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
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

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    // The loop bound and the equal lengths above guarantee both bytes exist.
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export interface PasswordRules {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
}

export interface PasswordStrengthReport {
  valid: boolean;
  score: number;
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  rules: PasswordRules;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthReport {
  const rules: PasswordRules = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSymbol: /[^A-Za-z0-9\s]/.test(password)
  };

  const score = Object.values(rules).filter(Boolean).length;
  const valid = score === 5;
  const label =
    score <= 2 ? 'Weak' : score === 3 ? 'Fair' : score === 4 ? 'Good' : 'Strong';

  return { valid, score, label, rules };
}

export function validateUsername(raw: string): { valid: boolean; value: string; error?: string } {
  const value = raw.trim();
  if (value.length < 3) {
    return { valid: false, value, error: 'Username must be at least 3 characters.' };
  }
  if (value.length > 24) {
    return { valid: false, value, error: 'Username must be 24 characters or fewer.' };
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) {
    return {
      valid: false,
      value,
      error: 'Username can only use letters, numbers, underscores, hyphens, or dots.'
    };
  }
  return { valid: true, value };
}

export function validateEmail(raw: string): { valid: boolean; value: string; error?: string } {
  const value = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
    return { valid: false, value, error: 'Please enter a valid email address.' };
  }
  return { valid: true, value };
}

export interface PasswordDigest {
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  saltBase64: string;
  hashBase64: string;
}

export async function hashPassword(
  password: string,
  existingSalt?: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<PasswordDigest> {
  const salt = existingSalt ?? crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );

  return {
    algorithm: 'PBKDF2-SHA256',
    iterations,
    saltBase64: bytesToBase64(salt),
    hashBase64: bytesToBase64(new Uint8Array(bits))
  };
}

export async function verifyPassword(
  password: string,
  digest: PasswordDigest
): Promise<boolean> {
  const salt = base64ToBytes(digest.saltBase64);
  const candidate = await hashPassword(password, salt, digest.iterations);
  return constantTimeEqual(
    base64ToBytes(candidate.hashBase64),
    base64ToBytes(digest.hashBase64)
  );
}

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM-256';
  ivBase64: string;
  ciphertextBase64: string;
}

export async function generateVaultAesKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // Non-exportable key stored natively inside IndexedDB.
    ['encrypt', 'decrypt']
  );
}

export async function encryptJsonWithKey(
  key: CryptoKey,
  payload: unknown
): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = textEncoder.encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );
  return {
    v: 1,
    alg: 'AES-GCM-256',
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(encrypted))
  };
}

export async function decryptJsonWithKey<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope
): Promise<T> {
  const iv = base64ToBytes(envelope.ivBase64);
  const ciphertext = base64ToBytes(envelope.ciphertextBase64);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return JSON.parse(textDecoder.decode(plainBuf)) as T;
}

export function generateOpaqueToken(byteLength = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
