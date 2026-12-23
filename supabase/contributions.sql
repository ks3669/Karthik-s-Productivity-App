-- Apply in Supabase SQL Editor as the database owner.
begin;
create schema if not exists contributions;
revoke all on schema contributions from public,anon,authenticated;
-- Keep the search index outside the exposed API schema. A duplicate aborts the
-- signup transaction, including two concurrent attempts for the same name.
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create table if not exists contributions.directory(
 uid uuid primary key references auth.users(id) on delete cascade,
 handle text unique,
 email_key text unique
);
alter table contributions.directory enable row level security;
create index if not exists directory_handle_trgm on contributions.directory
 using gin (handle extensions.gin_trgm_ops);

create or replace function contributions.sync_directory()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.deleted_at is not null then
   delete from contributions.directory where uid=new.id;
 else
   insert into contributions.directory(uid,handle,email_key)
   values(new.id,nullif(lower(btrim(new.raw_user_meta_data->>'username')),''),nullif(lower(btrim(new.email)),''))
   on conflict(uid) do update set handle=excluded.handle,email_key=excluded.email_key;
 end if;
 return new;
end $$;
revoke all on function contributions.sync_directory() from public,anon,authenticated;
drop trigger if exists sync_note_directory on auth.users;
create trigger sync_note_directory after insert or update of email,raw_user_meta_data,deleted_at
 on auth.users for each row execute function contributions.sync_directory();
insert into contributions.directory(uid,handle,email_key)
 select id,nullif(lower(btrim(raw_user_meta_data->>'username')),''),nullif(lower(btrim(email)),'')
 from auth.users where deleted_at is null
 on conflict(uid) do update set handle=excluded.handle,email_key=excluded.email_key;

create table if not exists contributions.members(
 uid uuid primary key references auth.users on delete cascade,
 sent_on date not null default current_date, sent int not null default 0
);
alter table contributions.members
 add column if not exists lookup_start timestamptz default now() not null,
 add column if not exists lookups int default 0 not null;
-- One shared text per note. The private original is never stored here.
create table if not exists contributions.documents(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 title text not null check(length(title) between 1 and 160),
 -- The owner's own reference to the note. Never returned to a guest.
 source_ref text check(length(source_ref) between 1 and 100),
 revision bigint not null default 1, reset_at bigint not null default 1,
 changed timestamptz not null default now(),
 -- Set on an earlier copy that was combined into another one. It is read-only,
 -- for the owner and the guests who had it.
 merged_into uuid references contributions.documents on delete cascade,
 readers uuid[] not null default '{}',
 unique(id,owner_id)
);
create unique index if not exists documents_source on contributions.documents(owner_id,source_ref)
 where merged_into is null;
create index if not exists documents_merged on contributions.documents(merged_into);
-- One row per invited person. Apps and saved links address a note by this id.
create table if not exists contributions.shares(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 guest_id uuid not null references auth.users on delete cascade,
 mode text not null check(mode in ('read','write')),
 state text not null default 'pending' check(state in ('pending','accepted','declined','revoked','left')),
 attention uuid, changed timestamptz not null default now(),
 check(owner_id<>guest_id)
);
create table if not exists contributions.lines(
 document_id uuid,
 ordinal bigint generated always as identity,
 body text not null check(octet_length(body)<=8192 and body !~ E'[\r\n]'),
 author uuid not null, modified bigint not null default 1, version bigint not null default 1,
 primary key(document_id,ordinal)
);
alter table contributions.shares
 add column if not exists document_id uuid,
 -- True once this guest was told that other guests see their name and picture.
 add column if not exists names_ok boolean not null default false;

