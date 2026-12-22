# Identity-Only Google & Microsoft Sign-In Setup Checklist

This covers **identity-only login** (`openid email profile`). It does **not** request Gmail, Outlook, or Calendar permissions, and stores **no** Google/Microsoft provider tokens.

## 1. Google Cloud Console (OAuth 2.0 Client)
- Create an OAuth 2.0 Client ID (**Web application**).
- Authorized JavaScript origins: `https://karthik-productivity-app.vercel.app`
- Authorized redirect URI: `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
- Scopes: keep only `openid`, `email`, `profile`.

## 2. Microsoft Entra ID / Azure App Registration
- Register a Web application supporting personal & work accounts as desired.
- Redirect URI: `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
- Under **Token configuration → Add optional claim → ID**, enable **`xms_edov`** so email ownership verification is passed to Supabase (prevents unverified org email takeover).
- Scopes: keep only `openid`, `email`, `profile`.

## 3. Supabase Auth Dashboard
- Under **Authentication → Providers**, enable **Google** and **Azure** with their Client ID & Secret.
- Under **Authentication → URL Configuration**:
  - Site URL: `https://karthik-productivity-app.vercel.app`
  - Redirect URLs allowlist: `https://karthik-productivity-app.vercel.app/auth/callback`
- Keep **Confirm email** enabled so automatic identity linking applies only to verified addresses.

## 4. Application Architecture
- `local-notifier/oauthPkce.mjs` — PKCE `S256`, constant-time `state` check, strict redirect allowlist, verified-email & `xms_edov` guard, provider-token stripping.
- `api/auth-oauth.js` — isolated `POST /api/auth-oauth` (`start` / `exchange`), single-use `HttpOnly` PKCE cookie, reuses `pg_sb_rt` `HttpOnly` refresh cookie.
- Cost: **$0 extra** on Supabase (0 DB reads/writes), **$0** Gemini, 2 tiny Vercel invocations per sign-in click.
