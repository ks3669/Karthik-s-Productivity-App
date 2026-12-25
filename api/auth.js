import {
  checkRateLimit,
  isSameOriginRequest,
  normalizeEmailInput
} from '../local-notifier/authGuard.mjs';
import { getClientRateKey } from '../local-notifier/oauthPkce.mjs';
import { normalizeSupabaseUrl } from '../local-notifier/ttlCache.mjs';

const REFRESH_COOKIE_NAME = 'pg_sb_rt';
const REFRESH_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const NOT_REACHED = 'The sign-in service cannot be reached right now. Please try again in a few minutes.';
const TOO_OFTEN = 'Many tries in a short time. Please wait a few minutes.';
const NO_MAIL = 'No mail can be sent right now, so your account is not ready. Please try again in an hour.';

/** The sign-in service gives its reason in a sentence. */
function reasonIn(data) {
  const reason = data?.error_description || data?.msg;
  return typeof reason === 'string' ? reason : '';
}

/** Our project is restricted (402) or asleep (540). Then every question gets this answer, whoever asks. */
function isClosed(status) {
  return status === 402 || status === 540;
}

/**
 * Whether the "no" says nothing about the person: the project is closed, the service has a problem, or
 * something in front of it refused without a reason.
 */
function hasTrouble(status, said) {
  return isClosed(status) || status >= 500 || !said;
}

