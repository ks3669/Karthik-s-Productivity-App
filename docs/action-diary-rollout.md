# Action diary: rollout

The app writes down what a signed-in person does in it, in order: added a task, moved it to tomorrow,
finished it, opened a note. Advice can come from this later, with whichever model we choose then. For
now nothing reads it but the person, as a file from Settings.

| What | Where |
| --- | --- |
| Every action with what it can tell, and every word that a line can hold | `src/domain/diary/actions.ts` |
| Lines of about the last minute | In memory, and encrypted on the device |
| All other lines, many in one pack | `account_private.diary_packs` |
| Whether a person turned it off, and when they last deleted it | `account_private.diary_people` |
| Main switch and limits | `account_private.diary_rules`, one row |
| The table of words that guesses a category for tasks without one | `src/core/diary/guessWords.json`, used on the device |

Not in it: the words in tasks and notes, searches, keys, places, and the people that notes are shared
with. Guests have no diary. With a vault, packs are encrypted on the device, also those from before it.

## 1. Before: check, change nothing

Run in the Supabase SQL Editor. It only reads.

```sql
select to_regclass('public.playground_kv') is not null as has_workspace,
  to_regproc('public.enable_workspace_vault') is not null as has_vault,
  has_table_privilege('auth.users','references') as may_link_to_users,
  not exists(select from pg_proc where proname like 'action\_diary\_%') as names_are_free,
  pg_size_pretty(pg_database_size(current_database())) as size;
```

Every true/false column must be **true**, and the size well below 400 MB. **Stop if not.**

## 2. Database

Review `supabase/action-diary.sql`, then run the whole file. It is one transaction, so if any part
fails, nothing changes. It adds three small tables and functions, and changes no existing data. It can
be run again. The app before this change ignores it. Then check:

```sql
select has_function_privilege('authenticated','public.action_diary_state()','execute') as people_can,
  has_function_privilege('anon','public.action_diary_state()','execute') as strangers_can,
  has_table_privilege('authenticated','account_private.diary_packs','select') as people_read_the_table,
  (select open from account_private.diary_rules) as switched_on;
```

Expect true, false, false, true.

## 3. App

Merge the pull request and approve the release. If the app goes before the database, nothing is
written down, Settings has no diary rows, and everything else works.

## 4. Live test

1. Sign in, add the task "Call the dentist", move it to tomorrow and tick it off.
2. Go to Settings, Account, and download "Your diary as a file". Its last lines are `task.add`,
   `task.plan` with `change: later`, and `task.done`, with `guess: health`. The word "dentist" is not in the file.
3. Turn the diary off, tick another task off, turn it on again. That task is not in the next download.

## Good to know

- **Supabase's free plan** gives 500 MB for everything. The diary stops when it takes 200 MB itself,
  when one person's takes 10 MB, or when the whole database reaches 450 MB. Then Settings says so. The
  limits are in `diary_rules`.
- How much there is, for everyone together:
  `select count(distinct uid) as people, sum(events) as lines, pg_size_pretty(pg_total_relation_size('account_private.diary_packs')) as room from account_private.diary_packs;`
- Nobody can read a line in the database itself. A pack is compressed JSON, and `unpackDiary` in
  `src/core/diary/pack.ts` opens it. It holds its own list of names, so later versions can read it too.
- Never rename an action or a word, and never give one a new meaning. Add another.
- A new model needs no change here. It reads the lines, and no score such as "disliked" is saved.
- The guess of a category fitted for 81% of 272 made-up tasks that the table had never seen, and for 91% when it
  was at least 50% sure. When only the best category counts, it was right for 66%.

## Going back

- **Main switch:** `update account_private.diary_rules set open=false;` works without a release. Nothing
  more is written down, and what is there stays. `true` turns it on again.
- **App:** release the previous version. It ignores the database part.
- **Code:** delete the `diary` folders in `src`, `tests/diary.test.mjs`, and `.github/quality/diary.mjs` with
  its two lines in `browser.mjs`. `npx tsc --noEmit` then names every import of them, and without those
  imports every call.
- **Database:** `supabase/rollback/undo-action-diary.sql` removes all of it, and with it everyone's
  diary for good. No note or reminder is touched.

## Usage

While someone is active, the app sends one small request a minute and one when they leave. In the
database a line takes about 58 bytes, and 17 once the app has joined the packs of a month. 100 people
with 150 actions a day need about 91 MB for a year, measured in a test database with made-up tasks.
Nothing runs on Vercel for it.
