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

Another device can save the same list first. So every save names the version of the row it was made
from (`cloudPush.ts`), and the server does not take it when there is a newer one. Then this tab
downloads that one, puts it together with its own changes (`joinServer` in `mergeChange.ts`, texts in
`joinText.ts`) and saves again. What the server had last is only in memory (`serverCopy.ts`). So a
page that is opened with changes that an earlier one could not send does not know what they were made
from. Then the later text of a note stays, and the other one becomes a note of its own (`addNewer`).

The Focus Timer runs in every tab. Browsers hold back the clocks of a tab behind another one, so what has to go on
there uses `steadyClock`, and what only one tab may do, like ending a round, goes through `takeTurn`
(`src/features/pomodoro/utils/steady.ts`). `ends` in the saved timer tells whether another tab went on with the same round.

After each save the database tells the other open devices which row has a new version, never what is in it.
They hear it over an open connection to Supabase Realtime (`otherDevices.ts`) and then download in the usual
way. A signal can get lost, so it is only a reason to look earlier: every page still looks once a minute.
See `docs/instant-devices-rollout.md`.

Several people can use one browser. `VaultBoundary` gives everything below it the id of its owner
as a key, so the app starts afresh for another person and nothing stays that a page only holds in
memory. The storage changes to the next account a little earlier. So whatever saves later, or when
its page goes, first checks that `getActiveUserScopeId()` is still the one it began with. What a
module keeps outside of React, it forgets in `onAccountLeft`.

Keep domain logic independent of React, browser APIs, storage and networking. Pass time
and other environmental inputs explicitly where practical. For example, Notes, Gmail and
voice use the same reminder parser with a reference date. Search reads the same note and
reminder types as the editors.

Home is only the date, a greeting, how much there is today and one button. The greeting has the name somebody gave with
the new account (`called`, saved with the sign-in and seen by nobody else), or the one they changed it to in Settings (`callMe`),
or else their username, see `nameFor` in `src/core/auth/calledName.ts`. Home names no task and receives everything
from `useSharedReminders` in `src/app`, so what lies behind it is loaded when somebody asks for it. Keep lazy page
imports in the application layer so importing a shared hook does not pull the page into the startup bundle. The two
cross-feature entry points are gmail/useEmailReview and pomodoro/provider. Review a new
entry point for cycles and bundle impact before adding it to the architecture test.

Keep server credentials and privileged operations in api/ and the server-side modules
under local-notifier/. The browser calls these through HTTP. Import rules do not enforce
authorization. Check access on the server and in database policies.

## Look and feel

The look is calm on purpose: one strong button per view, plain rows instead of boxes, and colour
only where it means something (a category, late, delete). What is used rarely sits in a More menu.

- `src/styles/tokens.css` is the only place with colours, letter sizes, weights, corners and
  shadows. The twelve looks (six palettes, light and dark) are there. To change a look, change a token.
- Behind Home lies a picture (`src/core/ui/Sky.tsx`). The Scene of the Focus Timer is the same one in the
  whole window, and there `AppShell` leaves out the menu (`data-sidebar="full"`). It is drawn with the tokens
  of the look: `--sun-…` from four in the morning, `--moon-…` from five in the afternoon. A new look needs
  both, for light and for dark. People can turn it off in Settings (`backdrop`), so nothing may be
  said by the picture alone. It has to stay light for cheap phones: no `filter` and no `opacity` on anything big.
- `src/styles/controls.css` holds the shared pieces: buttons, menus, fields, dialogs, rows. Use them
  and `src/core/ui` (`PageHeader`, `MoreMenu`, `Dialog`, `Notice`, `RowActions`) before writing new ones.
- What only one area needs is in one CSS file next to its components, inside `@layer components`.
  A class name has one home.
- A page, or a list or note that takes the place of another, comes in with `.fade-in` and puts a
  `ScrollPlace` inside. It never waits for the old one to fade away: that could leave the old one on
  the screen for good.
- The narrow menu is the usual one. What is rarely pressed there, like the way in for guests, comes with its words
  under the mouse or the keyboard (`data-sidebar="auto"` in `src/app/shell.css`).
- Light or dark is one press on every screen: always in the menu of a computer, and in the top line of Home on a phone or
  tablet. It keeps the look somebody has chosen, and only turns it from day to night.
- The five places in the menu of a phone lie side by side. The light behind the open one slides to the next one, and the
  pages slide with it (`turnPage` in `src/core/ui/glide.ts`). The browser moves pictures of the two pages for that (a view
  transition), so the old page is really gone, and the menu can be pressed all the time. Only a press in that menu does it.
  An empty page never slides: a page that is loaded is there at once (`pageOf` in `src/app/prefetch.ts`), and one that
  takes longer comes without it. A browser that cannot, and "reduce motion", simply show the page.
  `.github/quality/menu.mjs` presses all of it.
