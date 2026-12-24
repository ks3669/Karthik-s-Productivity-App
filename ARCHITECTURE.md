# Browser architecture

This project deploys as one application. Keep a change inside its feature until a second
consumer needs the same behavior. Share the smallest useful piece.

| Location | Owns | May import |
| --- | --- | --- |
| src/main.tsx, src/App.tsx, src/app | Startup, navigation, shell, palette, page loading | All browser layers |
| src/features/<name> | Pages, feature UI, workflows and hooks | Its own files, core, domain and approved shared hooks |
| src/core | Browser services including storage, search, auth, local summaries, voice and reusable UI | Core and domain |
| src/domain | Shared models, defaults and pure rules | Domain only |

Signed-in account data must never be written to the browser in readable form. Read and save it
through `localStore` or `getLocalStorageJson`, never `localStorage` or IndexedDB directly.
See `docs/account-storage-rollout.md`.

Every open tab has its own copy of the notes, the reminders and their Recycle Bins. Save them
with `localStore.change`, never with `set`: it saves only what is different, so work from another
tab stays. `src/core/storage/mergeChange.ts` has the rules for two changes of the same item. A page
gets a list and its bin from `useSavedLists`, which also shows what other tabs save and leaves an
item alone while somebody types in it.

Keep domain logic independent of React, browser APIs, storage and networking. Pass time
and other environmental inputs explicitly where practical. For example, Notes, Gmail and
voice use the same reminder parser with a reference date. Search reads the same note and
reminder types as the editors.

Home receives prefetchService from App. Keep lazy page imports in the application layer
so importing a shared hook does not pull the page into the startup bundle. The two
cross-feature entry points are gmail/useEmailReview and pomodoro/provider. Review a new
entry point for cycles and bundle impact before adding it to the architecture test.

Keep server credentials and privileged operations in api/ and the server-side modules
under local-notifier/. The browser calls these through HTTP. Import rules do not enforce
authorization. Check access on the server and in database policies.

## Verification

Run npm test and npm run build. The architecture test checks relative imports, exports
and literal dynamic imports in browser TypeScript, excluding tests and declarations.
Use relative paths for local modules. Update the checker if introducing aliases or
computed import paths. Integration tests can deliberately cross boundaries.

For navigation changes, open the production preview as a guest, focus the Notes and
Reminders cards on Home, then open each and verify its content after the transition.
Compare the initial script and lazy chunks with the previous build.

## Workspace privacy (non-negotiable)

Keep workspace processing on-device. Never send notes, imports, shared content,
reminders, transcripts or derived data to a remote AI service, including through
fallbacks, background jobs or external editor links. Keep dictation on-device
or unavailable. Preserve normal account sync, explicit sharing and local export.
A consent dialog does not override this rule. Review new network destinations
and run the local privacy and browser regression tests before merging.

Smart search is the one exception. Our own server (`api/search-model.js`) reads a signed-in
person's own notes and reminders and what they type into search, once they have said yes. It
runs our own model, saves and logs no text, and passes nothing on. It never reads for guests or
for accounts with a vault, and never a note that belongs to someone else. Anything beyond this,
such as another kind of content or another use, needs a new decision by the owner of the app.
See `docs/smart-search-rollout.md`.
