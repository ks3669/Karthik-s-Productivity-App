-- The version in use before one shared copy per note. Used by the undo steps and migration tests.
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
create table if not exists contributions.shares(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users on delete cascade,
 guest_id uuid not null references auth.users on delete cascade,
 title text not null check(length(title) between 1 and 160),
 mode text not null check(mode in ('read','write')),
 state text not null default 'pending' check(state in ('pending','accepted','declined','revoked','left')),
 attention uuid, reset_at bigint not null default 1, revision bigint not null default 1, changed timestamptz not null default now(),
 check(owner_id<>guest_id)
);
create index if not exists shares_owner on contributions.shares(owner_id,changed desc);
create index if not exists shares_guest on contributions.shares(guest_id,changed desc);
create table if not exists contributions.lines(
 share_id uuid references contributions.shares on delete cascade,
 ordinal bigint generated always as identity,
 body text not null check(octet_length(body)<=8192 and body !~ E'[\r\n]'),
 author uuid not null, modified bigint not null default 1, version bigint not null default 1,
 primary key(share_id,ordinal)
);
alter table contributions.members enable row level security;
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
     select s.id,s.title,s.mode,s.changed,s.owner_id=me as owner,
       case when s.owner_id=me then s.guest_id else s.owner_id end peer
     from contributions.shares s where s.state='accepted' and (s.owner_id=me or s.guest_id=me)
   )
   select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
     'id',a.id,'title',a.title,'access',a.mode,'owner',a.owner,'state','accepted',
     'peer',a.peer,'name',left(coalesce(u.raw_user_meta_data->>'username','Member'),40))
     order by a.changed desc) from accepted a join auth.users u on u.id=a.peer),'[]'),
     'avatars',coalesce((select jsonb_object_agg(k.user_id,k.value) from public.playground_kv k
       where k.key='karthik_playground_avatar_v1' and not (coalesce(args->'known','[]'::jsonb) ? k.user_id::text)
         and k.user_id in (select a.peer from accepted a)
         and octet_length(k.value::text)<128000),'{}')) into result;
   return result;
 elsif action='count' then
   return (select to_jsonb(count(*)) from contributions.shares where (owner_id=me or guest_id=me) and attention=me);
 elsif action='inbox' then
   insert into contributions.members(uid) values(me) on conflict do nothing;
   select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'owner',s.owner_id=me,
     'state',s.state,'access',s.mode,'unread',s.attention is not distinct from me,
     'name',left(coalesce(u.raw_user_meta_data->>'username','Member'),40)) order by s.changed desc)
     into result from contributions.shares s join auth.users u
       on u.id=case when s.owner_id=me then s.guest_id else s.owner_id end
     where s.owner_id=me or (s.guest_id=me and (s.state in ('pending','accepted') or s.attention=me));
   return jsonb_build_object('items',coalesce(result,'[]'::jsonb));
 elsif action='invite' then
   -- A fuzzy result supplies the selected handle instead of a private email.
   select id into peer from auth.users where id=(args->>'recipient')::uuid
     and (email=args->>'email' or (args->>'email' is null and raw_user_meta_data->>'username'=args->>'handle'))
     and email_confirmed_at is not null and deleted_at is null
     and (banned_until is null or banned_until<=now());
   if peer is null or peer=me then raise exception 'invalid_invite'; end if;
   insert into contributions.members(uid) select unnest(array[me,peer]) order by 1 on conflict do nothing;
   perform 1 from contributions.members where uid in (me,peer) order by uid for update;
   if jsonb_typeof(args->'lines') is distinct from 'array' or jsonb_array_length(args->'lines') not between 1 and 400
     or exists(select from jsonb_array_elements(args->'lines') e where jsonb_typeof(e)<>'string')
     or (select sum(octet_length(v)) from jsonb_array_elements_text(args->'lines') e(v))>98304
     then raise exception 'too_large'; end if;
   insert into contributions.members as m(uid,sent) values(me,1)
     on conflict(uid) do update set sent=case when m.sent_on=current_date then m.sent+1 else 1 end,
     sent_on=current_date returning sent into n;
   if n>10 then raise exception 'invite_limit'; end if;
   if (select count(*) from contributions.shares where owner_id=me)>=50 then raise exception 'share_limit'; end if;
   if (select count(*) from contributions.shares where guest_id=peer and state='pending')>=30
     then raise exception 'inbox_full'; end if;
   insert into contributions.shares(owner_id,guest_id,title,mode,attention)
     values(me,peer,btrim(args->>'title'),args->>'access',peer) returning id into item.id;
   insert into contributions.lines(share_id,body,author)
     select item.id,e.val,me from jsonb_array_elements_text(args->'lines') with ordinality e(val,pos) order by e.pos;
   return to_jsonb(item.id);
 end if;

 -- Serialize permission changes with edits. Readers can share a lock.
 if action='open' then
   select * into item from contributions.shares where id=(args->>'id')::uuid
     and (owner_id=me or guest_id=me) for share;
 else
   select * into item from contributions.shares where id=(args->>'id')::uuid
     and (owner_id=me or guest_id=me) for update;
 end if;
 if item.id is null then raise exception 'unavailable'; end if;
 mine := item.owner_id=me;
 peer := case when mine then item.guest_id else item.owner_id end;
 if action='seen' then
   update contributions.shares set attention=null where id=item.id and attention=me and state<>'pending';
   return 'true';
 elsif action='delete' and mine then
   delete from contributions.shares where id=item.id;
   return 'true';
 elsif action in ('accept','decline') and not mine and item.state='pending' then
   next_state := case when action='accept' then 'accepted' else 'declined' end;
 elsif action='revoke' and mine and item.state in ('pending','accepted') then
   next_state := 'revoked';
 elsif action='leave' and not mine and item.state='accepted' then
   next_state := 'left';
 elsif action='permission' and mine and item.state='accepted' then
   update contributions.shares set mode=args->>'access',revision=revision+1,
     attention=peer,changed=now() where id=item.id;
   return 'true';
 end if;
 if next_state is not null then
   update contributions.shares set state=next_state,reset_at=revision+1,attention=peer,revision=revision+1,changed=now() where id=item.id;
   return 'true';
 end if;
 if not mine and item.state<>'accepted' then raise exception 'unavailable'; end if;
 if action='open' then
   if item.revision=since then return '{"unchanged":true}'; end if;
   -- A delete or membership change invalidates incremental snapshots.
   if since<item.reset_at or since>item.revision then since:=0; end if;
   select jsonb_agg(jsonb_build_object('id',ordinal,'body',body,'mine',author=me,'version',version)
     order by ordinal) into result from contributions.lines where share_id=item.id and modified>since;
   return jsonb_build_object('partial',since>0,'revision',item.revision,'state',item.state,'access',item.mode,
     'lines',coalesce(result,'[]'::jsonb),'peer',peer,
     'avatar',case when item.state='accepted' and since=0 then
       (select value from public.playground_kv where user_id=peer and key='karthik_playground_avatar_v1'
        and octet_length(value::text)<128000) end);
 end if;
 if not mine and item.mode<>'write' then raise exception 'read_only'; end if;
 -- A document save replaces one poll. Each number references an unchanged
 -- 1-based line in this revision. Strings are new text authored by the caller.
 if action='document' then
   if since is distinct from item.revision then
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
       into ids,bodies,authors from contributions.lines where share_id=item.id;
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
         insert into contributions.lines(share_id,body,author,modified)
           values(item.id,content,writer,item.revision+1);
       elsif bodies[pos]<>content or authors[pos]<>writer then
         update contributions.lines set body=content,author=writer,
           modified=item.revision+1,version=version+1
           where share_id=item.id and ordinal=ids[pos];
       end if;
     end loop;
     if pos<cardinality(ids) then
       delete from contributions.lines where share_id=item.id and ordinal>ids[pos];
     end if;
     update contributions.shares set revision=revision+1,changed=now(),
       reset_at=case when pos<cardinality(ids) then revision+1 else reset_at end where id=item.id;
     return public.contribution('open',args) || '{"saved":true}'::jsonb;
   end;
 end if;
 if action='append' then
   if (select count(*) from contributions.lines where share_id=item.id)>=400 then raise exception 'too_large'; end if;
   insert into contributions.lines(share_id,body,author,modified) values(item.id,args->>'body',me,item.revision+1);
 elsif action in ('edit','remove') then
   n := (args->>'line')::bigint;
   if action='edit' then
     update contributions.lines set body=args->>'body',author=me,modified=item.revision+1,version=version+1
       where share_id=item.id and ordinal=n and version=(args->>'version')::bigint;
   else
     delete from contributions.lines where share_id=item.id and ordinal=n and version=(args->>'version')::bigint;
   end if;
   if not found then raise exception 'stale_line'; end if;
 else
   raise exception 'unavailable';
 end if;
 if (select sum(octet_length(body)) from contributions.lines where share_id=item.id)>98304
   then raise exception 'too_large'; end if;
 update contributions.shares set revision=revision+1,changed=now(),
   reset_at=case when action='remove' then revision+1 else reset_at end where id=item.id;
 return 'true';
end $$;
revoke all on function public.contribution(text,jsonb) from public,anon;
grant execute on function public.contribution(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
