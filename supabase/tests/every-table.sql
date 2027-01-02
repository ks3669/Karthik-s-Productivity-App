-- Called by run-every-table.sh. Disposable local database only.
-- Looks at every table and function that the app's SQL makes, also at those that somebody adds later.
-- As in a new Supabase project, whatever is made in "public" is open to everybody until it is closed.
create role table_owner nosuperuser bypassrls;
grant create on database every_table to table_owner;
grant all on schema public to table_owner;
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,raw_user_meta_data jsonb,email text,
 deleted_at timestamptz,banned_until timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users on delete cascade,created_at timestamptz default now(),refreshed_at timestamp);
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
grant usage on schema auth to table_owner,anon,authenticated;
grant all on all tables in schema auth to table_owner;
\ir realtime.sql
grant usage on schema realtime to table_owner;
alter table realtime.messages owner to table_owner;
alter default privileges for role table_owner in schema public grant all on tables to anon,authenticated;
alter default privileges for role table_owner in schema public grant all on functions to anon,authenticated;
alter default privileges for role table_owner in schema public grant all on sequences to anon,authenticated;
set role table_owner;
\ir ../schema.sql
\ir ../vault.sql
\ir ../contributions.sql
\ir ../account-storage.sql
\ir ../delete-account.sql
\ir ../smart-search.sql
\ir ../price-check.sql
\ir ../instant-devices.sql
reset role;

-- What signed-in people may use. Something new belongs here only together with a test that somebody else's
-- account is refused. Everything that is not named here must be closed.
create schema looking;
create table looking.open_to_people(what text primary key);
insert into looking.open_to_people values
 ('table playground_kv: DELETE'),('table playground_kv: INSERT'),('table playground_kv: SELECT'),('table playground_kv: UPDATE'),
 ('function account_device_key()'),('function contribution(text,jsonb)'),('function delete_my_account()'),
 ('function enable_workspace_vault(uuid,jsonb,jsonb,jsonb)'),('function vault_private_keys()'),
 ('function smart_search_choose(boolean)'),('function smart_search_codes(text,jsonb)'),('function smart_search_save(text,jsonb)'),
 ('function smart_search_spend(integer,integer,boolean)'),('function smart_search_state()');
-- What everybody may use, also without an account. It must take nothing and give nothing about anybody.
create table looking.open_to_everybody(what text primary key);
insert into looking.open_to_everybody values('function price_check_take()');

