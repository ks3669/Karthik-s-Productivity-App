# Deleted and blocked accounts on shared notes: rollout

When someone's account is deleted or blocked, the database takes them off every note they
were invited to and leaves the note's owner one notice. If nobody else is on the note, it is
a normal note again. The shared text is kept until the owner has read the notice, so edits
made only there are not lost.

The database change goes first. The app before this change keeps working with the new
database, and the new app keeps working with the old one.

## 1. Before

See who is affected straight away. Anyone already blocked or deleted is taken off notes when
the file runs, and the owners get a notice.

```sql
select u.raw_user_meta_data->>'username' name, u.deleted_at, u.banned_until, count(*) notes
from auth.users u join contributions.shares s on s.guest_id=u.id
where s.state in ('pending','accepted') and (u.deleted_at is not null or u.banned_until>now())
group by 1,2,3;
```

## 2. Database

Review `supabase/contributions.sql`, then run the whole file. It is one transaction, so if any
part fails, nothing changes. It can be run again safely. Then check that both triggers exist:

```sql
select tgname from pg_trigger where tgrelid='auth.users'::regclass and tgname like 'note_person%';
```

It should list `note_person_blocked` and `note_person_deleted`.

## 3. App

Merge the pull request and approve the release.

## Good to know

- Lifting a block does not put the person back. The owner can invite them again.
- Declined, removed and left places give no notice, because they had already ended.
- If an owner's own account is blocked, their guests keep the access they had. If it is
  deleted, their shared notes are deleted with it. Neither is changed here.

## Going back

- **App:** release the previous version. Notices wait in the database.
- **Database:** stop new notices with the lines below. People already taken off notes stay off.

```sql
drop trigger if exists note_person_deleted on auth.users;
drop trigger if exists note_person_blocked on auth.users;
```
