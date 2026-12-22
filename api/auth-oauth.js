import { checkRateLimit, isSameOriginRequest } from '../local-notifier/authGuard.mjs';
import {
  ALLOWED_OAUTH_PROVIDERS,
  buildPkceStateCookie,
  buildRefreshCookie,
  buildSupabaseAuthorizeUrl,
  generateOAuthState,
  generatePkcePair,
  getClientRateKey,
  isVerifiedOAuthUser,
  readPkceStateCookie,
  resolveAllowedRedirectTo,
  timingSafeEqualStrings,
  toSafeOAuthClientSession
} from '../local-notifier/oauthPkce.mjs';
import { normalizeSupabaseUrl } from '../local-notifier/ttlCache.mjs';

const MAX_CODE_CHARS = 1024;
const MAX_STATE_CHARS = 256;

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

  const rateKey = getClientRateKey(req);
  if (!checkRateLimit('oauth-auth', rateKey, 20)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Please wait a bit.' });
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
    if (action === 'start') {
      const provider = typeof body?.provider === 'string' ? body.provider.trim().toLowerCase() : '';
      if (!ALLOWED_OAUTH_PROVIDERS.has(provider)) {
        res.status(400).json({ error: 'Unsupported OAuth provider.' });
        return;
      }

      const redirectTo = resolveAllowedRedirectTo(req, body?.redirectTo);
      if (!redirectTo) {
        res.status(400).json({ error: 'Invalid redirect URL.' });
        return;
      }

      const { verifier, challenge } = generatePkcePair();
      const state = generateOAuthState();

      // Attach state in callback URL so we can verify it in constant time on return.
      const callbackWithState = `${redirectTo}?oauth_state=${encodeURIComponent(state)}`;
      const authorizeUrl = buildSupabaseAuthorizeUrl({
        supabaseUrl,
        provider,
        codeChallenge: challenge,
        redirectTo: callbackWithState
      });

      res.setHeader(
        'Set-Cookie',
        buildPkceStateCookie(req, {
          state,
          verifier,
          provider,
          issuedAt: Date.now()
        })
      );
      res.status(200).json({ ok: true, authorizeUrl, provider });
      return;
    }

    if (action === 'exchange') {
      // Single-use cookie: always clear immediately so auth codes/verifiers cannot be replayed.
      const clearPkce = buildPkceStateCookie(req, null, true);
      const pkce = readPkceStateCookie(req);

      const code = typeof body?.code === 'string' ? body.code.trim() : '';
      const state = typeof body?.state === 'string' ? body.state.trim() : '';
      if (!code || code.length > MAX_CODE_CHARS || !state || state.length > MAX_STATE_CHARS) {
        res.setHeader('Set-Cookie', clearPkce);
        res.status(400).json({ error: 'Invalid OAuth callback parameters.' });
        return;
      }

      if (!pkce || !timingSafeEqualStrings(pkce.state, state)) {
        res.setHeader('Set-Cookie', clearPkce);
        res.status(403).json({ error: 'OAuth session check failed. Please try signing in again.' });
        return;
      }

      const upstream = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=pkce`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey
        },
        body: JSON.stringify({
          auth_code: code,
          code_verifier: pkce.verifier
        })
      });
      const data = await upstream.json().catch(() => ({}));

      if (!upstream.ok || !data?.access_token) {
        res.setHeader('Set-Cookie', clearPkce);
        res.status(upstream.status >= 400 && upstream.status < 500 ? 401 : 503).json({
          error: 'Could not complete sign-in. Please try again.'
        });
        return;
      }

      if (!isVerifiedOAuthUser(data.user, pkce.provider)) {
        res.setHeader('Set-Cookie', [clearPkce, buildRefreshCookie(req, '', true)]);
        res.status(403).json({
          error: 'Please verify your email address with your provider before signing in.'
        });
        return;
      }

      const cookies = [clearPkce];
      if (data.refresh_token) {
        cookies.push(buildRefreshCookie(req, data.refresh_token, false));
      }
      res.setHeader('Set-Cookie', cookies);
      res.status(200).json({ ok: true, ...toSafeOAuthClientSession(data) });
      return;
    }

    res.status(400).json({ error: 'Unsupported OAuth action' });
  } catch {
    res.status(500).json({ error: 'Authentication service error' });
  }
}