- Words on buttons and labels: only the first word has a capital, except names (Focus Timer, Recycle Bin).

`.github/quality/style.mjs` stops a colour outside the tokens, a size without a name, `!important`,
a class with two homes, and text too faint to read in any of the looks. `.github/quality/sky.mjs` measures
the words that stand on the picture. `.github/quality/look.mjs`
opens the built site and stops a flash of the wrong colours, sideways scrolling, notes whose text or
cursor changes by itself, places too small for a finger, and a press that does more than it should.

## What opens on top of a page

Today, one day, one reminder, one note and the page to start with open on top of the page they were pressed on, and
inside of each other. We call them leaves. `src/core/ui/leaves.ts` knows which are open, and `openLeaf` adds one.

- Each leaf is one step in the history of the browser. So the back button of a phone closes the one on top, and
  somebody who goes from a leaf to a page finds the leaf again on the way back. After a reload the page has none.
- A leaf grows out of what was pressed and shrinks back into it (`grow.ts`). Put `data-opens={leafKey(…)}` on what
  leads to one, `data-leaf-words` on the words in it that become its title, and `data-leaf-title` on that title. Only
  `transform`, `opacity` and corners are moved, so nothing is laid out again on a slow phone. With "reduce motion" things
  simply are there, and nothing may depend on a movement that has ended.
- `LeafPlaces` draws the sheets, the way back and the keyboard. A feature fills one with `InLeaf`, whose `ends` are the
  buttons in the top corner. The arrow there leads to the full page of what is open. `src/app/Leaves.tsx` puts the leaves
  of all features side by side, because features do not know each other.
- When the file of a leaf gets lost on weak wifi, the leaf closes again and the quiet line says so. The next press asks
  for it again.
- `ignoreSecond` in `pressed.ts` lets the second half of a double tap do nothing where something else came up under
  the finger.

The calendar is the page of the reminders in another form (`isCalendar`), so a filter, a search and half a sentence count
in both. A day stands beside the days where there is room, and is a leaf on a phone. `askForPlace` turns the calendar to
one reminder on its day and lights it, from any page and also when the calendar lies right below what is open.

`.github/quality/linked.mjs` walks along all of these ways and looks at every frame of one.

## The line that finds and adds

Home has one line to type in, and the list of today has the same one (`FindBar.tsx`). The line is in the first file, so
nobody waits to type. What falls open below it (`FindRest.tsx`) needs the whole search and comes later: when nothing else
is to do, or with the first press. An Enter that comes too early counts as soon as it is there. Both lines hold the same
words (`homeLine.ts`), and while something lies open on Home its own one is quiet.

- `src/features/home/fits.ts` decides what the words can become and in which order. Enter does the first line, and that
  is never something that was only found by its meaning.
- A day or a time that does not exist, like Jan 38 or 3:80, is found in `src/domain/reminders/slips.ts`. It is asked for,
  and everything else is kept. It is never saved by Enter alone.
- Many pasted lines (`pasted.ts`) stay lines. They are one note first. More than twenty reminders at once are asked about.
- The line stands in the middle of Home, between the upper edge and the buttons of a phone. Everything else stands above
  it, and the room below it is free for what is found (`home.css`). Where the words need more than half of a low window,
  they reach up behind the bar (`--reach`) and the line stands a little lower. On a phone the date is always up there.
- While something is found, the line on Home goes up to the top of a phone and the greeting makes way (`HomeBar.tsx`), so all
  of it has room above the letters. On a big screen the line stays, unless what is found does not fit below it.

`.github/quality/homeBar.mjs` types all of it in real browsers.

## Reminders that a note offers

Below the words of an open note waits what reads like something to do: `SmartAdd.tsx`, with the purple words and the
stars. Nothing is made before somebody presses, and nothing is asked before that either.

- `src/domain/reminders/lineOffer.ts` decides. It is made of rules and uses the reader of Home and Reminders, so a line means
  the same everywhere. There is no model, no request and nothing to download. In doubt it says nothing.
- `lineOffer.examples.json` has 764 made-up lines. The test fails with the first wrong offer, and when fewer good ones are
  found than before. A line that is wrong somewhere goes in there first.
- Only lines that are typed here count (`useLineOffers.ts`), read in a pause of two seconds or when somebody is done. What
  was there already, was pasted or came from another device is left alone. An offer waits as long as the app is open, and
  after two noes in a row nothing new comes until the note is opened again. None of this is saved.
- A day or a time that is missing or does not exist is asked with the question of Home, which is why that lives in
  `src/core/ui/when/SlipQuestion.tsx`.

`.github/quality/smartAdd.mjs` writes such lines in real browsers.