create function looking.problems() returns setof text language sql set search_path=public,pg_catalog as $$
 with places as (select oid,nspname from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema','auth','realtime','looking')),
 tables as (select c.oid,c.relrowsecurity,c.relkind,c.reloptions from pg_class c join places on places.oid=c.relnamespace where c.relkind in ('r','p','v','m','f')),
 functions as (select p.oid,p.prosecdef,p.proconfig,p.pronamespace from pg_proc p join places on places.oid=p.pronamespace
   where p.prorettype<>'trigger'::regtype),
 rights(who,what) as (
  select who,'table '||tables.oid::regclass||': '||p from tables,unnest(array['anon','authenticated']) who,
   unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p where has_table_privilege(who,tables.oid,p)
  union all select who,'column of '||tables.oid::regclass||': '||p from tables,unnest(array['anon','authenticated']) who,
   unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p where has_any_column_privilege(who,tables.oid,p) and not has_table_privilege(who,tables.oid,p)
  union all select who,'function '||functions.oid::regprocedure from functions,unnest(array['anon','authenticated']) who
   where has_function_privilege(who,functions.oid,'EXECUTE') and has_schema_privilege(who,functions.pronamespace,'USAGE'))
 select 'No row security on '||oid::regclass from tables where relkind in ('r','p') and not relrowsecurity
 union all select 'A view shows rows with the rights of its owner: '||oid::regclass from tables
  where relkind='v' and not coalesce('security_invoker=true'=any(reloptions),false) and has_table_privilege('authenticated',oid,'SELECT')
 union all select 'Open without an account: '||what from rights where who='anon' and what not in (select what from looking.open_to_everybody)
 union all select 'Open to signed-in people: '||what from rights where who='authenticated' and what not in (select what from looking.open_to_people)
 union all select 'Not there any more: '||what from looking.open_to_people where what not in (select what from rights where who='authenticated')
 union all select 'Not open to everybody any more: '||what from looking.open_to_everybody where what not in (select what from rights where who='anon')
 union all select 'Runs with the rights of its owner and an open search path: '||oid::regprocedure from functions
  where prosecdef and not exists(select from unnest(coalesce(proconfig,'{}')) c where c like 'search_path=%')
 union all select 'A rule that does not ask whose row it is: '||policyname||' on '||schemaname||'.'||tablename from pg_policies
  where schemaname not in ('auth','realtime','looking') and (
   (cmd<>'INSERT' and regexp_replace(coalesce(qual,''),'[() ]|SELECT|ASuid','','g')<>'auth.uid=user_id')
   or (cmd<>'SELECT' and cmd<>'DELETE' and regexp_replace(coalesce(with_check,qual,''),'[() ]|SELECT|ASuid','','g')<>'auth.uid=user_id'))
 -- Supabase's own place for signals between devices. Only listening, and only to the channel of one's own account.
 union all select 'A rule that opens a channel to others: '||policyname from pg_policies where schemaname='realtime' and (cmd<>'SELECT'
  or roles<>'{authenticated}' or qual<>'((extension = ''broadcast''::text) AND (( SELECT realtime.topic() AS topic) = (''account:''::text || (( SELECT auth.uid() AS uid))::text)))')
$$;

do $$ declare found text;
begin
 select string_agg(p,E'\n') into found from looking.problems() p;
 if found is not null then raise exception E'\n%',found; end if;
end $$;

-- The test has to notice each of these mistakes. Every one of them is undone at once.
create function looking.notices(mistake text,expected text) returns void language plpgsql as $$
declare found text;
begin
 begin
  set local role table_owner;
  execute mistake;
  reset role;
  select string_agg(p,E'\n') into found from looking.problems() p;
  raise exception using errcode='UNDO1';
 exception when sqlstate 'UNDO1' then null;
 end;
 if found is null or found not like '%'||expected||'%' then
  raise exception 'Not noticed: % (found: %)',mistake,coalesce(found,'nothing');
 end if;
end $$;
select looking.notices('create table public.diary(user_id uuid,words text)','No row security on diary');
select looking.notices('create table public.diary(user_id uuid,words text)','Open without an account: table diary: SELECT');
select looking.notices('create table contributions.diary(user_id uuid,words text)','No row security on contributions.diary');
select looking.notices('create function public.peek() returns text language sql as ''select 1::text''','Open to signed-in people: function peek()');
select looking.notices('create function contributions.peek() returns text language sql security definer as ''select 1::text''','open search path: contributions.peek()');
select looking.notices('create view public.everything as select * from public.playground_kv','A view shows rows with the rights of its owner: everything');
select looking.notices('alter table public.playground_kv disable row level security','No row security on playground_kv');
select looking.notices('create policy open_door on public.playground_kv for select using (true)','A rule that does not ask whose row it is: open_door');
select looking.notices('create policy half on public.playground_kv for update using (auth.uid()=user_id) with check (true)','whose row it is: half');
select looking.notices('create policy all_ears on realtime.messages for select to authenticated using (true)','opens a channel to others: all_ears');
select looking.notices('create policy loud on realtime.messages for insert to authenticated with check (true)','opens a channel to others: loud');
select looking.notices('grant select(value) on public.playground_kv to anon','Open without an account: column of playground_kv: SELECT');
select looking.notices('revoke select on public.playground_kv from authenticated','Not there any more: table playground_kv: SELECT');
select looking.notices('grant execute on function public.price_check_take() to authenticated','Open to signed-in people: function price_check_take()');
select looking.notices('revoke execute on function public.price_check_take() from anon','Not open to everybody any more: function price_check_take()');
select looking.notices('create function public.price_check_take(site text) returns text language sql as ''select site''','Open without an account: function price_check_take(text)');
select looking.notices('grant select on account_private.price_check_days to anon','Open without an account: table account_private.price_check_days: SELECT');

-- And in real life: Ben tries everything with Ann's row, and somebody without an account tries both.
insert into auth.users(id,email_confirmed_at,raw_user_meta_data,email) values
 ('00000000-0000-4000-8000-00000000000a',now(),'{"username":"ann"}','ann@example.invalid'),
 ('00000000-0000-4000-8000-00000000000b',now(),'{"username":"ben"}','ben@example.invalid');
insert into public.playground_kv select id,'karthik_playground_notes_v1','"private words"' from auth.users;
begin;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-00000000000b"}',true) \g /dev/null
do $$ declare ann constant uuid:='00000000-0000-4000-8000-00000000000a'; n int;
begin
 if (select count(*) from public.playground_kv)<>1 or exists(select from public.playground_kv where user_id=ann) then raise exception 'Ben sees other rows'; end if;
 update public.playground_kv set value='"changed"' where user_id=ann; get diagnostics n=row_count;
 if n>0 then raise exception 'Ben changed Ann''s row'; end if;
 delete from public.playground_kv where user_id=ann; get diagnostics n=row_count;
 if n>0 then raise exception 'Ben deleted Ann''s row'; end if;
 begin
  insert into public.playground_kv values(ann,'karthik_playground_reminders_v1','[]');
  raise exception 'Ben wrote a new row for Ann';
 exception when insufficient_privilege then null; end;
 begin
  update public.playground_kv set user_id=ann,key='karthik_playground_reminders_v1' where user_id<>ann;
  raise exception using errcode='GIVEN',message='Ben gave his row to Ann';
 exception when insufficient_privilege or raise_exception then null; end;
end $$;
commit;
begin;
set local role anon;
do $$ begin
 perform count(*) from public.playground_kv;
 raise exception 'Without an account somebody may read';
exception when insufficient_privilege then null; end $$;
commit;
do $$ begin
 if (select count(*) from public.playground_kv where value='"private words"')<>2 then raise exception 'A row has changed'; end if;
end $$;
