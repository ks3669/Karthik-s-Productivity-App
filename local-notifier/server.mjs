import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildNotificationContent,
  getDueOccurrence,
  sendMacNotification
} from './scheduler.mjs';
import { generateAiBriefing } from './briefing.mjs';
import { generateGmailActionReminders } from './gmailExtractor.mjs';
import { generatePrettifiedNote } from './prettify.mjs';
import { createLocalAuthVault } from './authVault.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(ROOT_DIR, '.playground-data');

const REMINDERS_FILE = path.join(DATA_DIR, 'reminders.json');
const NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const NOTIFIED_FILE = path.join(DATA_DIR, 'notified.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BRIEFING_CACHE_FILE = path.join(DATA_DIR, 'briefing-cache.json');

const PORT = Number(process.env.PORT || 8765);
const CHECK_INTERVAL_MS = 15_000;
const SESSION_COOKIE_NAME = 'pg_local_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const authVault = createLocalAuthVault(DATA_DIR);

function parseCookieHeader(req, name) {
  const rawCookie = req.headers.cookie || '';
  const parts = rawCookie.split('; ');
  const prefix = `${encodeURIComponent(name)}=`;
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

function makeSessionSetCookie(token) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; SameSite=Lax`;
}

function makeSessionClearCookie() {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function readReminders() {
  const data = readJson(REMINDERS_FILE, []);
  return Array.isArray(data) ? data : [];
}

function readNotifiedKeys() {
  const data = readJson(NOTIFIED_FILE, []);
  return Array.isArray(data) ? data : [];
}

function readSettings() {
  const data = readJson(SETTINGS_FILE, { alertsEnabled: true });
  return { alertsEnabled: data.alertsEnabled !== false };
}

function addNotifiedKeys(keys) {
  if (!keys.length) return;
  const set = new Set(readNotifiedKeys());
  keys.forEach((k) => set.add(k));
  writeJson(NOTIFIED_FILE, Array.from(set).slice(-300));
}

async function checkDueReminders() {
  const settings = readSettings();
  if (!settings.alertsEnabled) return [];

  const reminders = readReminders();
  const notified = new Set(readNotifiedKeys());
  const now = new Date();
  const fired = [];

  for (const rem of reminders) {
    const due = getDueOccurrence(rem, now);
    if (due && !notified.has(due.occurrenceKey)) {
      const content = buildNotificationContent(rem);
      const res = await sendMacNotification(content);
      addNotifiedKeys([due.occurrenceKey]);
      fired.push({ occurrenceKey: due.occurrenceKey, ...content, ...res });
    }
  }
  return fired;
}

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};

function isAllowedLocalRequest(req) {
  const host = String(req.headers.host || '').trim().toLowerCase();
  const hostMatch = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host);
  if (!hostMatch) return false;

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(String(origin));
      if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5_000_000) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(reqPath, res) {
  let cleanPath = reqPath.split('?')[0];
  if (cleanPath === '/') cleanPath = '/index.html';

  const safePath = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('dist/index.html not found. Run npm run build first.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl =
    ext === '.html' || path.basename(filePath) === 'sw.js'
      ? 'no-cache, no-store, must-revalidate'
      : 'public, max-age=31536000, immutable';

  res.writeHead(200, {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': contentType,
    'Cache-Control': cacheControl
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath.startsWith('/api/') && !isAllowedLocalRequest(req)) {
    return sendJson(res, 403, { error: 'Forbidden origin' });
  }

  try {
    if (req.method === 'GET' && urlPath === '/api/auth/session') {
      const token = parseCookieHeader(req, SESSION_COOKIE_NAME);
      const user = authVault.getSession(token);
      return sendJson(res, 200, { ok: true, user });
    }

    if (req.method === 'POST' && urlPath === '/api/auth/signup') {
      const body = await parseBody(req);
      try {
        const { user, sessionToken } = await authVault.signUp(body);
        return sendJson(
          res,
          201,
          { ok: true, user },
          { 'Set-Cookie': makeSessionSetCookie(sessionToken) }
        );
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, {
          error: err?.message || 'Sign up failed.'
        });
      }
    }

    if (req.method === 'POST' && urlPath === '/api/auth/signin') {
      const body = await parseBody(req);
      try {
        const { user, sessionToken } = await authVault.signIn(body);
        return sendJson(
          res,
          200,
          { ok: true, user },
          { 'Set-Cookie': makeSessionSetCookie(sessionToken) }
        );
      } catch (err) {
        return sendJson(res, err?.statusCode || 401, {
          error: err?.message || 'Sign in failed.'
        });
      }
    }

    if (req.method === 'POST' && urlPath === '/api/auth/signout') {
      const token = parseCookieHeader(req, SESSION_COOKIE_NAME);
      authVault.signOut(token);
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': makeSessionClearCookie() });
    }

    if (req.method === 'GET' && urlPath === '/api/workspace') {
      const token = parseCookieHeader(req, SESSION_COOKIE_NAME);
      const user = authVault.getSession(token);
      if (!user) {
        return sendJson(res, 401, { error: 'Not authenticated' });
      }
      const kv = authVault.readUserWorkspace(user.id);
      return sendJson(res, 200, { ok: true, kv });
    }

    if (req.method === 'PUT' && urlPath === '/api/workspace') {
      const token = parseCookieHeader(req, SESSION_COOKIE_NAME);
      const user = authVault.getSession(token);
      if (!user) {
        return sendJson(res, 401, { error: 'Not authenticated' });
      }
      const body = await parseBody(req);
      if (!body || typeof body.kv !== 'object') {
        return sendJson(res, 400, { error: 'kv object required' });
      }
      authVault.writeUserWorkspace(user.id, body.kv);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && urlPath === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        platform: process.platform,
        remindersCount: readReminders().length,
        alertsEnabled: readSettings().alertsEnabled
      });
    }

    if (req.method === 'GET' && urlPath === '/api/reminders') {
      return sendJson(res, 200, {
        reminders: readReminders(),
        notifiedKeys: readNotifiedKeys(),
        alertsEnabled: readSettings().alertsEnabled
      });
    }

    if (req.method === 'PUT' && urlPath === '/api/reminders') {
      const body = await parseBody(req);
      if (Array.isArray(body.reminders)) {
        writeJson(REMINDERS_FILE, body.reminders);
        const fired = await checkDueReminders();
        return sendJson(res, 200, { ok: true, fired });
      }
      return sendJson(res, 400, { error: 'reminders array required' });
    }

    if (req.method === 'GET' && urlPath === '/api/notes') {
      const notes = readJson(NOTES_FILE, []);
      return sendJson(res, 200, { notes: Array.isArray(notes) ? notes : [] });
    }

    if (req.method === 'PUT' && urlPath === '/api/notes') {
      const body = await parseBody(req);
      if (Array.isArray(body.notes)) {
        writeJson(NOTES_FILE, body.notes);
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 400, { error: 'notes array required' });
    }

    if (req.method === 'POST' && urlPath === '/api/pomodoro/notify') {
      const body = await parseBody(req);
      const title = typeof body.title === 'string' ? body.title : '🍅 Focus sprint complete!';
      const bodyText = typeof body.body === 'string' ? body.body : 'Time for a break.';
      const result = await sendMacNotification({
        title,
        subtitle: 'Focus Timer',
        body: bodyText
      });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (req.method === 'POST' && urlPath === '/api/briefing') {
      const body = await parseBody(req);
      if (!body || !body.payload || typeof body.fingerprint !== 'string') {
        return sendJson(res, 400, { error: 'payload and fingerprint required' });
      }
      const cached = readJson(BRIEFING_CACHE_FILE, null);
      if (!body.force && cached && cached.fingerprint === body.fingerprint && cached.briefing) {
        return sendJson(res, 200, { ok: true, available: true, cached: true, briefing: cached.briefing });
      }
      const generated = await generateAiBriefing(body.payload);
      if (!generated) {
        return sendJson(res, 200, { ok: true, available: false });
      }
      writeJson(BRIEFING_CACHE_FILE, {
        fingerprint: body.fingerprint,
        briefing: generated,
        cachedAt: Date.now()
      });
      return sendJson(res, 200, { ok: true, available: true, cached: false, briefing: generated });
    }

    if (req.method === 'POST' && urlPath === '/api/prettify') {
      const body = await parseBody(req);
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      const todayIso = typeof body?.todayIso === 'string' ? body.todayIso.trim() : '';
      if (!text) {
        return sendJson(res, 400, { error: 'text required' });
      }
      if (text.length > 6000) {
        return sendJson(res, 413, { error: 'Select up to 6,000 characters to format at a time.' });
      }
      const generated = await generatePrettifiedNote({
        todayIso,
        title,
        text
      });
      if (!generated) {
        return sendJson(res, 200, { ok: true, available: false });
      }
      return sendJson(res, 200, { ok: true, available: true, cached: false, result: generated });
    }

    if (req.method === 'POST' && urlPath === '/api/gmail-extract') {
      const body = await parseBody(req);
      const todayIso = typeof body?.todayIso === 'string' ? body.todayIso.trim() : '';
      const emails = Array.isArray(body?.emails) ? body.emails.slice(0, 20) : [];
      if (emails.length === 0) {
        return sendJson(res, 400, { error: 'emails array required' });
      }
      const generated = await generateGmailActionReminders({ todayIso, emails });
      if (!generated) {
        return sendJson(res, 200, { ok: true, available: false });
      }
      return sendJson(res, 200, { ok: true, available: true, cached: false, result: generated });
    }

    if (req.method === 'PUT' && urlPath === '/api/alerts/settings') {
      const body = await parseBody(req);
      const next = { alertsEnabled: Boolean(body.alertsEnabled) };
      writeJson(SETTINGS_FILE, next);
      if (next.alertsEnabled) {
        await checkDueReminders();
      }
      return sendJson(res, 200, { ok: true, ...next });
    }

    if (req.method === 'POST' && urlPath === '/api/alerts/ack') {
      const body = await parseBody(req);
      if (typeof body.occurrenceKey === 'string' && body.occurrenceKey) {
        addNotifiedKeys([body.occurrenceKey]);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && urlPath === '/api/alerts/test') {
      const body = await parseBody(req);
      const sample = body.reminder || {
        id: 'test_mac',
        title: 'Test Reminder from Mac Notifier',
        tag: 'Today',
        schedule: { date: null, time: '18:00', repeat: 'daily' },
        subReminders: [
          { id: '1', title: 'Works even when browser is closed', completed: false }
        ]
      };
      const content = buildNotificationContent(sample);
      const result = await sendMacNotification(content);
      return sendJson(res, 200, { ok: true, ...content, ...result });
    }

    return serveStatic(req.url || '/', res);
  } catch {
    return sendJson(res, 500, { error: 'Internal server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Productivity Hub local server + Mac notifier listening on http://localhost:${PORT}/`);
  void checkDueReminders();
  setInterval(() => {
    void checkDueReminders();
  }, CHECK_INTERVAL_MS);
});
