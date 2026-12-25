-- Apply in the Supabase SQL Editor before releasing the action diary.
-- Needs schema.sql and vault.sql. Safe to run again. It adds three small tables and functions to use
-- them, and changes no existing data. The current app ignores all of it.
begin;
create schema if not exists account_private;
revoke all on schema account_private from public,anon,authenticated;

-- One row for the whole app: the main switch, and how much room the diary may take.
create table if not exists account_private.diary_rules(
 only_row boolean primary key default true check(only_row),
 open boolean not null default true,
 -- Supabase gives 500 MB for everything. The diary stops when it takes this much itself, or when the
 -- whole database is this big, so that it never takes the room that notes need.
 diary_megabytes integer not null default 200,
 database_megabytes integer not null default 450,
 person_megabytes integer not null default 10
);
insert into account_private.diary_rules default values on conflict do nothing;

-- A person's own choice. Without a row the diary is on.
create table if not exists account_private.diary_people(
 uid uuid primary key references auth.users(id) on delete cascade,
 allowed boolean not null default true,
 -- When they last deleted their diary. Older lines that a device still had are refused.
 forgotten_at timestamptz not null default '-infinity'
);

-- Many lines of the diary in one row, packed by the app (src/core/diary/pack.ts). A pack holds what
-- was done and when, never words from a note, a task or a search.
create table if not exists account_private.diary_packs(
 uid uuid not null references auth.users(id) on delete cascade,
 visit uuid not null,
 part integer not null check(part between 0 and 100000),
 first_at timestamptz not null,
 last_at timestamptz not null,
 events integer not null check(events between 1 and 100000),
 -- True when the person has a vault. Only their own devices can open it then.
 sealed boolean not null,
 body bytea not null check(octet_length(body) between 1 and 2000000),
 primary key(uid,visit,part)
);
-- Packed already, so trying to compress it again only costs time.
alter table account_private.diary_packs alter column body set storage external;

alter table account_private.diary_rules enable row level security;
alter table account_private.diary_people enable row level security;
alter table account_private.diary_packs enable row level security;
revoke all on account_private.diary_rules,account_private.diary_people,account_private.diary_packs
 from public,anon,authenticated;

-- 'on' and 'off' are the person's own choice. 'closed' is the main switch. 'full': no room is left.
create or replace function account_private.diary_state(person uuid)
returns text language sql stable security definer set search_path='' as $$
 select case
  when not exists(select from auth.users where id=person and deleted_at is null
    and (banned_until is null or banned_until<=now())) then 'none'
  when not r.open then 'closed'
  when exists(select from account_private.diary_people where uid=person and not allowed) then 'off'
  when pg_total_relation_size('account_private.diary_packs')>r.diary_megabytes*1000000::bigint
    or pg_database_size(current_database())>r.database_megabytes*1000000::bigint
    or coalesce((select sum(octet_length(body)) from account_private.diary_packs where uid=person),0)
      >r.person_megabytes*1000000::bigint then 'full'
  else 'on'
 end from account_private.diary_rules r
$$;
revoke all on function account_private.diary_state(uuid) from public,anon,authenticated;

-- The right time comes with it, because the clock of a device can be wrong.
create or replace function public.action_diary_state()
returns jsonb language sql volatile security definer set search_path='' as $$
 select jsonb_build_object('state',account_private.diary_state(auth.uid()),
   'now',floor(extract(epoch from clock_timestamp())*1000))
$$;

create or replace function public.action_diary_choose(allow boolean)
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
begin
 if account_private.diary_state(me)<>'none' then
   insert into account_private.diary_people(uid,allowed) values(me,allow)
     on conflict(uid) do update set allowed=excluded.allowed;
 end if;
 return account_private.diary_state(me);
end $$;

