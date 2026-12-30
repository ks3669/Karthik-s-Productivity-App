import { openDB, type IDBPDatabase } from 'idb';
import { uid } from '../utils/uid';
import type { AuthAdapter, AuthUser, SignInInput, SignUpInput } from './AuthAdapter';
import { cleanCalledName } from './calledName';
import {
  deleteCookie,
  getCookie,
  SESSION_COOKIE_NAME,
  setCookie
} from './cookies';
import {
  decryptJsonWithKey,
  encryptJsonWithKey,
  evaluatePasswordStrength,
  generateOpaqueToken,
  generateVaultAesKey,
  hashPassword,
  validateEmail,
  validateUsername,
  verifyPassword,
  type EncryptedEnvelope,
  type PasswordDigest
} from './crypto';

const AUTH_DB_NAME = 'karthik-playground-auth-db';
const AUTH_DB_VERSION = 1;
const KEY_STORE = 'keys';
const ACCOUNT_STORE = 'accounts';
const SESSION_STORE = 'sessions';
const VAULT_KEY_ID = 'vault_aes_256';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

interface StoredAccountRecord {
  id: string;
  usernameLower: string;
  emailLower: string;
  digest: PasswordDigest;
  encryptedProfile: EncryptedEnvelope;
  createdAt: number;
}

interface EncryptedProfilePayload {
  id: string;
  username: string;
  called?: string;
  email: string;
  createdAt: number;
}

interface StoredSessionRecord {
  tokenHash: string;
  encryptedSession: EncryptedEnvelope;
  expiresAt: number;
}

interface SessionPayload {
  userId: string;
  issuedAt: number;
}

let authDbPromise: Promise<IDBPDatabase> | null = null;

function getAuthDb(): Promise<IDBPDatabase> {
  if (!authDbPromise) {
    authDbPromise = openDB(AUTH_DB_NAME, AUTH_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(KEY_STORE)) {
          db.createObjectStore(KEY_STORE);
        }
        if (!db.objectStoreNames.contains(ACCOUNT_STORE)) {
          const accounts = db.createObjectStore(ACCOUNT_STORE, { keyPath: 'id' });
          accounts.createIndex('by_email', 'emailLower', { unique: true });
          accounts.createIndex('by_username', 'usernameLower', { unique: true });
        }
        if (!db.objectStoreNames.contains(SESSION_STORE)) {
          db.createObjectStore(SESSION_STORE, { keyPath: 'tokenHash' });
        }
      }
    });
  }
  return authDbPromise;
}

async function getOrCreateVaultKey(db: IDBPDatabase): Promise<CryptoKey> {
  const existing = (await db.get(KEY_STORE, VAULT_KEY_ID)) as CryptoKey | undefined;
  if (existing) return existing;
  const fresh = await generateVaultAesKey();
  await db.put(KEY_STORE, fresh, VAULT_KEY_ID);
  return fresh;
}

