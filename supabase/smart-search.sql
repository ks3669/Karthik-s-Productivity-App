-- Apply in the Supabase SQL Editor before releasing smart search on our own server.
-- Needs schema.sql and vault.sql. Safe to run again. It adds four small tables, functions to
-- use them and one trigger, and changes no existing data. The current app ignores all of it.
begin;
create schema if not exists account_private;
revoke all on schema account_private from public,anon,authenticated;

-- One row for the whole app: the main switch, and how much of the free limits search may use.
create table if not exists account_private.search_rules(
 only_row boolean primary key default true check(only_row),
 open boolean not null default true,
 -- Vercel gives 4 hours in 30 days and pauses the whole app when they run out. Smart search
 -- stops at 3.5 hours and leaves the rest to the app.
 seconds integer not null default 12600 check(seconds between 0 and 14400),
 -- Supabase gives 500 MB. Once the whole database reaches this size, smart search saves nothing
 -- more in it, so that it never takes the room that notes need.
 megabytes integer not null default 400
);
insert into account_private.search_rules default values on conflict do nothing;

-- Whether a person lets our server read their notes for search, and what they used today.
create table if not exists account_private.search_people(
 uid uuid primary key references auth.users(id) on delete cascade,
 allowed boolean not null,
 used_on date not null default '2000-01-01',
 used_ms integer not null default 0
);

-- One row for each note or reminder. The model turns each part of it into a code, a row of
-- numbers that stands for its meaning. The text itself is never stored here.
create table if not exists account_private.search_codes(
 uid uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in('note','reminder')),
 item text not null check(length(item) between 1 and 200),
 -- Codes from two models cannot be compared, so a newer model replaces the row.
 model text not null check(length(model) between 1 and 40),
 -- One fingerprint for each part. It shows when that part has changed.
 prints text[] not null check(cardinality(prints) between 1 and 1000),
 codes bytea not null check(octet_length(codes)>0 and octet_length(codes)%greatest(1,cardinality(prints))=0),
 primary key(uid,kind,item)
);
-- Codes look random, so trying to compress them only costs time.
alter table account_private.search_codes alter column codes set storage external;

-- Processor time used by everyone together on each day (UTC).
create table if not exists account_private.search_days(
 day date primary key,
 ms integer not null default 0
);

alter table account_private.search_rules enable row level security;
alter table account_private.search_people enable row level security;
alter table account_private.search_codes enable row level security;
alter table account_private.search_days enable row level security;
revoke all on all tables in schema account_private from public,anon,authenticated;

-- 'on' and 'off' are the person's own answer, and 'ask' means there is none yet. 'vault' means
-- the notes are encrypted, so our server never reads them. 'closed' is the main switch.
create or replace function account_private.search_state(person uuid)
returns text language sql stable security definer set search_path='' as $$
 select case
  when not exists(select from auth.users where id=person and deleted_at is null
    and (banned_until is null or banned_until<=now())) then 'unavailable'
  when exists(select from public.playground_kv where user_id=person and key='e2ee_keyring_v1') then 'vault'
  when not exists(select from account_private.search_rules where open) then 'closed'
  else coalesce((select case when allowed then 'on' else 'off' end
    from account_private.search_people where uid=person),'ask')
 end
$$;
revoke all on function account_private.search_state(uuid) from public,anon,authenticated;

create or replace function public.smart_search_state()
returns text language sql stable security definer set search_path='' as $$
 select account_private.search_state(auth.uid())
$$;

-- Saves the caller's own answer. Anyone can say no at any time, and that deletes their codes
-- at once. A yes only counts where the app may ask.
create or replace function public.smart_search_choose(allow boolean)
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
begin
 -- Wait for a save of codes that is under way. Vault setup uses the same lock.
 perform pg_advisory_xact_lock(hashtextextended(me::text,38));
 if not allow or account_private.search_state(me) in('ask','on','off') then
   insert into account_private.search_people(uid,allowed) values(me,allow)
     on conflict(uid) do update set allowed=excluded.allowed;
 end if;
 if not allow then delete from account_private.search_codes where uid=me; end if;
 return account_private.search_state(me);
end $$;

-- Our server asks this before it reads anything. It counts the processor time and answers 'on',
-- or says why not. 'resting' means today's share of the free limit is used up.
create or replace function public.smart_search_spend(texts integer, letters integer, woke boolean)
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 state text := account_private.search_state(me);
 today date := (now() at time zone 'utc')::date;
 -- Measured on Vercel in December 2026 and rounded up. Waking up means loading the model.
 cost integer := 15+12*texts+letters/2+case when woke then 2500 else 0 end;
 allowance integer;
 share integer;
 total integer;
 mine integer;
