-- Apply in the Supabase SQL Editor before releasing "Delete my account".
-- Needs contributions.sql and account-storage.sql. Safe to run again. It adds three
-- functions and one trigger, and changes no existing data.
begin;

-- The copies made before the shared-notes upgrade (docs/shared-copy-rollout.md) are plain
-- tables, so nothing in them goes with an account by itself. Notes the person owned are
-- deleted. In other people's notes the text stays and only the person's id is removed.
create or replace function contributions.forget_backups(person uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
 nobody constant uuid := '00000000-0000-0000-0000-000000000000';
 shares constant regclass := to_regclass('contributions.backup_shares');
 lines constant regclass := to_regclass('contributions.backup_lines');
 -- Copies made before the upgrade link a line to its share, later ones to its document.
 old_layout boolean;
begin
 if lines is not null then
   old_layout := exists(select from pg_catalog.pg_attribute
     where attrelid=lines and attname='share_id' and not attisdropped);
   if shares is not null then
     execute case when old_layout
       then 'delete from contributions.backup_lines l using contributions.backup_shares s where s.owner_id=$1 and l.share_id=s.id'
       else 'delete from contributions.backup_lines l using contributions.backup_shares s where s.owner_id=$1 and l.document_id=s.document_id'
     end using person;
   end if;
   execute 'update contributions.backup_lines set author=$2 where author=$1' using person,nobody;
 end if;
 if shares is not null then
   execute 'delete from contributions.backup_shares where owner_id=$1' using person;
   -- The row also holds the title of the other person's note, so it stays.
   execute 'update contributions.backup_shares set guest_id=$2,attention=null where guest_id=$1' using person,nobody;
   execute 'update contributions.backup_shares set attention=null where attention=$1' using person;
 end if;
end $$;
revoke all on function contributions.forget_backups(uuid) from public,anon,authenticated;

-- Removes the person's id from text that stays in other people's notes. This runs for
-- every deletion, including one made in the Supabase dashboard. Triggers run in name
-- order, so it comes before note_person_deleted, which tells the owners.
create or replace function contributions.forget_person()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 place record;
begin
 -- Lock every text involved first, in one order. A save already under way finishes and is
 -- included. A later one finds that this person is gone.
 perform 1 from contributions.documents d where d.owner_id=old.id or old.id=any(d.readers)
   or exists(select from contributions.shares s where s.document_id=d.id and s.guest_id=old.id)
   or exists(select from contributions.lines l where l.document_id=d.id and l.author=old.id)
   order by d.id for update;
 -- Nobody has this id, so the app shows these lines as written by someone who left.
 update contributions.lines set author='00000000-0000-0000-0000-000000000000' where author=old.id;
 update contributions.documents set readers=array_remove(readers,old.id) where old.id=any(readers);
 -- Someone who left a note is still listed on it. If nobody else is, the shared text would go
 -- with them, although its owner can still open it. A notice keeps it for the owner, as it does
 -- for a person who had not left (see release_person).
 for place in select s.id,s.document_id,d.owner_id,d.source_ref
   from contributions.shares s join contributions.documents d on d.id=s.document_id
   where s.guest_id=old.id and s.state not in ('pending','accepted') and d.merged_into is null
     and not exists(select from contributions.shares o where o.document_id=d.id and o.id<>s.id)
   order by s.document_id loop
   begin
     insert into contributions.notices(owner_id,document_id,share_id,source_ref,name,reason)
       values(place.owner_id,place.document_id,place.id,place.source_ref,
         left(coalesce(old.raw_user_meta_data->>'username','Member'),40),'deleted');
   exception when foreign_key_violation then
     null; -- The owner is being deleted too, so there is nobody to tell.
   end;
 end loop;
 perform contributions.forget_backups(old.id);
 return old;
end $$;
revoke all on function contributions.forget_person() from public,anon,authenticated;
create or replace trigger forget_person before delete on auth.users
 for each row execute function contributions.forget_person();

-- Stop here, not during someone's deletion, if the backup tables look different from expected.
do $$ begin perform contributions.forget_backups(gen_random_uuid()); end $$;

-- Deletes the caller's own account. It accepts no account id, so nobody else can be named.
create or replace function public.delete_my_account()
returns boolean language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 tries integer := 0;
begin
 if me is null then raise exception 'account_unavailable'; end if;
 -- Asking again after a lost reply. There is nothing left to delete.
 if not exists(select from auth.users where id=me) then return true; end if;
 if not exists(select from auth.users where id=me and deleted_at is null
   and (banned_until is null or banned_until<=now())) then
   raise exception 'account_unavailable';
 end if;
 -- Every sign-in creates a session row. Refreshing a token keeps the old row and its time.
 if not exists(select from auth.sessions where id=(auth.jwt()->>'session_id')::uuid
   and user_id=me and created_at>now()-interval '10 minutes') then
   raise exception 'fresh_sign_in_required';
 end if;
 loop
   begin
     delete from auth.users where id=me;
     exit;
   exception when deadlock_detected then
     -- Someone else's change crossed with this one. Undoing this attempt lets theirs finish.
     tries := tries+1;
     if tries>=3 then raise; end if;
   end;
 end loop;
 -- Never report success for an account that is still there.
 if exists(select from auth.users where id=me) then raise exception 'not_deleted'; end if;
 return true;
end $$;
revoke all on function public.delete_my_account() from public,anon,authenticated;
grant execute on function public.delete_my_account() to authenticated;
notify pgrst, 'reload schema';
commit;
