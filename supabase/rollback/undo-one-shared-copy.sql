-- Undo one shared copy per note. Review before use. Run this whole file, then
-- run contributions-before.sql straight afterwards. Shared notes show an error
-- between the two. Private notes are not touched.
-- It refuses to run once any note has two or more people or combined copies,
-- because that can only be undone by splitting people apart again. Prefer going
-- back to the previous app version, which works with the new database.
begin;
set local lock_timeout='10s';
lock table contributions.documents,contributions.shares,contributions.lines in access exclusive mode;
do $$
begin
 if exists(select from contributions.documents where merged_into is not null)
   or exists(select from contributions.shares group by document_id having count(*)>1)
   then raise exception 'Notes are already shared as one copy. Roll back the app instead.'; end if;
end $$;
-- Also undoes the notices about deleted and blocked accounts. Text kept only for
-- an unread notice goes with them.
-- "Delete my account" needs the new layout, so it goes too.
drop function if exists public.delete_my_account();
drop trigger if exists forget_person on auth.users;
drop function if exists contributions.forget_person();
drop function if exists contributions.forget_backups(uuid);
drop trigger if exists note_person_deleted on auth.users;
drop trigger if exists note_person_blocked on auth.users;
drop function if exists contributions.person_gone();
drop function if exists contributions.release_person(uuid,text,text);
drop table if exists contributions.notices;
drop trigger drop_unused_document on contributions.shares;
drop function contributions.drop_unused_document();
alter table contributions.shares drop constraint shares_document,drop constraint shares_person,
 add column title text,add column reset_at bigint,add column revision bigint;
delete from contributions.documents d where not exists(select from contributions.shares s where s.document_id=d.id);
alter table contributions.lines drop constraint lines_document;
-- The older app finds a note's lines through the share id.
update contributions.lines l set document_id=s.id from contributions.shares s
 where s.document_id=l.document_id and s.id<>l.document_id;
update contributions.shares s set title=d.title,reset_at=d.reset_at,revision=d.revision,
 changed=greatest(s.changed,d.changed) from contributions.documents d where d.id=s.document_id;
alter table contributions.shares
 alter column title set not null,add check(length(title) between 1 and 160),
 alter column reset_at set not null,alter column reset_at set default 1,
 alter column revision set not null,alter column revision set default 1,
 drop column document_id,drop column names_ok;
alter table contributions.lines rename column document_id to share_id;
alter table contributions.lines add constraint lines_share_id_fkey foreign key(share_id)
 references contributions.shares on delete cascade;
drop table contributions.documents;
commit;