async function sha256Hex(raw: string): Promise<string> {
  const encoded = new TextEncoder().encode(raw);
  const buf = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function createSessionForUser(
  db: IDBPDatabase,
  vaultKey: CryptoKey,
  userId: string
): Promise<void> {
  const rawToken = generateOpaqueToken(28);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  const encryptedSession = await encryptJsonWithKey(vaultKey, {
    userId,
    issuedAt: Date.now()
  } satisfies SessionPayload);

  const record: StoredSessionRecord = {
    tokenHash,
    encryptedSession,
    expiresAt
  };
  await db.put(SESSION_STORE, record);
  setCookie(SESSION_COOKIE_NAME, rawToken, SESSION_TTL_SECONDS);
}

/**
 * High-security localhost authentication adapter backed by IndexedDB + Web Crypto:
 * - Passwords hashed with salted PBKDF2-SHA256 (150,000 iterations)
 * - Profiles and session payloads encrypted via non-exportable AES-GCM-256 key
 * - Session tokens stored only as SHA-256 digests alongside a persistent browser cookie
 */
export const localCryptoAuthAdapter: AuthAdapter = {
  providerName: 'local-encrypted',

  async getSession(): Promise<AuthUser | null> {
    const rawToken = getCookie(SESSION_COOKIE_NAME);
    if (!rawToken) return null;

    try {
      const db = await getAuthDb();
      const tokenHash = await sha256Hex(rawToken);
      const sess = (await db.get(SESSION_STORE, tokenHash)) as StoredSessionRecord | undefined;
      if (!sess || sess.expiresAt < Date.now()) {
        if (sess) await db.delete(SESSION_STORE, tokenHash);
        deleteCookie(SESSION_COOKIE_NAME);
        return null;
      }

      const vaultKey = await getOrCreateVaultKey(db);
      const payload = await decryptJsonWithKey<SessionPayload>(vaultKey, sess.encryptedSession);
      const account = (await db.get(ACCOUNT_STORE, payload.userId)) as
        | StoredAccountRecord
        | undefined;
      if (!account) {
        deleteCookie(SESSION_COOKIE_NAME);
        return null;
      }

      const profile = await decryptJsonWithKey<EncryptedProfilePayload>(
        vaultKey,
        account.encryptedProfile
      );
      return {
        id: profile.id,
        username: profile.username,
        called: profile.called,
        email: profile.email,
        createdAt: profile.createdAt,
        provider: 'local-encrypted'
      };
    } catch {
      deleteCookie(SESSION_COOKIE_NAME);
      return null;
    }
  },

  async signUp(input: SignUpInput): Promise<AuthUser> {
    const uCheck = validateUsername(input.username);
    if (!uCheck.valid) throw new Error(uCheck.error || 'Invalid username.');

    const eCheck = validateEmail(input.email);
    if (!eCheck.valid) throw new Error(eCheck.error || 'Invalid email.');

    const pCheck = evaluatePasswordStrength(input.password);
    if (!pCheck.valid) {
      throw new Error(
        'Password must be at least 8 characters and include uppercase, lowercase, a number, and a symbol.'
      );
    }

    const db = await getAuthDb();
    const existingByEmail = await db.getFromIndex(ACCOUNT_STORE, 'by_email', eCheck.value);
    if (existingByEmail) {
      throw new Error('An account with that email already exists.');
    }

    const usernameLower = uCheck.value.toLowerCase();
    const existingByUsername = await db.getFromIndex(
      ACCOUNT_STORE,
      'by_username',
      usernameLower
    );
    if (existingByUsername) {
      throw new Error('That username is already taken.');
    }

    const vaultKey = await getOrCreateVaultKey(db);
    const digest = await hashPassword(input.password);
    const createdAt = Date.now();
    const id = uid();

    const called = cleanCalledName(input.called) || undefined;
    const profilePayload: EncryptedProfilePayload = {
      id,
      username: uCheck.value,
      called,
      email: eCheck.value,
      createdAt
    };
    const encryptedProfile = await encryptJsonWithKey(vaultKey, profilePayload);

    const record: StoredAccountRecord = {
      id,
      usernameLower,
      emailLower: eCheck.value,
      digest,
      encryptedProfile,
      createdAt
    };

    await db.put(ACCOUNT_STORE, record);
    await createSessionForUser(db, vaultKey, id);

    return {
      id,
      username: uCheck.value,
      called,
      email: eCheck.value,
      createdAt,
      provider: 'local-encrypted'
    };
  },

  async signIn(input: SignInInput): Promise<AuthUser> {
    const cleanId = input.identifier.trim().toLowerCase();
    if (!cleanId || !input.password) {
      throw new Error('Please enter your email or username and password.');
    }

    const db = await getAuthDb();
    const account = (
      cleanId.includes('@')
        ? await db.getFromIndex(ACCOUNT_STORE, 'by_email', cleanId)
        : await db.getFromIndex(ACCOUNT_STORE, 'by_username', cleanId)
    ) as StoredAccountRecord | undefined;

    if (!account) {
      throw new Error('Invalid email/username or password.');
    }

    const valid = await verifyPassword(input.password, account.digest);
    if (!valid) {
      throw new Error('Invalid email/username or password.');
    }

    const vaultKey = await getOrCreateVaultKey(db);
    await createSessionForUser(db, vaultKey, account.id);
    const profile = await decryptJsonWithKey<EncryptedProfilePayload>(
      vaultKey,
      account.encryptedProfile
    );

    return {
      id: profile.id,
      username: profile.username,
      called: profile.called,
      email: profile.email,
      createdAt: profile.createdAt,
      provider: 'local-encrypted'
    };
  },

  async signOut(): Promise<void> {
    const rawToken = getCookie(SESSION_COOKIE_NAME);
    deleteCookie(SESSION_COOKIE_NAME);
    if (!rawToken) return;
    try {
      const db = await getAuthDb();
      const tokenHash = await sha256Hex(rawToken);
      await db.delete(SESSION_STORE, tokenHash);
    } catch {
      // Ignore cleanup failures.
    }
  }
};