## Finance

Finance takes in the statement files that banks let people download, says what each line is, and counts. All of it
happens on the device, and what it saves never leaves the device. One thing leaves, and only on a press: the name of
one company, for a look at that company's own price pages (the last two points below).

- **Saved on the device only.** `STORAGE_KEYS.FINANCE` holds everything (`FinanceData` in `src/domain/finance/types.ts`).
  It is in `CLOUD_EXCLUDED_KEYS`, so no upload ever sees it, and in `PRIVATE_KEYS`, so it is encrypted for an account and
  protected by a vault. There is no copy online: `canSaveHere` (`src/core/storage/onlyHere.ts`) says whether it can be
  saved right now, and the page tells the person when it cannot, instead of losing it without a word. A guest's copy is
  in the large store of the browser only. It goes with the account's other leftovers after 30 days (`tidyDevice`).
- **What counts is the copy on the device.** `src/features/finance/store.ts` holds one only to show it. Every change is a
  function (`changeFinance`): it reads the newest copy, changes it and saves it, one after the other across all tabs
  (`inTurn` in `src/core/storage`). It gives `false` when that did not reach the device, and the page says so. What
  cannot be read is never saved over (`unreadable`). A guest's statements are not moved at sign-in by themselves: the
  empty page offers it, and `moveGuestCopy` saves them for the account and removes the guest's copy in one step.
- **Pure parts in `src/domain/finance`.** `read/` turns the text of a CSV, QFX or OFX file into lines and adds them
  without ever adding one twice. `find/` gives every merchant one key, finds charges that come back, payments taken
  twice and payments far above the usual, and counts the numbers of the five charts. Money is whole cents; below zero
  is money out. None of it knows React, the browser or the time of day.
- **Who said it.** A company or category carries who said it (`SaidBy`): the person, a rule about the bank's own
  lines, or a model. Only `model` gets the pink stars, and every company the engine names is `model`. What the person
  sets is never overruled, and becomes a rule for every line of that merchant (`teach`).
- **The models** (`src/features/finance/guess`) are two small networks in plain TypeScript in a Web Worker, with the
  list of company names. Their files lie in `public/finance/`, are fetched from our own site with the first import and
  never at the start of the app, and are kept in the browser. The list only proposes the company names that stand in a
  line; one model chooses among them and the other says the kind of spending. They were trained on made-up lines; the
  scripts and the results are in the lab, outside this repository.
- **Speaking with the rest** (`src/features/finance/links`): a charge that comes back can become a repeating reminder
  through `src/core/bridge`, a payment leads to its day in the calendar and to a note. Features do not import each
  other, so Finance uses only `src/core` and `src/domain`. Such a reminder or note is made only after a press, is an
  ordinary reminder or note from then on (so it syncs), and holds the company's name, the day and the rhythm, never
  the amount or the bank's own words. Every name that leaves Finance comes from `nameToShare` (`src/domain/finance/find`),
  which gives no word that holds a digit.
- **A look at price pages** (`src/features/finance/prices`) is the one part of Finance that asks our server, and it is
  no model. On the press "Look for a lower price" the page sends `POST /api/price-check` with exactly `{ "name": … }`:
  one company's name from `nameToShare`, so never an amount, a day, an account, the bank's own words or anything
  about the person. When no website is found, or the person says that the one that was read is not theirs, they can
  type the company's address, and then exactly `{ "site": … }` leaves, a bare host name: the page cuts away the rest
  of what was typed. An address that stands in a bank's line is never sent. Which group fits
  the person is never asked and never sent: the page shows what the company says for every group. The answer lives
  only as long as the page is open; `FinanceData` does not know it.
