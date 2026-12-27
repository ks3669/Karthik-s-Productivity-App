# Stage A security review

## Scope and evidence

Reviewed the source on main of 21 December 2026. The deployed commit and dashboard settings remain unverified in this review. All tests use local data. No production migration or OAuth configuration is part of this change.

- The browser reads selected ZIP entries in chunks. The 2,000 entry limit includes ignored files. Selected Word XML is limited to 8 MiB and mail to 64 MiB per archive. These limits bound accepted output, not total browser memory. Direct MBOX remains available for larger exports.
- At the time of this review, selected mail excerpts and metadata could go through an extraction API to an outside AI service. That way has since been removed. Review results can sync. Temporary progress and errors stay in memory. Cancellation stops pending work but cannot retract a request already received by a service.
- The public PDF parser and worker load on first use and can be reused offline while cached. The new cache rule excludes uploads and API responses. No new background requests to application APIs, subscriptions, scheduled tasks or AI calls. Actual bandwidth still depends on cache eviction, usage and release frequency.
- vercel.json declares same-origin scripts, frame blocking and HTTPS enforcement. local-notifier/authGuard.mjs rejects missing production auth configuration. Browser-readable Supabase sessions remain a risk if untrusted script runs. Keep the session architecture and cookie request protections under separate review.
- Row policies protect individual workspace records. Table grants restrict which actions a signed-in role can request at all. The timestamp trigger runs automatically and needs no direct client call. Its empty search path avoids relying on caller-selected schemas. See [Supabase function guidance](https://supabase.com/docs/guides/database/functions).

## Before a production release

1. Compare the approved commit with the active Vercel deployment and confirm the response headers match vercel.json. Check environment variable names and scopes without copying values. Keep privileged keys out of VITE_ variables.
2. Check the correct Supabase project, existing owner-only policies, row security, timestamp trigger and function. Record original grants and function settings privately. For an existing installation with these objects, review supabase/stage-a.sql separately. It does not install missing policies or triggers. Fresh installations use supabase/schema.sql. Confirm after application that anonymous users lack table access, signed-in users have only the four data operations and the trigger still stamps updates.
3. If the migration fails, roll back the transaction. After commit restore only previously recorded settings that are necessary and safe, keeping row security enabled. Roll back app changes through a reviewed revert and the approved release workflow. A code rollback cannot undo SQL.

## Future sign-in design

- Start with identity only. Request only required identity claims, including verified email. Exclude mail, calendar and offline access. Discard provider credentials without writing them to logs, workspace storage or the session record. Provider data access requires a separate design.
- Register the exact Supabase callback with each provider. Allow only an exact HTTPS app callback in production. Isolate local testing. Verify routing for /auth/callback before enabling it. Keep hash navigation separate and accept no arbitrary return URL. See [redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls).
- Use the maintained provider and Supabase flow for state and nonce validation where applicable. Bind each login to its initiating browser with [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow). Consume the code once, remove callback parameters from browser history before rendering, and exclude callbacks from caches and analytics. Test denied consent, stale or repeated codes and a different browser. Fail without switching workspaces or importing guest data.
- Restore data only by validated Supabase user ID. Never merge records by client-supplied email or username. Check [automatic identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking) for existing password users and [Microsoft verified email configuration](https://supabase.com/docs/guides/auth/social-login/auth-azure) including xms_edov. Test matching, different and unverified emails, username conflicts and concurrent tabs with synthetic accounts. Preserve existing notes and require explicit guest migration.
- Review session storage, request origin protections, logout and revocation behavior and estimated usage before enabling either provider. These are design requirements, not implemented flows.