-- packs is a list of [visit, part, first, last, lines, sealed, body]. A part that is still being
-- written comes again with more lines, and the fullest one is kept.
create or replace function public.action_diary_save(packs jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 state text;
 forgotten timestamptz;
begin
 -- Vault setup and deleting the diary take the same lock, so a save cannot slip in behind them.
 perform pg_advisory_xact_lock(hashtextextended(me::text,38));
 state := account_private.diary_state(me);
 if state<>'on' then return state; end if;
 if jsonb_array_length(packs)>50 then raise exception 'too_much'; end if;
 if exists(select from public.playground_kv where user_id=me and key='e2ee_keyring_v1')
   and exists(select from jsonb_array_elements(packs) p where not (p->>5)::boolean) then
   raise exception 'vault';
 end if;
 select forgotten_at into forgotten from account_private.diary_people where uid=me;
 insert into account_private.diary_packs as d(uid,visit,part,first_at,last_at,events,sealed,body)
   select me,(p->>0)::uuid,(p->>1)::int,to_timestamp((p->>2)::numeric/1000),to_timestamp((p->>3)::numeric/1000),
     (p->>4)::int,(p->>5)::boolean,decode(p->>6,'base64')
   from jsonb_array_elements(packs) p
   where forgotten is null or to_timestamp((p->>2)::numeric/1000)>=forgotten
   order by p->>0,(p->>1)::int
   on conflict(uid,visit,part) do update set first_at=excluded.first_at,last_at=excluded.last_at,
     events=excluded.events,sealed=excluded.sealed,body=excluded.body
   where excluded.events>d.events or (excluded.events=d.events and excluded.sealed and not d.sealed);
 if exists(select from jsonb_array_elements(packs) p where to_timestamp((p->>2)::numeric/1000)<forgotten) then
   return 'forgotten';
 end if;
 return state;
end $$;

-- What there is, without the packs themselves. Someone who turned the diary off can still read it.
create or replace function public.action_diary_list()
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_array(visit,part,floor(extract(epoch from first_at)*1000),
   floor(extract(epoch from last_at)*1000),events,sealed) order by first_at,visit,part),'[]')
 from account_private.diary_packs where uid=(select auth.uid())
$$;

-- wanted is a list of [visit, part].
create or replace function public.action_diary_read(wanted jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_array(d.visit,d.part,floor(extract(epoch from d.first_at)*1000),
   floor(extract(epoch from d.last_at)*1000),d.events,d.sealed,translate(encode(d.body,'base64'),E'\n',''))
   order by d.first_at,d.visit,d.part),'[]')
 from jsonb_array_elements(wanted) w
 join account_private.diary_packs d on d.uid=(select auth.uid())
   and d.visit=(w->>0)::uuid and d.part=(w->>1)::int
$$;

-- Swaps small packs for one that holds the same lines, or changes nothing. A line that was in two
-- packs is in the new one once, so it can hold fewer lines than all of them, but never fewer than one.
create or replace function public.action_diary_tidy(old jsonb,joined jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 found_packs integer;
 most integer;
 total bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended(me::text,38));
 select count(*),max(d.events),sum(d.events) into found_packs,most,total
   from account_private.diary_packs d where d.uid=me
     and (d.visit,d.part) in (select (o->>0)::uuid,(o->>1)::int from jsonb_array_elements(old) o);
 if found_packs=0 or found_packs<>jsonb_array_length(old)
   or ((joined->>4)::int between most and total) is not true
   or (not (joined->>5)::boolean and exists(select from public.playground_kv
     where user_id=me and key='e2ee_keyring_v1')) then
   return 'changed';
 end if;
 delete from account_private.diary_packs d using jsonb_array_elements(old) o
   where d.uid=me and d.visit=(o->>0)::uuid and d.part=(o->>1)::int;
 insert into account_private.diary_packs(uid,visit,part,first_at,last_at,events,sealed,body)
   values(me,(joined->>0)::uuid,(joined->>1)::int,to_timestamp((joined->>2)::numeric/1000),
     to_timestamp((joined->>3)::numeric/1000),(joined->>4)::int,(joined->>5)::boolean,decode(joined->>6,'base64'));
 return 'done';
end $$;

-- Deletes the caller's whole diary. It works whether the diary is on or off.
create or replace function public.action_diary_forget()
returns void language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
begin
 perform pg_advisory_xact_lock(hashtextextended(me::text,38));
 delete from account_private.diary_packs where uid=me;
 insert into account_private.diary_people(uid,forgotten_at) select me,clock_timestamp()
   where account_private.diary_state(me)<>'none'
   on conflict(uid) do update set forgotten_at=excluded.forgotten_at;
end $$;

revoke all on function public.action_diary_state(),public.action_diary_choose(boolean),
 public.action_diary_save(jsonb),public.action_diary_list(),public.action_diary_read(jsonb),
 public.action_diary_tidy(jsonb,jsonb),public.action_diary_forget() from public,anon,authenticated;
grant execute on function public.action_diary_state(),public.action_diary_choose(boolean),
 public.action_diary_save(jsonb),public.action_diary_list(),public.action_diary_read(jsonb),
 public.action_diary_tidy(jsonb,jsonb),public.action_diary_forget() to authenticated;
notify pgrst, 'reload schema';
commit;