- **The server side of that look.** What may be asked and answered is one contract, written as code in
  `local-notifier/prices/answer.mjs` with made-up examples beside it that the server and the page both test with. The
  server (`api/price-check.js`) checks every answer against it before it leaves, and the page checks it again. A plain
  program (`local-notifier/prices/look.mjs`) finds the company's website by trying addresses made from the name
  (`site.mjs`), and goes on only with one whose front page says that it is this company. So an address of another
  business can get a request for its rules and its front page; the page always shows which site was read. No search
  service and no list kept by somebody else is asked. The program keeps each site's rules for programs (`robots.txt`)
  and answers with the page's own sentences and a link to each. It reads a host's rules before it asks that host for
  anything else, also when another site sends it on there (`asker.mjs`). Only the front page and a rules file may lead
  to another company's host: a page inside the site that sends on to another company is not followed, and a link to
  another company never is. It has no clock: the server tells it the
  day, so that an offer that is over is not shown (`dates.mjs`). Text that nobody sees on the page is not read
  (`html.mjs`), and a sentence is shown only when nothing in it or around it speaks against it (`doubt.mjs`,
  `neighbours.mjs`, `giver.mjs`): when in doubt, nothing is shown. There are six answers: found, nothing, refuses,
  unreadable (the pages hold no words without a browser), no site, and later (too many looks). Only
  `local-notifier/prices/fetching.mjs` connects to an
  outside site. An outsider can choose the host, so it checks the machine's address at the moment of connecting and
  never reaches an address inside a network; there is no setting for that check. Nothing about a look is saved or
  logged: an answer stays in memory for ten minutes, a sender only as a code that cannot be turned back. The limits in
  `limits.mjs` count in memory, so they hold for one running copy only. The fixed ceiling for everybody together is
  in the database: right before a look, `ceiling.mjs` calls `public.price_check_take()` (`supabase/price-check.sql`)
  with the app's public key and with no input. It counts one look for the day (UTC) and says whether the day has room:
  60 looks by default, one number in `account_private.price_check_rules`, where 0 switches the check off. Without a
  clear yes, no website is asked. So the database knows how many looks a day had, and never the company, the website
  or the person. See `docs/price-check-rollout.md`. One look sends at most
  30 requests to at most 6 hosts, and all hosts of one company share one limit.

`.github/quality/finance.mjs` takes in a made-up statement in real browsers and fails when any request carries a word of it.
The one request it lets through is the `POST /api/price-check` after a press, and only with exactly the name or the
typed address as its body. `.github/quality/financePrices.mjs` walks every state of the look.

## Verification

A new version of the app never loads an open page again while somebody would lose something. It waits
(`public/sw-wait.js`) until the page says that nothing half-typed or open is left and nobody looks
(`src/app/newVersion.ts`). A phone stops an app that is out of sight and opens it again without loading it. So when
somebody comes back, the page asks for a new version itself, and takes it before they touch anything.
Something new that would end when the page loads again, like a sound, calls `holdNewVersion`.
`.github/quality/newVersion.mjs` plays a release in a real browser.

On weak wifi a file can get lost on the way. A script in `index.html` asks again for the app and for styles,
and `src/core/utils/askAgain.ts` for a part that is loaded later: put it around the `import()` of a new one.
A page is only loaded with `PAGES` in `src/app/prefetch.ts`: a second `import()` of the same file does not wait for its styles.
The app never leaves `#root` empty, also not for a moment between two pages: the script takes an empty one for an app
that has not come, and writes its own words there. Nothing may start invisible and wait for a file that makes it fade in (`fadesFrom` in
`src/core/ui/motionStart.ts`). `.github/quality/lostFiles.mjs` loses each of them.

The editor of the notes is the largest part of the app, so it is a file of its own (`NoteEditing.tsx`) that starts to
load when the list is drawn (`useEditorFile.ts`). Until it is there a note can be read, and plain lines can be written
in a simple field (`EarlyText.tsx`). The editor then takes over the words, the cursor and the keyboard before the next
picture of the screen. So nothing else on the page may import `NoteEditing.tsx` or `@tiptap`, except for their types.
`tests/architecture.test.mjs` checks that, and `.github/quality/lateEditor.mjs` lets the editor come late and get lost.

`npm run quality` stops a function with more than 20 ways through it, an effect that keeps old values,
and a place in a list that is read as if it could not be empty (`.github/quality/strict.mjs`). A callback
that an effect only calls belongs in `useEffectEvent`, not in its dependencies: there it would start the
effect again. What the Focus Timer had before these rules is listed by file and must not grow.

Run npm test and npm run build. The architecture test checks relative imports, exports
and literal dynamic imports in browser TypeScript, excluding tests and declarations.
Use relative paths for local modules. Update the checker if introducing aliases or
computed import paths. Integration tests can deliberately cross boundaries.

For navigation changes, open the production preview as a guest, focus Notes and
Reminders in the menu, then open each and verify its content after the transition.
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
for accounts with a vault, and never a note that belongs to someone else. The app asks the
database right before each text leaves, so that a no on one device counts on all of them.
Anything beyond this, such as another kind of content or another use, needs a new decision by the
owner of the app.
See `docs/smart-search-rollout.md`.

A look at price pages in Finance is the second thing that leaves, and it is no AI service. On a press, the name of one
company goes to our own server (`api/price-check.js`), or the web address that the person typed for it. Nothing else
of a statement goes with it, and nothing about the person. The server asks only websites whose address it makes from
that name, or the one that was typed, or where the front page of such a site sends it on, and no other service. It
logs nothing, and it saves one thing: that there was
one look more today, a number in the app's own database that says nothing about the look. The owner of the app decided
both on 2027-01-01, and the count on the same day. Anything beyond this, such as an amount, an
address taken from a bank's line, or another service that is asked, needs a new decision by the owner of the app.
