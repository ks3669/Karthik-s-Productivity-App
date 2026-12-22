# Identity-Only Google & Microsoft Sign-In Setup Checklist

This covers **identity-only login** (`openid email profile`). It does **not** request Gmail, Outlook, or Calendar permissions, and stores **no** Google/Microsoft provider tokens.

## 1. Google Cloud Console (OAuth 2.0 Client)
- Create an OAuth 2.0 Client ID (**Web application**).
- Authorized JavaScript origins: `https://karthik-productivity-app.vercel.app`
- Authorized redirect URI: `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
- Scopes: keep only `openid`, `email`, `profile`.
- Before switching the OAuth consent screen from **Testing** to **In Production**:
  - Verify ownership of `karthik-productivity-app.vercel.app` in **Google Search Console**.
  - Set the **Privacy Policy URL** to `https://karthik-productivity-app.vercel.app/privacy.html` (linked from the public homepage).
  - Ensure the app name (`Productivity Hub`) matches the homepage heading.

## 2. Microsoft Entra ID / Azure App Registration
- Register a Web application supporting personal & work accounts as desired.
- Redirect URI: `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
- Under **Token configuration → Add optional claim → ID**, enable **both `email` and `xms_edov`** (`xms_edov` is only emitted when `email` is also present; this lets Supabase verify email domain ownership and prevents unverified org email takeover).
- Scopes: keep only `openid`, `email`, `profile`.
- In Supabase's Azure provider settings:
  - Leave the Azure URL blank to use `/common` (personal + work/school accounts).
  - Set `https://login.microsoftonline.com/consumers` if you want personal Microsoft accounts only.

## 3. Supabase Auth Dashboard
- Under **Authentication → Providers**, enable **Google** and **Azure** with their Client ID & Secret.
- Under **Authentication → URL Configuration**:
  - Site URL: `https://karthik-productivity-app.vercel.app`
  - Redirect URLs allowlist: **`https://karthik-productivity-app.vercel.app/auth/callback**`**  
    *(The `**` wildcard is required because `api/auth-oauth.js` appends `?oauth_state=<state>` to `redirect_to`; without it, Supabase can silently fall back to the Site URL `/`.)*
- Keep **Confirm email** enabled so automatic identity linking applies only to verified addresses.

## 4. Vercel Environment Variables (Only After Steps 1–3)
- Add `VITE_OAUTH_GOOGLE_ENABLED=true` and/or `VITE_OAUTH_AZURE_ENABLED=true` in Vercel (Production) and trigger a fresh GitHub Actions deploy so Vite bakes the flags in.
- Never place Google or Microsoft Client Secrets in Vercel — store them **only** in Supabase.

## 5. Application Architecture
- `local-notifier/oauthPkce.mjs` — PKCE `S256`, constant-time `state` check, strict redirect allowlist, verified-email & `xms_edov` guard, provider-token stripping.
- `api/auth-oauth.js` — isolated `POST /api/auth-oauth` (`start` / `exchange`), single-use `HttpOnly` PKCE cookie, reuses `pg_sb_rt` `HttpOnly` refresh cookie.
- `src/core/auth/oauthClient.ts` — feature-flagged UI helpers, immediate URL cleanup, StrictMode single-shot exchange.
- `public/privacy.html` — static plain-HTML privacy policy linked from the public homepage (`/`).
- Cost: **0 extra DB reads/writes** on Supabase (standard Auth activity on actual sign-in + 1 profile update for a new OAuth user's username), **0** Gemini calls, 2 tiny Vercel invocations per completed OAuth sign-in.
- Pre-launch blocker: Verify production Supabase has **Confirm email** enabled (`mailer_autoconfirm = false`) and decide how existing unverified email/password accounts should be verified before enabling public Google/Microsoft sign-in.
- Rollout order: Resolve policy & run controlled Google test first → verify linking & existing notes → enable Google publicly → configure & test Microsoft (`xms_edov` + `email` claims) → enable Microsoft publicly.
