# Smart search on our own server: rollout

People type what is on their mind, and "check teeth" finds the dentist reminder. The first time
a signed-in person without a vault searches on Home or in the quick search window, the app asks
once. After a yes, our own model on our own server turns their notes, reminders and searches into
codes: rows of numbers that stand for the meaning. The app compares the codes on the device.

| What | Where |
| --- | --- |
| Text of notes, reminders and searches | Goes to `api/search-model.js` on Vercel, which does not save, log or pass it on |
| Codes and fingerprints of a person's own notes and reminders | `account_private.search_codes`, and encrypted on the device until sign-out |
| Codes of shared copies they own | Only on the device |
| Their yes or no, and the processor time they used today | `account_private.search_people` |
| Processor time of everyone together, by day | `account_private.search_days`, for 60 days |
| Main switch and limits | `account_private.search_rules`, one row |
| The model | [Release search-model-1](https://github.com/ks3669/Karthik-s-Productivity-App/releases/tag/search-model-1), fetched during a release |

Nothing is read for guests, for accounts with a vault, without a yes, or from notes that belong to
someone else. For them, and on the Notes and Reminders pages, search works as before. Suggestions
and smart categories stay on the device.

The answer can change on another device. So the app asks the database right before each text
leaves (`stillOn` in `src/core/search/serverSearch.ts`). Without a clear yes within 5 seconds it
sends nothing, and word search goes on. Other tabs of the same browser hear a new answer at once.

## 1. Before: check, change nothing

Run in the Supabase SQL Editor. It only reads.

```sql
select to_regclass('public.playground_kv') is not null as has_workspace,
  to_regclass('account_private.device_keys') is not null as has_device_keys,
  has_table_privilege('auth.users','references') as may_link_to_users,
  has_table_privilege('public.playground_kv','trigger') as may_add_trigger,
  not exists(select from pg_proc where proname like 'smart\_search\_%') as names_are_free,
  pg_size_pretty(pg_database_size(current_database())) as size;
```

Every true/false column must be **true**, and the size well below 400 MB. **Stop if not.**

## 2. Database

Review `supabase/smart-search.sql`, then run the whole file. It is one transaction, so if any part
fails, nothing changes. It adds four small tables, functions and one trigger, and changes no
existing data. It can be run again. The app before this change ignores it. Then check:

```sql
select has_function_privilege('authenticated','public.smart_search_state()','execute') as people_can,
  has_function_privilege('anon','public.smart_search_state()','execute') as strangers_can,
  has_table_privilege('authenticated','account_private.search_codes','select') as people_read_the_table,
  exists(select from pg_trigger where tgrelid='public.playground_kv'::regclass
    and tgname='forget_search_codes') as trigger_ready,
  (select open from account_private.search_rules) as switched_on;
```

Expect true, false, false, true, true.

## 3. App

Merge the pull request and approve the release. The build fetches the model from GitHub and stops
if a file is not exactly the tested one. The live app then stays as it was. If the app goes before
the database, search works as before and nobody is asked.

## 4. Live test

1. Sign in, add a reminder "Dentist appointment", and search for "check teeth" on Home. The app
   asks. Press **Turn on**. The reminder appears after a few seconds.
2. Search on a second device. It does not ask again and finds the same.
3. Turn Smart Search off in Account Settings. This must give 0, with your own email address:
   `select count(*) from account_private.search_codes where uid=(select id from auth.users where email='…');`
   The second device, still open, now finds words only.
4. Turn it on again.

## Good to know

- **Vercel's free plan** gives 4 processor hours in 30 days and pauses the whole app when they run
  out. Smart search stops at 3.5 hours (`seconds` in `search_rules`). Every day has at least 5
  minutes, and one person gets at most a fifth of a day. After that the app says until when smart
  search rests, and word search goes on.
- **Supabase's free plan** gives 500 MB. Above 400 MB (`megabytes` in `search_rules`) no codes are
  added to the database. They stay on the device instead.
- After 5 to 8 quiet minutes Vercel puts the server to sleep. The next search then takes about 3.5
  seconds. The app already wakes the server at the first letter, and says that it is still looking.
- `select * from account_private.search_days order by day desc;` shows the milliseconds used each day.
- The lowest score for a result (`minScore` in `serverSearch.ts`) belongs to this model. Lower shows
  more results, and more that do not fit.

## A new model

Codes from two models cannot be compared, so every model has a name.

1. Publish its files as a new GitHub release. Change `SOURCE` and `FILES` in
   `local-notifier/search/getModel.mjs`, `MODEL` in `reader.mjs`, and `SERVER_MODEL` and `minScore`
   in `src/core/search/serverSearch.ts`.
2. Measure it on made-up notes with the app's own search, never on people's notes.
3. Release. Everyone's notes are read again the next time they search, within the daily limits. The
   new codes replace the old ones. An open tab with the old version finds words only until it reloads.

## Going back

- **Main switch:** `update account_private.search_rules set open=false;` works without a release.
  From the next search on, everyone's search works as it did before this change. `true` turns it on again.
- **App:** release the previous version. It ignores the database part.
- **Database:** `supabase/rollback/undo-smart-search.sql` removes all of it, with all codes and
  answers. No note or reminder is touched, and the app works as before this change.

## Usage

Measured on Vercel: 14 ms of processor time for a search, about 42 ms to read an average note or
reminder once, and 2.1 seconds to wake up. 100 people who each search 10 times and change 5 notes a
day need about 4 of the 7 minutes that there are for each day on average. Reading everyone's notes
for the first time uses what is left over. A code takes 768 bytes, so 5,000 parts of notes, the
most that is read for one person, take about 4 MB.
