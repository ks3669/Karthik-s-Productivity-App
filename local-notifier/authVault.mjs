import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeCalledName } from './authGuard.mjs';

const PBKDF2_ITERATIONS = 150_000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function sha256Hex(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

export function validateStrongPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9\s]/.test(password)
  );
}

export function validateUsernameServer(raw) {
  const value = String(raw || '').trim();
  if (value.length < 3 || value.length > 24 || !/^[A-Za-z0-9_.-]+$/.test(value)) {
    return null;
  }
  return value;
}

export function validateEmailServer(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
    return null;
  }
  return value;
}

function pbkdf2Async(password, salt, iterations = PBKDF2_ITERATIONS) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(password, salt, iterations, 32, 'sha256', (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

export function createLocalAuthVault(dataDir) {
  const MASTER_KEY_FILE = path.join(dataDir, 'auth-master.key');
  const USERS_FILE = path.join(dataDir, 'auth-users.json');
  const SESSIONS_FILE = path.join(dataDir, 'auth-sessions.json');
  const WORKSPACES_DIR = path.join(dataDir, 'users-kv');

  fs.mkdirSync(WORKSPACES_DIR, { recursive: true });

  function getOrCreateMasterKey() {
    if (fs.existsSync(MASTER_KEY_FILE)) {
      const hex = fs.readFileSync(MASTER_KEY_FILE, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const key = crypto.randomBytes(32);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(MASTER_KEY_FILE, key.toString('hex'), { mode: 0o600 });
    return key;
  }

  function encryptPayload(obj) {
    const key = getOrCreateMasterKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const json = Buffer.from(JSON.stringify(obj), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(json), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: 1,
      alg: 'AES-256-GCM',
      ivBase64: iv.toString('base64'),
      tagBase64: tag.toString('base64'),
      ciphertextBase64: ciphertext.toString('base64')
    };
  }

  function decryptPayload(envelope) {
    const key = getOrCreateMasterKey();
    const iv = Buffer.from(envelope.ivBase64, 'base64');
    const tag = Buffer.from(envelope.tagBase64, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertextBase64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  }

  function loadUsers() {
    const data = readJsonFile(USERS_FILE, { users: [] });
    return Array.isArray(data.users) ? data.users : [];
  }

  function saveUsers(users) {
    writeJsonFile(USERS_FILE, { users });
  }

  function loadSessions() {
    const data = readJsonFile(SESSIONS_FILE, { sessions: {} });
    return data.sessions && typeof data.sessions === 'object' ? data.sessions : {};
  }

  function saveSessions(sessions) {
    writeJsonFile(SESSIONS_FILE, { sessions });
  }

  function createSession(userId) {
    const rawToken = crypto.randomBytes(28).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const sessions = loadSessions();
    const now = Date.now();
    // Prune expired sessions lazily.
    for (const [k, rec] of Object.entries(sessions)) {
      if (!rec || rec.expiresAt < now) delete sessions[k];
    }
    sessions[tokenHash] = {
      userId,
      issuedAt: now,
      expiresAt: now + SESSION_TTL_MS
    };
    saveSessions(sessions);
    return rawToken;
  }

  return {
    async signUp({ username, called, email, password }) {
      const cleanUsername = validateUsernameServer(username);
      if (!cleanUsername) {
        const err = new Error('Username must be 3-24 characters (letters, numbers, _, -, .).');
        err.statusCode = 400;
        throw err;
      }
      const cleanEmail = validateEmailServer(email);
      if (!cleanEmail) {
        const err = new Error('Please enter a valid email address.');
        err.statusCode = 400;
        throw err;
      }
      if (!validateStrongPassword(password)) {
        const err = new Error(
          'Password must be at least 8 characters and include uppercase, lowercase, a number, and a symbol.'
        );
        err.statusCode = 400;
        throw err;
      }

      const users = loadUsers();
      const usernameLower = cleanUsername.toLowerCase();
      if (users.some((u) => u.emailLower === cleanEmail)) {
        const err = new Error('An account with that email already exists.');
        err.statusCode = 409;
        throw err;
      }
      if (users.some((u) => u.usernameLower === usernameLower)) {
        const err = new Error('That username is already taken.');
        err.statusCode = 409;
        throw err;
      }

      const salt = crypto.randomBytes(16);
      const hashBuf = await pbkdf2Async(password, salt);
      const id = `usr_${crypto.randomUUID()}`;
      const createdAt = Date.now();

      const cleanCalled = normalizeCalledName(called);
      const profile = {
        id,
        username: cleanUsername,
        ...(cleanCalled && { called: cleanCalled }),
        email: cleanEmail,
        createdAt
      };

      users.push({
        id,
        usernameLower,
        emailLower: cleanEmail,
        digest: {
          algorithm: 'PBKDF2-SHA256',
          iterations: PBKDF2_ITERATIONS,
          saltBase64: salt.toString('base64'),
          hashBase64: hashBuf.toString('base64')
        },
        encryptedProfile: encryptPayload(profile),
        createdAt
      });
      saveUsers(users);

      const sessionToken = createSession(id);
      return {
        user: { ...profile, provider: 'local-encrypted' },
        sessionToken
      };
    },

    async signIn({ identifier, password }) {
      const cleanId = String(identifier || '').trim().toLowerCase();
      if (!cleanId || typeof password !== 'string' || !password) {
        const err = new Error('Please enter your email or username and password.');
        err.statusCode = 400;
        throw err;
      }

      const users = loadUsers();
      const account = users.find((u) =>
        cleanId.includes('@') ? u.emailLower === cleanId : u.usernameLower === cleanId
      );
      if (!account) {
        const err = new Error('Invalid email/username or password.');
        err.statusCode = 401;
        throw err;
      }

      const salt = Buffer.from(account.digest.saltBase64, 'base64');
      const expected = Buffer.from(account.digest.hashBase64, 'base64');
      const candidate = await pbkdf2Async(password, salt, account.digest.iterations);
      if (
        candidate.length !== expected.length ||
        !crypto.timingSafeEqual(candidate, expected)
      ) {
        const err = new Error('Invalid email/username or password.');
        err.statusCode = 401;
        throw err;
      }

      const profile = decryptPayload(account.encryptedProfile);
      const sessionToken = createSession(account.id);
      return {
        user: { ...profile, provider: 'local-encrypted' },
        sessionToken
      };
    },

    getSession(rawToken) {
      if (!rawToken) return null;
      const sessions = loadSessions();
      const tokenHash = sha256Hex(rawToken);
      const sess = sessions[tokenHash];
      if (!sess || sess.expiresAt < Date.now()) {
        if (sess) {
          delete sessions[tokenHash];
          saveSessions(sessions);
        }
        return null;
      }
      const users = loadUsers();
      const account = users.find((u) => u.id === sess.userId);
      if (!account) return null;
      try {
        const profile = decryptPayload(account.encryptedProfile);
        return { ...profile, provider: 'local-encrypted' };
      } catch {
        return null;
      }
    },

    signOut(rawToken) {
      if (!rawToken) return;
      const sessions = loadSessions();
      const tokenHash = sha256Hex(rawToken);
      if (sessions[tokenHash]) {
        delete sessions[tokenHash];
        saveSessions(sessions);
      }
    },

    readUserWorkspace(userId) {
      const safeId = path.basename(String(userId || ''));
      if (!safeId) return {};
      const file = path.join(WORKSPACES_DIR, `${safeId}.enc.json`);
      const envelope = readJsonFile(file, null);
      if (!envelope) return {};
      try {
        const data = decryptPayload(envelope);
        return data && typeof data === 'object' ? data : {};
      } catch {
        return {};
      }
    },

    writeUserWorkspace(userId, kvMap) {
      const safeId = path.basename(String(userId || ''));
      if (!safeId) return;
      const file = path.join(WORKSPACES_DIR, `${safeId}.enc.json`);
      const encrypted = encryptPayload(kvMap && typeof kvMap === 'object' ? kvMap : {});
      writeJsonFile(file, encrypted);
    }
  };
}
