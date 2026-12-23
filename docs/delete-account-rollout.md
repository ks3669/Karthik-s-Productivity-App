# Delete my account: rollout

Account Settings gets a "Delete my account" section. A person sees what will happen, can
download a backup, signs in again, types their username and presses **Delete forever**.
Someone who can no longer unlock their vault finds the same section under the unlock form.

The website has no administrator key. A database function deletes only the account that asks,
accepts no account id, and requires a sign-in less than 10 minutes old.

| What | What happens |
| --- | --- |
| Notes, reminders, Recycle Bin, timer, settings, picture, vault, device key | Deleted |
| Sign-in, email address, username, sessions | Deleted |
| Notes the person owns and shared | Deleted for everyone |
| Lines they typed in other people's notes | Text stays, their account id is removed |
| The notice to those owners | Holds the username until the owner has read it |
| Copies in `contributions.backup_*` | Notes they owned are deleted, their id is removed elsewhere |
| This browser | Everything of that account is removed. Guest work stays |
| Other devices | Close the account and clean up if it was in use there within the last hour. Otherwise they sign out |

## 1. Before: check, change nothing

Run in the Supabase SQL Editor. It only reads.

```sql
select current_user as role,
  (select rolbypassrls from pg_roles where rolname=current_user) as sees_all_rows,
  has_table_privilege('auth.users','delete') as may_delete_users,
  has_table_privilege('auth.users','select') as may_read_users,
  has_table_privilege('auth.users','trigger') as may_add_trigger,
  has_table_privilege('auth.sessions','select') as may_read_sessions,
  to_regprocedure('auth.jwt()') is not null as has_jwt,
  exists(select from information_schema.columns where table_schema='auth' and table_name='sessions'
    and column_name='created_at') as sessions_have_a_start,
  to_regclass('contributions.notices') is not null as has_notices,
  to_regclass('account_private.device_keys') is not null as has_device_keys,
  to_regclass('contributions.backup_shares') as backup_shares,
  to_regclass('contributions.backup_lines') as backup_lines;
```

Every true/false column must be **true**. The last two may both have a name or both be empty.
If only one has a name, stop and ask, because its rows cannot be matched to an owner.

Next, look for anything else that is tied to an account and would block a deletion:

```sql
select conrelid::regclass as table_name, conname, confdeltype
from pg_constraint where contype='f' and confrelid='auth.users'::regclass and confdeltype<>'c';

select tgname, tgenabled, pg_get_triggerdef(oid) from pg_trigger
where tgrelid='auth.users'::regclass and not tgisinternal;
```

The first must return no rows. The second should list only triggers you know. A trigger that
blocks certain email addresses acts on new sign-ups and email changes, not on deletions.

**Stop if any answer differs.** Do not run the next step.

## 2. Database

Review `supabase/delete-account.sql`, then run the whole file. It is one transaction, so if any
part fails, nothing changes. It adds three functions and one trigger and changes no data. It can
be run again. The app before this change ignores it. Then check:

```sql
select has_function_privilege('authenticated','public.delete_my_account()','execute') as people_can,
  has_function_privilege('anon','public.delete_my_account()','execute') as strangers_can,
  exists(select from pg_trigger where tgrelid='auth.users'::regclass and tgname='forget_person') as trigger_ready;
```

Expect true, false, true.

From here on, deleting a user in the Supabase dashboard also removes their id from other
people's notes.

## 3. App

Merge the pull request and approve the release. If the app goes first, the button answers that
deleting accounts is not available yet and deletes nothing.

## 4. Live test

Use a spare account that you create yourself, **never your own account**.

1. In the spare account, write a note, share it with your own account, and add a line to a note
   that your own account shares with it.
2. Open the spare account in a second browser as well.
3. Delete it. Check that the shared note is gone from your account, that the typed line is still
   there, and that you get one notice.
4. Click into the second browser. It should close the account and say why.
5. Signing in to the spare account must fail. In the SQL Editor, with its email address:
   `select count(*) from auth.users where email='…';` should give 0.
6. If you use Google sign-in, repeat with a spare Google account, once choosing the wrong one.

## Good to know

- A deletion cannot be undone, by anyone. Rolling back does not bring an account back.
- Someone who left a shared note earlier is still listed on it. If nobody else is, the owner gets
  a notice that keeps the shared text until they have read it, because it may be the only copy.
- A session keeps working for up to an hour after its account is gone, but finds no data and
  cannot save anything. The app closes it when the server refuses a request.
- On a device where the account was closed, or that slept for over an hour, the app cannot tell a deleted account from an ended
  session, because Supabase answers both the same way. It signs out there. Unsent changes stay
  encrypted with a key that no longer exists, and are removed if the app is opened there more than
  30 days after the last use. Until then the app may mention them, and says they cannot be opened if
  the account was deleted.
- Supabase can keep `auth.audit_log_entries` (account id, sometimes email address or IP address)
  until you delete them or turn off **Write audit logs to the database** under Authentication,
  Audit Logs. Its separate log storage follows Supabase's own retention. Unfinished sign-ins in
  `auth.flow_state` are cleaned up by Supabase after about a day.
- The same person can sign up again with the same email address and username. It is a new, empty
  account.

## Going back

- **App:** release the previous version. The button disappears.
- **Database:** `supabase/rollback/undo-delete-account.sql` switches deletion off. Prefer rolling
  back the app only: without the trigger, a deletion in the dashboard leaves the person's id on
  lines in other people's notes.

## Usage

One request per deletion, plus signing in again. When the server refuses something that a
deleted account would explain, the app asks once whether the account still exists, at most every
five minutes. Everyday use sends nothing extra.