-- Move an older installation over. Each existing share gets a document with the
-- same id, so no text is rewritten and nobody gains access. Nothing is grouped:
-- the server cannot know which shares came from one note.
do $$
begin
 if exists(select from information_schema.columns where table_schema='contributions'
   and table_name='shares' and column_name='title') then
   set local lock_timeout='10s';
   lock table contributions.shares,contributions.lines in access exclusive mode;
   insert into contributions.documents(id,owner_id,title,revision,reset_at,changed)
     select id,owner_id,title,revision,reset_at,changed from contributions.shares;
   update contributions.shares set document_id=id;
   alter table contributions.shares drop column title,drop column revision,drop column reset_at;
   alter table contributions.lines drop constraint lines_share_id_fkey;
   alter table contributions.lines rename column share_id to document_id;
 end if;
 if not exists(select from pg_constraint where conname='shares_person'
   and conrelid='contributions.shares'::regclass) then
   alter table contributions.shares alter column document_id set not null,
     add constraint shares_document foreign key(document_id,owner_id)
       references contributions.documents(id,owner_id) on delete cascade,
     add constraint shares_person unique(document_id,guest_id);
   alter table contributions.lines add constraint lines_document foreign key(document_id)
     references contributions.documents on delete cascade;
 end if;
end $$;
create index if not exists shares_owner on contributions.shares(owner_id,changed desc);
create index if not exists shares_guest on contributions.shares(guest_id,changed desc);

-- Tells an owner once that someone's account was deleted or blocked. The row
-- goes when the owner has read it. Until then it also keeps the shared text.
create table if not exists contributions.notices(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 document_id uuid not null references contributions.documents on delete cascade,
 -- The place that person had, which the owner's note may be linked to.
 share_id uuid not null,
 source_ref text,
 name text not null,
 reason text not null check(reason in ('deleted','blocked')),
 created timestamptz not null default now()
);
create index if not exists notices_owner on contributions.notices(owner_id);
create index if not exists notices_document on contributions.notices(document_id);

-- A shared text nobody is listed on cannot be reached, so it is not kept.
create or replace function contributions.drop_unused_document()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Wait for anyone else leaving at this moment, so the last one is noticed.
 perform 1 from contributions.documents where id=old.document_id for update;
 delete from contributions.documents d where d.id=old.document_id and d.merged_into is null
   and not exists(select from contributions.shares s where s.document_id=d.id)
   and not exists(select from contributions.notices n where n.document_id=d.id);
 return null;
end $$;
revoke all on function contributions.drop_unused_document() from public,anon,authenticated;
drop trigger if exists drop_unused_document on contributions.shares;
create trigger drop_unused_document after delete on contributions.shares
 for each row execute function contributions.drop_unused_document();
drop trigger if exists drop_unused_document on contributions.notices;
create trigger drop_unused_document after delete on contributions.notices
 for each row execute function contributions.drop_unused_document();

-- Take someone whose account is deleted or blocked off every note they were
-- invited to, and tell each owner. The note then has one person fewer, or is
-- not shared at all. If a block is lifted, the owner can invite them again.
create or replace function contributions.release_person(person uuid,label text,why text)
returns void language plpgsql security definer set search_path='' as $$
declare
 place record;
 doc contributions.documents%rowtype;
begin
 for place in select id from contributions.shares where guest_id=person
   and state in ('pending','accepted') order by document_id loop
   -- Lock the text first, like every other change to who is on it. Look again if
   -- it was combined into another one while waiting.
   loop
     select d.* into doc from contributions.documents d where d.id=(
       select document_id from contributions.shares where id=place.id) for update;
     exit when doc.id is null or exists(select from contributions.shares
       where id=place.id and document_id=doc.id);
   end loop;
   continue when not exists(select from contributions.shares
     where id=place.id and state in ('pending','accepted'));
   begin
     insert into contributions.notices(owner_id,document_id,share_id,source_ref,name,reason)
       values(doc.owner_id,doc.id,place.id,doc.source_ref,left(coalesce(label,'Member'),40),why);
   exception when foreign_key_violation then
     null; -- The owner is being deleted too, so there is nobody to tell.
   end;
   delete from contributions.shares where id=place.id;
   update contributions.documents set readers=array_remove(readers,person) where merged_into=doc.id;
   update contributions.documents set revision=revision+1 where id=doc.id;
 end loop;
end $$;
revoke all on function contributions.release_person(uuid,text,text) from public,anon,authenticated;

