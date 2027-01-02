# A firm limit for the look at price pages: rollout

On the press "Look for a lower price" our server (`api/price-check.js`) reads a company's own pages.
Anybody on the internet can call that address, and Vercel pauses the whole app when its free
processor time is used up. The limits in `local-notifier/prices/limits.mjs` count in memory, so every
new copy of the function begins at zero. This adds one number that all copies share: at most 30 looks
a day for everybody together, counted in the database.

| What | Where |
| --- | --- |
| How many looks there were on each day (UTC) | `account_private.price_check_days`, for 60 days |
| How many looks a day may have | `account_private.price_check_rules`, one row |
| The count itself | `public.price_check_take()`, called by `local-notifier/prices/ceiling.mjs` |

The function takes nothing. So the database learns that one look happened today, and never the
company, the website, who asked or from where. Our server calls it with the public key of the app
and never with a person's sign-in. It asks right before a look: after everything that it refuses
anyway, and after the answers that it still has in memory. Those count nothing.

| The database says | The server does | The page says |
| --- | --- | --- |
| `on` | counts one and looks | the answer |
| `resting`: today is full | asks no website | Too many checks right now. Try again later. |
| `closed`: switched off | asks no website | Too many checks right now. Try again later. |
| anything else, or nothing within 3 seconds | asks no website | The check did not get through. |

## 1. Before: check, change nothing

Run in the Supabase SQL Editor. It only reads.

```sql
select to_regclass('account_private.search_rules') is not null as has_smart_search,
  to_regclass('account_private.price_check_rules') is null
    and to_regclass('account_private.price_check_days') is null
    and not exists(select from pg_proc where proname='price_check_take') as names_are_free;
```

Expect true, true. The second one is false when the file has run before. That does no harm.

## 2. Database, before the release

Review `supabase/price-check.sql`, then run the whole file. It is one transaction, so if any part
fails, nothing changes. It adds two small tables and one function, and changes no existing data. It
can be run again, and a number you have changed stays. Then check:

```sql
select has_function_privilege('anon','public.price_check_take()','execute') as our_server_can,
  has_function_privilege('authenticated','public.price_check_take()','execute') as signed_in_people_can,
  has_table_privilege('anon','account_private.price_check_days','select') as strangers_read_the_table,
  (select a_day from account_private.price_check_rules) as a_day,
  (select count(*) from account_private.price_check_days) as days_so_far;
```

Expect true, false, false, 30, 0.

**This has to run before the release.** If the app goes first, every press ends with "The check did
not get through." until the file has run. Nothing else is affected, and no website is asked.

## 3. App

Merge the pull request and approve the release. It needs no new setting on Vercel: the address and
the public key of the database are the ones that smart search uses already.

## 4. Live test

1. Press "Look for a lower price" for a company. An answer appears after a few seconds.
2. `select * from account_private.price_check_days order by day desc;` shows today with 1 look.
3. `update account_private.price_check_rules set a_day=0;` and press for another company. The page
   says "Too many checks right now. Try again later.", and the number of today stays the same.
4. `update account_private.price_check_rules set a_day=30;` and press again. An answer appears.

## Changing the number

```sql
update account_private.price_check_rules set a_day=100;
```

This counts from the next press on, without a release. 0 to 600 are possible. Vercel's free plan gives
4 hours of processor time in 30 days, and smart search may use 3.5 of them (`docs/smart-search-rollout.md`).
What is left is 60 seconds a day for everything else. A look that somebody makes as slow as possible
costs about two seconds. That is an estimate from a computer, not measured on Vercel. So 30 looks a
day fit, and 30 more can cost up to half an hour more in 30 days. Honest looks cost much less: read
the processor time on Vercel's usage page after a week before raising the number.

## Good to know

- **Anybody can use up the day.** The public key stands in the app's own code, as it has to. With it
  anybody can call the count directly, and the same is possible through our own address. Then the price
  check rests until midnight UTC. Nothing else happens: nothing can be read, and no website is asked.
  A key that only our server knows would close the direct way. It is not built.
- **One sender gets a third of the day at most**, 20 looks, in one running copy of the function
  (`limits.mjs`). When Vercel runs several copies, each of them counts for itself.
- **A look counts when it begins.** One that fails on the way, or finds that its website was asked too
  often in the last ten minutes, has counted.
- **What the number does not cover:** a request that is refused costs a little processor time as well.
  Against very many of those helps only a rate limit in Vercel's firewall for `/api/price-check`.
- **The public key may be an old or a new one** (`eyJ…` or `sb_publishable_…`). If it is ever exchanged,
  change `VITE_SUPABASE_ANON_KEY` on Vercel and release again, as for the rest of the app.
- Supabase's security check may name `price_check_take` as a function that everybody can call. That is
  meant to be so.

## Going back

- **Switch off:** `update account_private.price_check_rules set a_day=0;` works without a release, from
  the next press on. Companies that were read in the last ten minutes can still be answered from memory.
- **App:** release the previous version. It ignores the database part. That does not undo the SQL: the
  tables and the function stay until somebody removes them, and do no harm.
- **Database:** `supabase/rollback/undo-price-check.sql` removes both tables and the function. Run it
  only when no app version that looks at price pages is live, otherwise every press ends with "The
  check did not get through."
