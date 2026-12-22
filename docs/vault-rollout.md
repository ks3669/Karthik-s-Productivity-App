# Private vault rollout

This branch includes the initial PR 38 implementation. Keep the original PR unmerged.
Do not activate real accounts until the application and database have both been verified.

## Release order

1. Use a disposable Supabase environment for the integration rehearsal. Apply the existing
   schema and Stage A hardening first. Review and run `supabase/vault.sql` as a single
   transaction before offering setup. This installs a guard and an authenticated RPC.
   It does not convert any existing workspace. The browser never submits an unlock secret.
2. Run `bash supabase/tests/run-contributions.sh` locally. It starts a temporary PostgreSQL
   cluster and needs no credentials. Run the build, unit tests and mocked browser suite.
   Test the real PostgREST RPC, timestamp serialization and permissions with disposable
   accounts before requesting a production rollout. Local tests simulate those HTTP calls.
3. On two devices, sync all changes first. Close outdated clients. Save a recovery key
   separately. Test interrupted setup, an edit from a second device during setup,
   passphrase and recovery unlock, trash restoration, avatar sharing and local sign-out.
   Check that an older app cannot persist a readable private record. Update it before use.
4. Apply production SQL only after explicit approval. Release through the existing approved
   GitHub workflow. No provider secrets or new deployment paths are required.

## Failure and rollback

- A changed timestamp or missing record invalidates setup. A rejected transaction rolls
  back both the account keyring and private rows. Keep the recovery key even if the
  connection drops. Refresh and sync to discover whether the commit succeeded.
- Before any account opts in, the previous app works with the SQL guard installed.
  After opt-in, keep both the guard and an encryption-aware reader. Do not revert to a
  plaintext client, delete the keyring or restore only part of a vault. Pause new setup
  and ship a forward fix. There is no one-click decryption rollback.
- This does not erase historical copies, exports or old devices. Older apps may still
  transmit a rejected write and keep local plaintext. Shared notes, avatar, preferences,
  alert metadata and account identifiers remain outside the private vault.
- Sync uses the existing schedule. Setup reads private rows and replaces them in one RPC.
  Unlock refreshes the workspace. Sign-up with guest import now checks cloud state first.
  Expect some database work per private write and variable payload size. No AI calls or
  new Vercel endpoints. Browser tabs need unlocking after reload. While locked the workspace,
  including in-page timers and reminder alerts, is unmounted. The optional matching index
  rebuilds in memory. Normal concurrent editing still uses the app's existing merge rules.