create or replace function contributions.person_gone()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   -- Before the row goes, because its places on notes go with it.
   perform contributions.release_person(old.id,old.raw_user_meta_data->>'username','deleted');
   return old;
 elsif new.deleted_at is not null or new.banned_until>now() then
   -- Let an invitation being sent to them finish first, so it is included.
   insert into contributions.members(uid) values(new.id) on conflict do nothing;
   perform 1 from contributions.members where uid=new.id for update;
   perform contributions.release_person(new.id,old.raw_user_meta_data->>'username',
     case when new.deleted_at is not null then 'deleted' else 'blocked' end);
 end if;
 return null;
end $$;
revoke all on function contributions.person_gone() from public,anon,authenticated;
drop trigger if exists note_person_deleted on auth.users;
create trigger note_person_deleted before delete on auth.users
 for each row execute function contributions.person_gone();
drop trigger if exists note_person_blocked on auth.users;
create trigger note_person_blocked after update of deleted_at,banned_until on auth.users
 for each row execute function contributions.person_gone();
-- Anyone deleted or blocked before this was installed.
do $$ begin
 perform contributions.release_person(id,raw_user_meta_data->>'username',
   case when deleted_at is not null then 'deleted' else 'blocked' end)
   from auth.users where deleted_at is not null or banned_until>now();
end $$;

alter table contributions.notices enable row level security;
alter table contributions.members enable row level security;
alter table contributions.documents enable row level security;
alter table contributions.shares enable row level security;
alter table contributions.lines enable row level security;
revoke all on all tables in schema contributions from public,anon,authenticated;

