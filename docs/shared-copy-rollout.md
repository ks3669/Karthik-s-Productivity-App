# One shared copy per note: rollout

The database change goes first. The app before this change keeps working with the new
database, and the new app keeps working with the old one, so neither step is urgent.

## 1. Before

Run in the Supabase SQL Editor. This keeps a private backup inside the database.

```sql
create table contributions.backup_shares as select * from contributions.shares;
create table contributions.backup_lines as select * from contributions.lines;
select (select count(*) from contributions.shares) shares, (select count(*) from contributions.lines) lines;
```

Write down the two numbers.

## 2. Database

Review `supabase/contributions.sql`, then run the whole file. It is one transaction: if any
part fails, nothing changes. It gives up after 10 seconds if it cannot get access, and can
then be run again. Check that the numbers match and that `texts` equals `shares`:

```sql
select (select count(*) from contributions.shares) shares, (select count(*) from contributions.lines) lines,
  (select count(*) from contributions.documents) texts;
```

Open a shared note as its owner and as a guest in the current app, and save an edit.

## 3. App

Merge the pull request and approve the release. Existing copies stay separate until their
owner chooses **Combine copies** in Notes.

Drop both backup tables after about 30 days. They contain shared note text.

```sql
drop table contributions.backup_shares, contributions.backup_lines;
```

## Going back

- **App:** release the previous version. Combined notes keep working in it.
- **Database:** run `supabase/rollback/undo-one-shared-copy.sql`, then
  `supabase/rollback/contributions-before.sql` straight away. Go back to the previous app
  first. This refuses to run once a note has two or more people or combined copies. In that
  case go back to the previous app only.