function parseCookieValue(req, name) {
  const raw = String(req?.headers?.cookie || '');
  if (!raw) return null;
  const prefix = `${encodeURIComponent(name)}=`;
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isSecureRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

function buildRefreshCookie(req, token, clear = false) {
  const securePart = isSecureRequest(req) ? '; Secure' : '';
  if (clear) {
    return `${REFRESH_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0${securePart}`;
  }
  return `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=${REFRESH_MAX_AGE_SECONDS}${securePart}`;
}

function toSafeClientSession(payload) {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt =
    typeof payload?.expires_at === 'number'
      ? payload.expires_at
      : typeof payload?.expires_in === 'number'
        ? nowSec + payload.expires_in
        : undefined;

  return {
    access_token: typeof payload?.access_token === 'string' ? payload.access_token : '',
    expires_in: typeof payload?.expires_in === 'number' ? payload.expires_in : undefined,
    expires_at: expiresAt,
    user: payload?.user
      ? {
          id: payload.user.id,
          email: payload.user.email,
          created_at: payload.user.created_at,
          user_metadata: payload.user.user_metadata
            ? { username: payload.user.user_metadata.username }
            : undefined
        }
      : undefined
  };
}

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!isSameOriginRequest(req)) {
    res.status(403).json({ error: 'Cross-site request denied' });
    return;
  }

  const supabaseUrl = normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const supabaseAnonKey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    res.status(503).json({ error: 'Authentication unavailable' });
    return;
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }

  const action = typeof body?.action === 'string' ? body.action.trim() : '';

  try {
    if (action === 'signin') {
      const email = normalizeEmailInput(body?.email);
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const upstream = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey
        },
        body: JSON.stringify({ email, password })
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok || !data?.access_token) {
        const said = reasonIn(data);
        if (data?.error_code === 'email_not_confirmed' || /email not confirmed/i.test(said)) {
          res.status(upstream.status).json({
            error: 'Your address is not confirmed yet. Press the link in the mail first.',
            code: 'address_not_confirmed'
          });
        } else if (upstream.status === 429) {
          res.status(429).json({ error: TOO_OFTEN });
        } else if (hasTrouble(upstream.status, said)) {
          res.status(503).json({ error: NOT_REACHED });
        } else if (/invalid login credentials/i.test(said)) {
          res.status(upstream.status).json({ error: 'Invalid email or password.', code: 'wrong_password' });
        } else {
          res.status(upstream.status).json({ error: said });
        }
        return;
      }

      if (data.refresh_token) {
        res.setHeader('Set-Cookie', buildRefreshCookie(req, data.refresh_token, false));
      }
      res.status(200).json({ ok: true, ...toSafeClientSession(data) });
      return;
    }

    if (action === 'signup') {
      const email = normalizeEmailInput(body?.email);
      const password = typeof body?.password === 'string' ? body.password : '';
      const username = typeof body?.username === 'string' ? body.username.trim().slice(0, 24) : '';
      if (!email || !password || !username) {
        res.status(400).json({ error: 'Username, email, and password are required.' });
        return;
      }

      const upstream = await fetch(`${supabaseUrl}/auth/v1/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey
        },
        body: JSON.stringify({ email, password, data: { username } })
      });
      const data = await upstream.json().catch(() => ({}));
      const said = reasonIn(data);
      // Asked twice within a minute: the first mail is on its way, so the answer is the same.
      const justSent = upstream.status === 429 && /after \d+ seconds?/i.test(said);
      if (!upstream.ok && !justSent) {
        if (/database error saving new user/i.test(said)) {
          res.status(409).json({
            error: 'This username is taken. Please choose another one.',
            code: 'username_taken'
          });
        } else if (
          ['over_email_send_rate_limit', 'email_address_not_authorized'].includes(data?.error_code) ||
          /error sending confirmation/i.test(said)
        ) {
          res.status(503).json({ error: NO_MAIL });
        } else if (upstream.status === 429) {
          res.status(429).json({ error: TOO_OFTEN });
        } else if (upstream.status > 500 && !isClosed(upstream.status)) {
          // Somebody on the way gave up waiting, so nobody knows what became of the account.
          res.status(503).json({ error: NOT_REACHED, code: 'no_answer' });
        } else if (hasTrouble(upstream.status, said)) {
          res.status(503).json({ error: NOT_REACHED });
        } else {
          res.status(upstream.status).json({ error: said });
        }
        return;
      }

      // The address has to be confirmed first. Nothing about the account is said before that.
      if (!data.access_token) {
        res.status(200).json({ ok: true, needsConfirmation: true });
        return;
      }

      if (data.refresh_token) {
        res.setHeader('Set-Cookie', buildRefreshCookie(req, data.refresh_token, false));
      }
      res.status(200).json({ ok: true, needsConfirmation: false, ...toSafeClientSession(data) });
      return;
    }

    if (action === 'resend') {
      const email = normalizeEmailInput(body?.email);
      if (!email) {
        res.status(400).json({ error: 'Email is required.' });
        return;
      }
      if (!checkRateLimit('auth-resend', getClientRateKey(req), 10)) {
        res.status(429).json({ error: TOO_OFTEN });
        return;
      }

      const upstream = await fetch(`${supabaseUrl}/auth/v1/resend`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey
        },
        body: JSON.stringify({ type: 'signup', email })
      });
      if (isClosed(upstream.status)) {
        res.status(503).json({ error: NOT_REACHED });
        return;
      }
      // Everything else may depend on the address, so the answer is the same for all of them.
      res.status(200).json({ ok: true });
      return;
    }

    if (action === 'refresh') {
      const cookieToken = parseCookieValue(req, REFRESH_COOKIE_NAME);
      const legacyToken =
        !cookieToken && typeof body?.legacyRefreshToken === 'string'
          ? body.legacyRefreshToken.trim()
          : '';
      const refreshToken = cookieToken || legacyToken;

      if (!refreshToken) {
        res.status(401).json({ error: 'No active session.' });
        return;
      }

      const upstream = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey
        },
        body: JSON.stringify({ refresh_token: refreshToken })
      });
      const data = await upstream.json().catch(() => ({}));

      if (!upstream.ok || !data?.access_token) {
        if (upstream.status === 400 || upstream.status === 401) {
          res.setHeader('Set-Cookie', buildRefreshCookie(req, '', true));
          res.status(401).json({ error: 'Session expired.' });
          return;
        }
        res.status(503).json({ error: 'Authentication service temporarily unavailable.' });
        return;
      }

      if (data.refresh_token) {
        res.setHeader('Set-Cookie', buildRefreshCookie(req, data.refresh_token, false));
      }
      res.status(200).json({ ok: true, ...toSafeClientSession(data) });
      return;
    }

    if (action === 'set-username') {
      const authHeader = String(req.headers?.authorization || '');
      const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!accessToken) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) {
        res.status(400).json({
          error:
            'Username must be 3–24 characters using only letters, numbers, underscores, hyphens, or dots.'
        });
        return;
      }

      const upstream = await fetch(`${supabaseUrl}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ data: { username } })
      });
      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok || !data?.id) {
        const msg = String(data?.error_description || data?.msg || data?.message || '');
        if (/duplicate|unique|23505|database error updating user|database error saving user/i.test(msg)) {
          res.status(409).json({
            error: 'That username is already taken. Please choose another.'
          });
          return;
        }
        res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 503).json({
          error: 'Could not save username right now. Please try again.'
        });
        return;
      }

      res.status(200).json({
        ok: true,
        user: {
          id: data.id,
          email: data.email,
          created_at: data.created_at,
          user_metadata: { username }
        }
      });
      return;
    }

    if (action === 'signout' || action === 'end-link') {
      // A link from a mail opens a session of its own. Whoever is signed in in this browser stays signed in.
      const isLink = action === 'end-link';
      const scope = isLink || body?.scope === 'local' ? 'local' : 'global';
      const authHeader = String(req.headers?.authorization || '');
      const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!isLink) res.setHeader('Set-Cookie', buildRefreshCookie(req, '', true));

      let confirmed = false;
      if (accessToken) {
        const upstream = await fetch(`${supabaseUrl}/auth/v1/logout?scope=${scope}`, {
          method: 'POST',
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${accessToken}`
          }
        }).catch(() => null);
        confirmed = Boolean(upstream?.ok);
      }
      res.status(200).json({ ok: true, confirmed });
      return;
    }

    res.status(400).json({ error: 'Unsupported auth action' });
  } catch {
    // The question for a new account may have arrived before the connection broke.
    res.status(500).json({ error: NOT_REACHED, ...(action === 'signup' && { code: 'no_answer' }) });
  }
}