-- No direct client grants. Always derive identity from the verified session.
create or replace function public.contribution(action text,args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 peer uuid;
 item contributions.shares%rowtype;
 doc contributions.documents%rowtype;
 target uuid;
 merging uuid[];
 mine boolean;
 result jsonb;
 n bigint;
 next_state text;
 term text := lower(btrim(args->>'query'));
 since bigint := coalesce((args->>'revision')::bigint,0);
begin
 if me is null or not exists(select from auth.users where id=me and email_confirmed_at is not null and deleted_at is null and (banned_until is null or banned_until<=now()))
   then raise exception 'verified_account_required'; end if;
 if args is null or octet_length(args::text)>131072 then raise exception 'too_large'; end if;
 if action='search' then
   -- Charge hits and misses alike. Escape LIKE wildcards in usernames.
   if term is null or length(term) not between 3 and 254 then return '[]'; end if;
   insert into contributions.members as m(uid,lookups) values(me,1)
     on conflict(uid) do update set
       lookups=case when m.lookup_start<=now()-interval '1 hour' then 1 else m.lookups+1 end,
       lookup_start=case when m.lookup_start<=now()-interval '1 hour' then now() else m.lookup_start end
     returning lookups into n;
   if n>60 then raise exception 'lookup_limit'; end if;
   if strpos(term,'@')=0 and term !~ '^[a-z0-9_.-]{3,24}$' then return '[]'; end if;
   select coalesce(jsonb_agg(jsonb_build_object('id',person.id,
     'email',case when person.exact then person.email else null end,
     'name',person.username,'avatar',case when octet_length(k.value::text)<128000 then k.value end)
     order by person.score desc,person.id),'[]')
     into result from (
       select u.id,u.email,left(coalesce(u.raw_user_meta_data->>'username','Member'),40) username,
         (d.email_key=term or d.handle=term) as exact,
         case when d.handle=term or d.email_key=term then 3
              when starts_with(d.handle,term) then 2
              else extensions.similarity(d.handle,term) end score
       from contributions.directory d join auth.users u on u.id=d.uid
       where d.uid<>me and u.email_confirmed_at is not null and u.email is not null
         and (u.banned_until is null or u.banned_until<=now()) and u.deleted_at is null
         and (d.email_key=term or (strpos(term,'@')=0 and
           (d.handle like '%'||replace(term,'_','!_')||'%' escape '!' or
            (length(term)>=4 and d.handle operator(extensions.%) term))))
       order by score desc,u.id limit 5
     ) person left join public.playground_kv k on k.user_id=person.id and k.key='karthik_playground_avatar_v1';
   return result;
 elsif action='library' then
   -- Return metadata only, with one avatar per collaborator regardless of note count.
   with accepted as (
     select s.id,d.title,s.mode,d.id doc,case when s.owner_id=me then d.source_ref end source,greatest(s.changed,d.changed) changed,s.owner_id=me as owner,
       (select count(*)+1 from contributions.shares o where o.document_id=d.id and o.state='accepted') people,
       case when s.owner_id=me then s.guest_id else s.owner_id end peer
     from contributions.shares s join contributions.documents d on d.id=s.document_id
     where s.state='accepted' and (s.owner_id=me or s.guest_id=me)
   )
   select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
     'id',a.id,'doc',a.doc,'source',a.source,'people',a.people,'title',a.title,'access',a.mode,'owner',a.owner,'state','accepted',
     'peer',a.peer,'name',left(coalesce(u.raw_user_meta_data->>'username','Member'),40))
     order by a.changed desc) from accepted a join auth.users u on u.id=a.peer),'[]'),
     'avatars',coalesce((select jsonb_object_agg(k.user_id,k.value) from public.playground_kv k
       where k.key='karthik_playground_avatar_v1' and not (coalesce(args->'known','[]'::jsonb) ? k.user_id::text)
         and k.user_id in (select a.peer from accepted a)
         and octet_length(k.value::text)<128000),'{}')) into result;
   return result;
 elsif action='count' then
   -- Notices are only for an app that can show them, which asks for them.
   return to_jsonb((select count(*) from contributions.shares where (owner_id=me or guest_id=me) and attention=me)
     + case when args->'notices' is not distinct from 'true'::jsonb
         then (select count(*) from contributions.notices where owner_id=me) else 0 end);
 elsif action='notice_text' then
   -- The shared text a notice is keeping, for its owner only.
   select document_id into target from contributions.notices where id=(args->>'id')::uuid and owner_id=me;
   if target is null then raise exception 'unavailable'; end if;
   return (select coalesce(jsonb_agg(body order by ordinal),'[]') from contributions.lines where document_id=target);
 elsif action='notice_done' then
   delete from contributions.notices where owner_id=me
     and id in (select v::uuid from jsonb_array_elements_text(args->'ids') v);
   return 'true';
 elsif action='inbox' then
   insert into contributions.members(uid) values(me) on conflict do nothing;
   select jsonb_agg(jsonb_build_object('id',s.id,'doc',d.id,'title',d.title,'owner',s.owner_id=me,
     'source',case when s.owner_id=me then d.source_ref end,
     'people',case when s.owner_id=me or s.state in ('pending','accepted') then
       (select count(*)+1 from contributions.shares o where o.document_id=d.id and o.state='accepted') end,
     'state',s.state,'access',s.mode,'unread',s.attention is not distinct from me,
     'name',left(coalesce(u.raw_user_meta_data->>'username','Member'),40)) order by greatest(s.changed,d.changed) desc)
     into result from contributions.shares s join contributions.documents d on d.id=s.document_id join auth.users u
       on u.id=case when s.owner_id=me then s.guest_id else s.owner_id end
     where s.owner_id=me or (s.guest_id=me and (s.state in ('pending','accepted') or s.attention=me));
   result := jsonb_build_object('items',coalesce(result,'[]'::jsonb));
   if args->'notices' is distinct from 'true'::jsonb then return result; end if;
   return result || jsonb_build_object('notices',(select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'share',n.share_id,'doc',d.id,'title',d.title,
       'source',n.source_ref,'name',n.name,'reason',n.reason,
       'others',(select count(*) from contributions.shares s where s.document_id=d.id and s.state in ('pending','accepted')),
       -- True when reading this notice also ends the shared text.
       'last',not exists(select from contributions.shares s where s.document_id=d.id),
       'edited',d.reset_at>1 or exists(select from contributions.lines l where l.document_id=d.id and l.modified>1),
       'earlier',(select count(*) from contributions.documents o where o.merged_into=d.id)) order by n.created desc,n.id),'[]')
       from contributions.notices n join contributions.documents d on d.id=n.document_id where n.owner_id=me));
 elsif action='invite' then
   -- A fuzzy result supplies the selected handle instead of a private email.
   select id into peer from auth.users where id=(args->>'recipient')::uuid
     and (email=args->>'email' or (args->>'email' is null and raw_user_meta_data->>'username'=args->>'handle'))
     and email_confirmed_at is not null and deleted_at is null
     and (banned_until is null or banned_until<=now());
   if peer is null or peer=me then raise exception 'invalid_invite'; end if;
   insert into contributions.members(uid) select unnest(array[me,peer]) order by 1 on conflict do nothing;
   perform 1 from contributions.members where uid in (me,peer) order by uid for update;
   -- They may have been blocked while this waited.
   if not exists(select from auth.users where id=peer and deleted_at is null
     and (banned_until is null or banned_until<=now())) then raise exception 'invalid_invite'; end if;
   if args->>'document' is not null then
     -- Join the existing shared text. Any text in the request is ignored.
     select * into doc from contributions.documents
       where id=(args->>'document')::uuid and owner_id=me and merged_into is null for update;
     if doc.id is null then raise exception 'unavailable'; end if;
     select * into item from contributions.shares where document_id=doc.id and guest_id=peer;
     if item.state in ('pending','accepted') then raise exception 'already_invited'; end if;
     if (select count(*) from contributions.shares where document_id=doc.id and state in ('pending','accepted'))>=19
       then raise exception 'people_limit'; end if;
   else
     -- A copy that nobody is on any more does not stop the owner sharing afresh.
     update contributions.documents d set source_ref=null where owner_id=me and source_ref=args->>'source'
       and merged_into is null and not exists(select from contributions.shares s
         where s.document_id=d.id and s.state in ('pending','accepted'));
     -- Never put a new person on text the owner did not just review.
     if exists(select from contributions.documents where owner_id=me and source_ref=args->>'source' and merged_into is null)
       then raise exception 'already_shared'; end if;
     if jsonb_typeof(args->'lines') is distinct from 'array' or jsonb_array_length(args->'lines') not between 1 and 400
       or exists(select from jsonb_array_elements(args->'lines') e where jsonb_typeof(e)<>'string')
       or (select sum(octet_length(v)) from jsonb_array_elements_text(args->'lines') e(v))>98304
       then raise exception 'too_large'; end if;
   end if;
   insert into contributions.members as m(uid,sent) values(me,1)
     on conflict(uid) do update set sent=case when m.sent_on=current_date then m.sent+1 else 1 end,
     sent_on=current_date returning sent into n;
   if n>10 then raise exception 'invite_limit'; end if;
   if item.id is null and (select count(*) from contributions.shares where owner_id=me)>=50 then raise exception 'share_limit'; end if;
   if (select count(*) from contributions.shares where guest_id=peer and state='pending')>=30
     then raise exception 'inbox_full'; end if;
   if doc.id is null then
     insert into contributions.documents(owner_id,title,source_ref)
       values(me,btrim(args->>'title'),args->>'source') returning * into doc;
     insert into contributions.lines(document_id,body,author)
       select doc.id,e.val,me from jsonb_array_elements_text(args->'lines') with ordinality e(val,pos) order by e.pos;
   elsif doc.source_ref is null and args->>'source' is not null then
     update contributions.documents set source_ref=args->>'source' where id=doc.id and not exists(
       select from contributions.documents d where d.owner_id=me and d.source_ref=args->>'source' and d.merged_into is null);
   end if;
   if item.id is not null then
     update contributions.shares set state='pending',mode=args->>'access',attention=peer,names_ok=false,changed=now()
       where id=item.id;
   else
     insert into contributions.shares(owner_id,guest_id,document_id,mode,attention)
       values(me,peer,doc.id,args->>'access',peer) returning id into item.id;
   end if;
   if args->>'document' is not null then
     update contributions.documents set revision=revision+1 where id=doc.id;
   end if;
   return to_jsonb(item.id);
 elsif action='combine' then
   -- Turn separate copies of one note into a single shared text. The owner names
   -- the revision of every copy they reviewed, which covers text, people and roles.
   target := (args->>'document')::uuid;
   if target is null or jsonb_typeof(args->'others') is distinct from 'object'
     or (select count(*) from jsonb_object_keys(args->'others')) not between 1 and 49
     then raise exception 'invalid_document'; end if;
   select array_agg(k::uuid) into merging from jsonb_object_keys(args->'others') k;
   if target=any(merging) then raise exception 'invalid_document'; end if;
   perform 1 from contributions.documents where owner_id=me and (id=target or id=any(merging)) order by id for update;
   if (select count(*) from contributions.documents where (id=target or id=any(merging))
       and owner_id=me and merged_into is null)<>cardinality(merging)+1
     then raise exception 'unavailable'; end if;
   if exists(select from contributions.documents d where (d.id=target or d.id=any(merging)) and d.revision is distinct from
       case when d.id=target then since else (args->'others'->>d.id::text)::bigint end)
     then raise exception 'changed_copy'; end if;
   if (select count(distinct guest_id) from contributions.shares
       where (document_id=target or document_id=any(merging)) and state in ('pending','accepted'))>19
     then raise exception 'people_limit'; end if;
   -- Above every revision an open tab may hold, so line numbers from one copy
   -- can never be applied to another. Those tabs get the full text instead.
   select max(revision)+1 into n from contributions.documents where id=target or id=any(merging);
   update contributions.documents set merged_into=target where merged_into=any(merging);
   update contributions.notices set document_id=target where document_id=any(merging);
   update contributions.documents d set merged_into=target,source_ref=null,readers=coalesce((select array_agg(guest_id)
     from contributions.shares s where s.document_id=d.id and s.state='accepted'),'{}') where d.id=any(merging);
   -- Marked until the end, so it survives losing its last person to a duplicate.
   update contributions.documents set merged_into=id where id=target;
   -- Someone invited more than once keeps one place, with the lower access.
   update contributions.shares s set mode='read' where (document_id=target or document_id=any(merging))
     and state in ('pending','accepted') and exists(select from contributions.shares o
       where (o.document_id=target or o.document_id=any(merging)) and o.guest_id=s.guest_id
         and o.state in ('pending','accepted') and o.mode='read');
   delete from contributions.shares where id in (select id from (
     select id,row_number() over(partition by guest_id order by
       case state when 'accepted' then 0 when 'pending' then 1 else 2 end,(document_id=target) desc,changed desc,id) place
     from contributions.shares where document_id=target or document_id=any(merging)) x where place>1);
   update contributions.shares set document_id=target,changed=now(),
     -- Someone removed earlier must not learn about the text they were moved to.
     attention=case when state='accepted' then guest_id when state<>'pending' and attention=guest_id then null else attention end
     where document_id=target or document_id=any(merging);
   update contributions.documents set revision=n,reset_at=n,changed=now(),merged_into=null,
     source_ref=coalesce(source_ref,case when not exists(select from contributions.documents d
       where d.owner_id=me and d.source_ref=args->>'source' and d.merged_into is null) then args->>'source' end)
     where id=target;
   return 'true';
 end if;

 -- Serialize permission changes with edits by locking the shared text first.
 -- Readers can share a lock. Look again if the copy was combined while waiting.
 loop
   select document_id into target from contributions.shares where id=(args->>'id')::uuid
     and (owner_id=me or guest_id=me);
   if action in ('open','previous') then
     select * into doc from contributions.documents where id=target for share;
   else
     select * into doc from contributions.documents where id=target for update;
   end if;
   select * into item from contributions.shares where id=(args->>'id')::uuid
     and (owner_id=me or guest_id=me);
   if item.id is null then raise exception 'unavailable'; end if;
   exit when item.document_id=doc.id;
 end loop;
 mine := item.owner_id=me;
 peer := case when mine then item.guest_id else item.owner_id end;
 if action='seen' then
   update contributions.shares set attention=null where id=item.id and attention=me and state<>'pending';
   return 'true';
 elsif action='delete' and mine then
   update contributions.documents set readers=array_remove(readers,item.guest_id) where merged_into=doc.id;
   delete from contributions.shares where id=item.id;
   update contributions.documents set revision=revision+1 where id=doc.id;
   return 'true';
 elsif action='delete_all' and mine then
   delete from contributions.documents where id=doc.id;
   return 'true';
 elsif action in ('accept','decline') and not mine and item.state='pending' then
   next_state := case when action='accept' then 'accepted' else 'declined' end;
 elsif action='revoke' and mine and item.state in ('pending','accepted') then
   next_state := 'revoked';
 elsif action='leave' and not mine and item.state='accepted' then
   next_state := 'left';
 elsif action='permission' and mine and item.state='accepted' then
   update contributions.shares set mode=args->>'access',attention=peer,changed=now() where id=item.id;
   update contributions.documents set revision=revision+1 where id=doc.id;
   return 'true';
 elsif action='names' and not mine and item.state='accepted' then
   update contributions.shares set names_ok=true where id=item.id and not names_ok;
   if found then update contributions.documents set revision=revision+1 where id=doc.id; end if;
   return 'true';
 end if;
 if next_state is not null then
   update contributions.shares set state=next_state,attention=peer,changed=now(),
     names_ok=names_ok or (action='accept' and args->'names' is not distinct from 'true'::jsonb) where id=item.id;
   if next_state in ('revoked','left') then
     update contributions.documents set readers=array_remove(readers,item.guest_id) where merged_into=doc.id;
   end if;
   update contributions.documents set revision=revision+1 where id=doc.id;
   return 'true';
 end if;
 if not mine and item.state<>'accepted' then raise exception 'unavailable'; end if;
 if action in ('previous','delete_previous') then
   -- Earlier copies: the owner sees all, a guest only the one they had.
   if action='delete_previous' then
     if not mine then raise exception 'unavailable'; end if;
     delete from contributions.documents where id=(args->>'copy')::uuid and merged_into=doc.id;
     if not found then raise exception 'unavailable'; end if;
     update contributions.documents set revision=revision+1 where id=doc.id;
     return 'true';
   elsif args->>'copy' is null then
     return (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'changed',d.changed,'names',
       case when mine then (select coalesce(jsonb_agg(left(coalesce(u.raw_user_meta_data->>'username','Member'),40)),'[]')
         from auth.users u where u.id=any(d.readers)) else '[]'::jsonb end) order by d.changed desc),'[]')
       from contributions.documents d where d.merged_into=doc.id and (mine or me=any(d.readers)));
   end if;
   if not exists(select from contributions.documents d where d.id=(args->>'copy')::uuid
     and d.merged_into=doc.id and (mine or me=any(d.readers))) then raise exception 'unavailable'; end if;
   return (select coalesce(jsonb_agg(body order by ordinal),'[]') from contributions.lines
     where document_id=(args->>'copy')::uuid);
 end if;
 if action='open' then
   if doc.revision=since then return '{"unchanged":true}'; end if;
   -- A delete or combined copy invalidates incremental snapshots.
   if since<doc.reset_at or since>doc.revision then since:=0; end if;
   -- 'by' matches a person's key below. It is empty for someone who left.
   select jsonb_agg(jsonb_build_object('id',l.ordinal,'body',l.body,'mine',l.author=me,'version',l.version,
     'by',case when l.author=item.owner_id then 'owner' else s.id::text end)
     order by l.ordinal) into result from contributions.lines l left join contributions.shares s
       on s.document_id=doc.id and s.guest_id=l.author and s.state='accepted'
     where l.document_id=doc.id and l.modified>since;
   return jsonb_build_object('partial',since>0,'revision',doc.revision,'state',item.state,'access',item.mode,
     'lines',coalesce(result,'[]'::jsonb),'peer',peer,'doc',doc.id,'told',mine or item.names_ok,
     'earlier',(select count(*) from contributions.documents d where d.merged_into=doc.id and (mine or me=any(d.readers))),
     -- Guests see accepted people only, never an email or account id. A guest who
     -- was not told yet stays unnamed to other guests.
     'people',(select jsonb_agg(jsonb_build_object('key',p.key,'role',p.role,'state',p.state,'me',p.uid=me,
         'name',case when p.visible then left(coalesce(u.raw_user_meta_data->>'username','Member'),40) end)
         || case when p.visible and p.place<=8 and p.uid<>me and args->'known' is not null and not (args->'known' ? p.key)
              and octet_length(k.value::text)<128000 then jsonb_build_object('avatar',k.value) else '{}'::jsonb end
         order by p.place)
       from (select x.*,row_number() over(order by x.key<>'owner',x.since,x.key) place from (
         select 'owner' "key",item.owner_id uid,'owner' role,'accepted' state,true visible,null::timestamptz since
         union all
         select s.id::text,s.guest_id,s.mode,s.state,mine or s.guest_id=me or s.names_ok,s.changed
           from contributions.shares s where s.document_id=doc.id
             and (s.state='accepted' or (mine and s.state='pending'))) x) p
       join auth.users u on u.id=p.uid
       left join public.playground_kv k on k.user_id=p.uid and k.key='karthik_playground_avatar_v1'),
     'avatar',case when item.state='accepted' and since=0 and args->'known' is null then
       (select value from public.playground_kv where user_id=peer and key='karthik_playground_avatar_v1'
        and octet_length(value::text)<128000) end);
 end if;
 if not mine and item.mode<>'write' then raise exception 'read_only'; end if;
 -- A document save replaces one poll. Each number references an unchanged
 -- 1-based line in this revision. Strings are new text authored by the caller.
 if action='document' then
   if since is distinct from doc.revision then
     return public.contribution('open',args) || '{"saved":false}'::jsonb;
   end if;
   declare
     ids bigint[];
     bodies text[];
     authors uuid[];
     entry jsonb;
     pos integer := 0;
     source integer;
     previous integer := 0;
     content text;
     writer uuid;
     bytes integer := 0;
   begin
     if jsonb_typeof(args->'lines') is distinct from 'array'
       or jsonb_array_length(args->'lines') not between 1 and 400 then
       raise exception 'too_large';
     end if;
     select array_agg(ordinal order by ordinal), array_agg(body order by ordinal),
            array_agg(author order by ordinal)
       into ids,bodies,authors from contributions.lines where document_id=doc.id;
     for entry in select value from jsonb_array_elements(args->'lines') loop
       pos := pos+1;
       if jsonb_typeof(entry)='number' and entry::text ~ '^[1-9][0-9]{0,2}$' then
         source := entry::integer;
         if source<=previous or ids[source] is null then raise exception 'invalid_document'; end if;
         previous := source;
         content := bodies[source];
         writer := authors[source];
       elsif jsonb_typeof(entry)='string' then
         content := entry #>> '{}';
         writer := me;
       else
         raise exception 'invalid_document';
       end if;
       bytes := bytes+octet_length(content);
       if bytes>98304 then raise exception 'too_large'; end if;
       if ids[pos] is null then
         insert into contributions.lines(document_id,body,author,modified)
           values(doc.id,content,writer,doc.revision+1);
       elsif bodies[pos]<>content or authors[pos]<>writer then
         update contributions.lines set body=content,author=writer,
           modified=doc.revision+1,version=version+1
           where document_id=doc.id and ordinal=ids[pos];
       end if;
     end loop;
     if pos<cardinality(ids) then
       delete from contributions.lines where document_id=doc.id and ordinal>ids[pos];
     end if;
     update contributions.documents set revision=revision+1,changed=now(),
       reset_at=case when pos<cardinality(ids) then revision+1 else reset_at end where id=doc.id;
     return public.contribution('open',args) || '{"saved":true}'::jsonb;
   end;
 end if;
 if action='append' then
   if (select count(*) from contributions.lines where document_id=doc.id)>=400 then raise exception 'too_large'; end if;
   insert into contributions.lines(document_id,body,author,modified) values(doc.id,args->>'body',me,doc.revision+1);
 elsif action in ('edit','remove') then
   n := (args->>'line')::bigint;
   if action='edit' then
     update contributions.lines set body=args->>'body',author=me,modified=doc.revision+1,version=version+1
       where document_id=doc.id and ordinal=n and version=(args->>'version')::bigint;
   else
     delete from contributions.lines where document_id=doc.id and ordinal=n and version=(args->>'version')::bigint;
   end if;
   if not found then raise exception 'stale_line'; end if;
 else
   raise exception 'unavailable';
 end if;
 if (select sum(octet_length(body)) from contributions.lines where document_id=doc.id)>98304
   then raise exception 'too_large'; end if;
 update contributions.documents set revision=revision+1,changed=now(),
   reset_at=case when action='remove' then revision+1 else reset_at end where id=doc.id;
 return 'true';
end $$;
revoke all on function public.contribution(text,jsonb) from public,anon;
grant execute on function public.contribution(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
