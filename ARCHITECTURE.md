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

Home receives prefetchService and the running timer's time from App. Keep lazy page imports in the application layer
so importing a shared hook does not pull the page into the startup bundle. The two
cross-feature entry points are gmail/useEmailReview and pomodoro/provider. Review a new
entry point for cycles and bundle impact before adding it to the architecture test.

Keep server credentials and privileged operations in api/ and the server-side modules
under local-notifier/. The browser calls these through HTTP. Import rules do not enforce
authorization. Check access on the server and in database policies.

## Look and feel

The look is calm on purpose: one strong button per view, plain rows instead of boxes, and colour
only where it means something (a category, late, delete). What is used rarely sits in a More menu.

- `src/styles/tokens.css` is the only place with colours, letter sizes, weights, corners and
  shadows. The ten looks (five palettes, light and dark) are there. To change a look, change a token.
- `src/styles/controls.css` holds the shared pieces: buttons, menus, fields, dialogs, rows. Use them
  and `src/core/ui` (`PageHeader`, `MoreMenu`, `Dialog`, `Notice`, `RowActions`) before writing new ones.
- What only one area needs is in one CSS file next to its components, inside `@layer components`.
  A class name has one home.
- A page, or a list or note that takes the place of another, comes in with `.fade-in` and puts a
  `ScrollPlace` inside. It never waits for the old one to fade away: that could leave the old one on
  the screen for good.
- Words on buttons and labels: only the first word has a capital, except names (Focus Timer, Recycle Bin).

`.github/quality/style.mjs` stops a colour outside the tokens, a size without a name, `!important`,
a class with two homes, and text too faint to read in any of the ten looks. `.github/quality/look.mjs`
opens the built site and stops a flash of the wrong colours, sideways scrolling, notes whose text or
cursor changes by itself, places too small for a finger, and a press that does more than it should.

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

## The action diary

For signed-in people the app writes down what they do, in order, so that advice can come from it later.

It stays apart from the rest of the code. All of it is in folders with the name `diary`: the list of
actions in `src/domain/diary`, writing, keeping and sending in `src/core/diary`, and in each feature
what its buttons mean. Other files only call it, most of them in one line. The diary looks at what
people have and never changes it, and nobody waits for it, except signing out for two seconds at most.
When it fails, a line is missing, and nothing else happens. `tests/diary.test.mjs` and
`src/app/diary/brokenDiary.test.tsx` check this.

A new button that changes something, or that shows what someone cares about, needs a line in it:

1. Choose an action in `src/domain/diary/actions.ts`, or add one, with what it can tell and what it
   cannot. Never rename an action or a word. Old diaries use them.
2. In a `diary` folder, write a function that calls `record` from `src/core/diary/record.ts`. Call it in
   the press itself, and never where the app acts by itself, such as in sync. The Reminders and Notes
   pages have one place for all their buttons (`useRecordedReminders`, `useRecordedNotes`).
3. What the app puts in front of someone is `seen.*`. That they did nothing only means something when
   they could see it.

A line holds listed words, numbers, dates and ids. `cleanDiaryDetails` drops everything else, so that no
word of a person gets in. A diary goes to the account's own database and nowhere else, and with a vault
it is encrypted on the device first. See `docs/action-diary-rollout.md`.