begin
 if state<>'on' then return state; end if;
 if (texts between 0 and 32 and letters between 0 and 32000 and woke is not null) is not true then
   return 'too_much';
 end if;
 -- One at a time, so that requests arriving together cannot pass the limit together.
 perform pg_advisory_xact_lock(hashtextextended('smart_search_spend',0));
 select seconds*1000 into allowance from account_private.search_rules;
 -- Every day gets at least 1/42 of the allowance, which is 300 seconds. What is left over can
 -- be used on any day, for example to read many people's notes for the first time. So today may
 -- use what all 30-day periods from now on can spare, with 300 seconds set aside for each later day.
 select min(allowance-later*(allowance/42)-coalesce((select sum(d.ms) from account_private.search_days d
   where d.day between today-29+later and today-1),0)) into share from generate_series(0,29) later;
 select coalesce((select d.ms from account_private.search_days d where d.day=today),0) into total;
 select case when p.used_on=today then p.used_ms else 0 end into mine
   from account_private.search_people p where p.uid=me;
 -- One person gets at most a fifth of a day.
 if total+cost>share or mine+cost>share/5 then return 'resting'; end if;
 insert into account_private.search_days as d(day,ms) values(today,cost)
   on conflict(day) do update set ms=d.ms+excluded.ms;
 update account_private.search_people p set used_on=today,used_ms=mine+cost where p.uid=me;
 delete from account_private.search_days d where d.day<today-60;
 return 'on';
end $$;

-- The caller's own codes, so that another device does not have to read everything again.
-- wanted names the items, like {"note":["id"],"reminder":["id"]}. Without it, all are returned.
create or replace function public.smart_search_codes(reader text, wanted jsonb default null)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_array(c.kind,c.item,to_jsonb(c.prints),
   translate(encode(c.codes,'base64'),E'\n',''))),'[]')
 from account_private.search_codes c
 where c.uid=(select auth.uid()) and c.model=reader
   and (select account_private.search_state(auth.uid()))='on'
   and (wanted is null or wanted->c.kind ? c.item)
$$;

-- items is a list of [kind, id, fingerprints, codes]. Each one replaces what was saved before.
create or replace function public.smart_search_save(reader text, items jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 state text;
begin
 -- Vault setup takes the same lock, so a save that had to wait for it finds the vault and stops.
 perform pg_advisory_xact_lock(hashtextextended(me::text,38));
 state := account_private.search_state(me);
 if state<>'on' then return state; end if;
 if pg_database_size(current_database())>(select megabytes*1000000::bigint from account_private.search_rules) then
   raise exception 'full';
 end if;
 insert into account_private.search_codes(uid,kind,item,model,prints,codes)
   select me,i->>0,i->>1,reader,array(select jsonb_array_elements_text(i->2)),decode(i->>3,'base64')
   from jsonb_array_elements(items) i order by i->>0,i->>1
   on conflict(uid,kind,item) do update
     set model=excluded.model,prints=excluded.prints,codes=excluded.codes;
 -- About 5,000 parts for each person.
 if (select sum(octet_length(codes)) from account_private.search_codes where uid=me)>4000000 then
   raise exception 'full';
 end if;
 return state;
end $$;

-- Deletes codes together with the note or reminder they came from, and all of a person's
-- codes when they turn on the vault.
create or replace function account_private.forget_search_codes()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.key='e2ee_keyring_v1' then
   delete from account_private.search_codes where uid=new.user_id;
   return null;
 end if;
 begin
   if jsonb_typeof(new.value)='array' then
     delete from account_private.search_codes c where c.uid=new.user_id
       and c.kind=case new.key when 'karthik_playground_notes_v1' then 'note' else 'reminder' end
       and not exists(select from jsonb_array_elements(new.value) i where i->>'id'=c.item);
   end if;
 exception when others then
   null; -- Saving someone's notes matters more. The next save tries again.
 end;
 return null;
end $$;
create or replace trigger forget_search_codes after insert or update on public.playground_kv
 for each row when (new.key in('karthik_playground_notes_v1','karthik_playground_reminders_v1','e2ee_keyring_v1'))
 execute function account_private.forget_search_codes();

revoke all on function account_private.forget_search_codes(),public.smart_search_state(),
 public.smart_search_choose(boolean),public.smart_search_spend(integer,integer,boolean),
 public.smart_search_codes(text,jsonb),public.smart_search_save(text,jsonb) from public,anon,authenticated;
grant execute on function public.smart_search_state(),public.smart_search_choose(boolean),
 public.smart_search_spend(integer,integer,boolean),public.smart_search_codes(text,jsonb),
 public.smart_search_save(text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
