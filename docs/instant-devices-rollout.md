# Changes show on other devices within a second: rollout

Until now an open page looked for news once a minute. Now the database tells it when another device of
the same person has saved something, and the page looks right then. If anything about that fails, it
goes on looking once a minute, as before.

| What | Where |
| --- | --- |
| The signal: name of the row, its new version, its size. Never what is in it | Supabase Realtime, on the channel `account:<id of the person>`, kept there for about three days |
| Who sends it | Only the database, with a trigger on `public.playground_kv` |
| Who may listen | Only a signed-in person, and only to the channel of their own account |
| The app's side | `src/core/storage/otherDevices.ts`, loaded after signing in |

Guests have no account, so their page opens no connection. With a vault it works the same: the signal
says that something was saved, and the row itself stays encrypted. Notes that several people share have
their own way to stay up to date, and this does not change it.

## 1. Before: check, change nothing

Run in the Supabase SQL Editor. It only reads.

```sql
select to_regclass('public.playground_kv') is not null as has_workspace,
  exists(select from pg_proc where oid=to_regprocedure('realtime.send(jsonb,text,text,boolean)')) as can_send,
  to_regprocedure('realtime.topic()') is not null as knows_channel,
  coalesce((select relrowsecurity from pg_class where oid=to_regclass('realtime.messages')),false) as closed_by_itself,
  not exists(select from pg_policies where schemaname='realtime') as no_other_rules;
```

Every column must be **true**. **Stop if not.**

## 2. Database

Review `supabase/instant-devices.sql`, then run the whole file. It is one transaction, so if any part
fails, nothing changes. It adds one function, one trigger and one access rule, and changes no existing
data. It can be run again. The app before this change ignores it. Then check:

```sql
select exists(select from pg_trigger where tgrelid='public.playground_kv'::regclass and tgname='tell_devices') as trigger_ready,
  (select count(*) from pg_policies where schemaname='realtime') as rules,
  has_function_privilege('authenticated','account_private.tell_devices()','execute') as people_can_call_it;
```

Expect true, 1, false.

## 3. App

Merge the pull request and approve the release. If the app goes before the database, everything works as
before: the page is refused, tries again after 5, 10, 20 seconds and so on, and at most every ten minutes.

## 4. Live test

1. Sign in with the same account on a computer and a phone, and open Reminders on both.
2. Add a reminder on one. It is on the other one after about a second. Tick it there, and look at the first.
3. Open the same note on both and write on one. The words come after a short pause in writing, about two seconds.
4. If it takes up to a minute, no signal gets through. In the Supabase dashboard, look at the logs of Realtime.

Recommended, not needed: in the dashboard under Realtime, Settings, turn off **Allow public access**. The app
uses only private channels. Then nobody can use the project's public key to talk on channels of their own,
which would count towards the free limits.

## Good to know

- **Supabase's free plan** has 2 million messages a month, 200 open connections, and 5 GB of downloads a
  month. When a limit is reached, Supabase writes to the owner and later limits the project. It sends no bill.
- One save is one message, and one more for each open page of that person. With a computer and a phone that
  is 3, so 2 million are about 660,000 saves a month.
- A connection is open only while a page is in sight. A minute after it is hidden, it is given back.
- While somebody writes, the whole list of notes is saved every few seconds, and the other device downloads
  it each time. To stay within the 5 GB, it waits longer after a big list: about a second for each 10 kB, and
  at most a minute. The first change after a quiet time always comes at once.
- Supabase starts this service when the first device connects. A signal from the very first moment can get
  lost. Then the look once a minute brings the change.
- It adds about 0.04 ms to a save (measured with PostgreSQL 17 and Supabase's own programs).

## Going back

- **Database:** `supabase/rollback/undo-instant-devices.sql` removes it all. It works at once and without a
  release: every open page is back to looking once a minute.
- **App:** release the previous version. It ignores the database part.
