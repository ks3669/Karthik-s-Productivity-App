-- Called by run-delete-account.sh. Disposable local database only.
-- Unlike the other tests, the app's SQL runs here as a role with the rights that the
-- Supabase SQL Editor has, not as a superuser. The auth tables belong to someone else.
create role app_owner nosuperuser bypassrls;
grant create on database delete_account to app_owner;
grant all on schema public to app_owner;
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,raw_user_meta_data jsonb,email text,
 deleted_at timestamptz,banned_until timestamptz);
create table auth.sessions(id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users on delete cascade,created_at timestamptz default now(),refreshed_at timestamp);
alter table auth.users enable row level security;
alter table auth.sessions enable row level security;
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
grant usage on schema auth to app_owner,authenticated;
grant all on all tables in schema auth to app_owner;
set role app_owner;
\ir ../schema.sql
\ir ../vault.sql
\ir ../contributions.sql
\ir ../account-storage.sql
-- First without the backup tables, which may already have been dropped.
\ir ../delete-account.sql
\ir ../delete-account.sql
\ir ../smart-search.sql
\ir ../smart-search.sql
reset role;

create function person(n text) returns uuid language sql as $$ select id from auth.users where raw_user_meta_data->>'username'=n $$;
create function add_people(variadic names text[]) returns void language sql as $$
 insert into auth.users select gen_random_uuid(),now(),jsonb_build_object('username',n),n||'@example.com' from unnest(names) n;
 insert into auth.sessions(user_id) select person(n) from unnest(names) n;
 insert into public.playground_kv select person(n),k,'"private words"' from unnest(names) n,
   unnest(array['karthik_playground_notes_v1','karthik_playground_avatar_v1']) k $$;
-- Signs in as someone with one of their sessions, or with any other session.
create function sign_in(n text,session uuid default null) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_build_object('sub',person(n),'session_id',
   coalesce(session,(select id from auth.sessions where user_id=person(n) order by created_at desc limit 1)))::text,false) $$;
create function act(n text,a text,b jsonb default '{}') returns jsonb language plpgsql as $$
begin perform sign_in(n); return public.contribution(a,b); end $$;
create function invite(n text,guest text,title text,lines jsonb,extra jsonb default '{}') returns uuid language plpgsql as $$
declare share uuid;
begin
 share:=(act(n,'invite',jsonb_build_object('recipient',person(guest),'email',guest||'@example.com','title',title,
   'lines',lines,'access','write')||extra)#>>'{}')::uuid;
 perform act(guest,'accept',jsonb_build_object('id',share));
 return share;
end $$;
create function doc_at(share uuid) returns uuid language sql as $$ select document_id from contributions.shares where id=share $$;
create function save(n text,share uuid,lines jsonb) returns void language sql as $$
 select act(n,'document',jsonb_build_object('id',share,'lines',lines,
   'revision',(select revision from contributions.documents where id=doc_at(share)))) $$;
create function text_of(doc uuid) returns text language sql as $$
 select string_agg(body,'|' order by ordinal) from contributions.lines where document_id=doc $$;
-- The outcome of asking for deletion, as the role the website uses.
create function try_delete() returns text language plpgsql as $$
declare result text;
begin
 begin
   set local role authenticated;
   result:=public.delete_my_account()::text;
 exception when others then result:=sqlerrm; end;
 reset role;
 return result;
end $$;
-- Every table and column in the database that still holds an id.
create function traces(id uuid) returns text[] language plpgsql as $$
declare t record; hit boolean; found_in text[] := '{}';
begin
 for t in select c.oid::regclass name from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where c.relkind='r' and n.nspname in ('auth','public','contributions','account_private') loop
   execute format('select exists(select from %s x where x::text like $1)',t.name) into hit using '%'||id||'%';
   if hit then found_in:=found_in||t.name::text; end if;
 end loop;
 return found_in;
end $$;

do $$ begin
 assert not has_function_privilege('anon','public.delete_my_account()','execute');
 assert has_function_privilege('authenticated','public.delete_my_account()','execute');
 assert not has_function_privilege('authenticated','contributions.forget_person()','execute');
 assert not has_function_privilege('authenticated','contributions.forget_backups(uuid)','execute');
 assert not has_function_privilege('anon','contributions.forget_backups(uuid)','execute');
 assert (select count(*)=1 from pg_proc where proname='delete_my_account' and pronargs=0),'it must not accept an id';
 assert (select proowner='app_owner'::regrole and prosecdef and 'search_path=""'=any(proconfig)
   from pg_proc where proname='delete_my_account');
 assert not has_table_privilege('authenticated','auth.users','delete');
end $$;

-- Who may delete what, and when.
select add_people('ann','ben');
do $$
declare ann uuid := person('ann'); fresh uuid; old uuid;
begin
 perform set_config('request.jwt.claims','',false);
 assert try_delete()='account_unavailable','a stranger';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ann)::text,false);
 assert try_delete()='fresh_sign_in_required','no session';
 perform sign_in('ann',gen_random_uuid());
 assert try_delete()='fresh_sign_in_required','a session that ended';
 perform sign_in('ann',(select id from auth.sessions where user_id=person('ben')));
 assert try_delete()='fresh_sign_in_required','a session of someone else';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ann,'session_id','x')::text,false);
 assert try_delete() like 'invalid input syntax%','a damaged session id';
 -- A fresh sign-in on one device does not make an older one on another device fresh.
 select id into old from auth.sessions where user_id=ann;
 update auth.sessions set created_at=now()-interval '10 minutes 1 second',refreshed_at=now() where id=old;
 insert into auth.sessions(user_id) values(ann) returning id into fresh;
 perform sign_in('ann',old);
 assert try_delete()='fresh_sign_in_required','an old sign-in, refreshed just now';
 perform sign_in('ann',fresh);
 update auth.users set banned_until='infinity' where id=ann;
 assert try_delete()='account_unavailable','a blocked account';
 update auth.users set banned_until=null,deleted_at=now() where id=ann;
 assert try_delete()='account_unavailable','an account hidden by an administrator';
 update auth.users set deleted_at=null where id=ann;
 assert (select count(*)=4 from public.playground_kv),'a refusal deleted something';
 update auth.sessions set created_at=now()-interval '9 minutes 50 seconds' where id=fresh;
 assert try_delete()='true';
 assert traces(ann)='{}',traces(ann)::text;
 assert exists(select from auth.users where id=person('ben')) and (select count(*)=2 from public.playground_kv);
 -- The reply was lost, so the app asks again with the same token.
 assert try_delete()='true','asking twice failed';
 assert exists(select from auth.users where id=person('ben'));
end $$;

-- An account with a vault and a device key.
select add_people('vic');
do $$
declare vic uuid := person('vic'); notes text := 'karthik_playground_notes_v1';
begin
 perform sign_in('vic');
 perform public.account_device_key();
 perform public.enable_workspace_vault(vic,'{"__e2ee_keyring":1,"kid":"demo","passphrase":{},"recovery":{}}',
   (select jsonb_object_agg(key,updated_at) from public.playground_kv where user_id=vic and key=notes),
   jsonb_build_object(notes,'{"__e2ee":1,"kid":"demo","alg":"AES-GCM-256","comp":"none","iv":"demo","ct":"example"}'::jsonb));
 assert (select count(*)=3 from public.playground_kv where user_id=vic);
 assert exists(select from account_private.device_keys where uid=vic);
 assert try_delete()='true';
 assert traces(vic)='{}',traces(vic)::text;
end $$;

-- An account that uses smart search on our server.
select add_people('sam');
do $$
declare sam uuid := person('sam'); r text;
begin
 perform sign_in('sam');
 set local role authenticated;
 r:=public.smart_search_choose(true)||public.smart_search_spend(1,20,true)
   ||public.smart_search_save('model-1','[["note","n1",["a"],"AQID"]]');
 reset role;
 assert r='ononon',r;
 assert traces(sam) @> '{account_private.search_people,account_private.search_codes}',traces(sam)::text;
 assert try_delete()='true';
 assert traces(sam)='{}',traces(sam)::text;
end $$;

-- Owner and guest of shared notes, places that ended, and earlier copies.
select add_people('own','gus','kim');
do $$
declare
 own uuid := person('own'); gus uuid := person('gus'); nobody uuid := '00000000-0000-0000-0000-000000000000';
 mine uuid; theirs uuid; kims uuid; left_one uuid; copy uuid; d uuid; copy_doc uuid; gus_doc uuid; left_doc uuid; r jsonb;
begin
 theirs:=invite('own','gus','Plan','["One","Two"]'); d:=doc_at(theirs);
 kims:=invite('own','kim','x','["x"]',jsonb_build_object('document',d));
 perform save('gus',theirs,'[1,2,"Gus wrote this"]');
 perform save('kim',kims,'[1,2,3,"Kim too"]');
 -- He left this one earlier. Kim is still on it.
 left_one:=invite('own','gus','Left','["L"]'); left_doc:=doc_at(left_one);
 perform invite('own','kim','x','["x"]',jsonb_build_object('document',left_doc));
 perform save('gus',left_one,'[1,"Before leaving"]');
 perform act('gus','leave',jsonb_build_object('id',left_one));
 copy:=invite('own','gus','Plan','["Older"]'); copy_doc:=doc_at(copy);
 perform save('gus',copy,'[1,"In the older copy"]');
 perform act('own','combine',jsonb_build_object('document',d,'revision',(select revision from contributions.documents where id=d),
   'others',jsonb_build_object(copy_doc,(select revision from contributions.documents where id=copy_doc))));
 mine:=invite('gus','kim','From Gus','["Mine"]'); gus_doc:=doc_at(mine);
 perform save('kim',mine,'[1,"Kim in a note Gus owns"]');
 assert gus=any((select readers from contributions.documents where id=copy_doc)::uuid[]);

 perform sign_in('gus');
 assert try_delete()='true';
 assert traces(gus)='{}',traces(gus)::text;
 -- The text he typed stays, without his id.
 assert text_of(d)='One|Two|Gus wrote this|Kim too';
 assert text_of(left_doc)='L|Before leaving' and text_of(copy_doc)='Older|In the older copy';
 assert (select array_agg(author=nobody order by ordinal) from contributions.lines where document_id=d)='{f,f,t,f}';
 -- The note he owned is gone for everyone.
 assert not exists(select from contributions.documents where id=gus_doc)
   and not exists(select from contributions.lines where document_id=gus_doc);
 -- Its owner still hears about it once, by name, and others see someone who left.
 r:=act('own','inbox','{"notices":true}')->'notices';
 assert jsonb_array_length(r)=1 and r->0->>'name'='gus' and r->0->>'reason'='deleted',r::text;
 r:=act('kim','open',jsonb_build_object('id',kims));
 assert r->'lines'->2->>'by' is null and r->'lines'->2->>'mine'='false' and jsonb_array_length(r->'people')=2;
 -- His lines can still be kept, moved and edited by the people on the note.
 perform save('kim',kims,'[1,3,4,"More"]');
 assert text_of(d)='One|Gus wrote this|Kim too|More';
 perform act('own','notice_done',jsonb_build_object('ids',jsonb_build_array(
   act('own','inbox','{"notices":true}')->'notices'->0->'id')));
 assert not exists(select from contributions.notices);

 -- The same clean-up when an administrator deletes someone in the dashboard.
 delete from auth.users where id=person('kim');
 assert text_of(d)='One|Gus wrote this|Kim too|More';
 assert (select bool_or(author=nobody) and count(*)=4 from contributions.lines where document_id=d);
 perform sign_in('own');
 assert try_delete()='true';
 assert not exists(select from contributions.documents) and not exists(select from contributions.lines)
   and not exists(select from contributions.shares) and not exists(select from contributions.notices);
end $$;

-- Someone left earlier and nobody else is on the note. The owner keeps the text, edited or not,
-- because it may be the only copy left.
select add_people('olga','lee');
do $$
declare edited uuid; same uuid; d uuid; same_doc uuid; r jsonb;
begin
 edited:=invite('olga','lee','Edited','["Olga"]'); d:=doc_at(edited);
 perform save('lee',edited,'[1,"Lee typed this"]');
 perform act('lee','leave',jsonb_build_object('id',edited));
 same:=invite('olga','lee','Same','["Unchanged"]'); same_doc:=doc_at(same);
 perform act('lee','leave',jsonb_build_object('id',same));
 perform sign_in('lee');
 assert try_delete()='true';
 assert traces(person('lee'))='{}';
 assert text_of(d)='Olga|Lee typed this','text in the owner''s note was lost';
 assert text_of(same_doc)='Unchanged','an unedited text was lost';
 r:=act('olga','inbox','{"notices":true}')->'notices';
 assert jsonb_array_length(r)=2,r::text;
 perform act('olga','notice_done',jsonb_build_object('ids',(select jsonb_agg(v->'id') from jsonb_array_elements(r) v where v->>'doc'=same_doc::text)));
 assert not exists(select from contributions.documents where id=same_doc);
 r:=act('olga','inbox','{"notices":true}')->'notices';
 assert jsonb_array_length(r)=1 and r->0->>'name'='lee' and r->0->>'last'='true' and r->0->>'edited'='true',r::text;
 assert act('olga','notice_text',jsonb_build_object('id',r->0->'id'))='["Olga","Lee typed this"]';
 perform act('olga','notice_done',jsonb_build_object('ids',jsonb_build_array(r->0->'id')));
 assert not exists(select from contributions.documents where id=d);
 delete from auth.users where id=person('olga');
end $$;

-- The backup tables, in the layout before and after the shared-notes upgrade.
select add_people('pat','quinn','rae');
create procedure check_backups(link text) language plpgsql as $$
declare pat uuid := person('pat'); quinn uuid := person('quinn'); s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
 nobody uuid := '00000000-0000-0000-0000-000000000000';
begin
 execute format('create table contributions.backup_shares(id uuid,owner_id uuid,guest_id uuid,title text,attention uuid%s)',
   case link when 'document_id' then ',document_id uuid' else '' end);
 execute format('create table contributions.backup_lines(%I uuid,ordinal bigint,body text,author uuid)',link);
 insert into contributions.backup_shares(id,owner_id,guest_id,title,attention) values
   (s1,pat,quinn,'Pat owns',quinn),(s2,quinn,pat,'Quinn owns',pat);
 if link='document_id' then execute 'update contributions.backup_shares set document_id=id'; end if;
 insert into contributions.backup_lines values(s1,1,'Pat text',pat),(s1,2,'Quinn in Pat''s note',quinn),
   (s2,1,'Quinn text',quinn),(s2,2,'Pat in Quinn''s note',pat);
end $$;
grant app_owner to current_user;
do $$ begin execute 'alter default privileges in schema contributions grant all on tables to app_owner'; end $$;
call check_backups('share_id');
set role app_owner;
\ir ../delete-account.sql
reset role;
do $$
declare pat uuid := person('pat');
begin
 perform sign_in('pat');
 assert try_delete()='true';
 assert traces(pat)='{}',traces(pat)::text;
 assert (select array_agg(body order by ordinal) from contributions.backup_lines)='{Quinn text,"Pat in Quinn''s note"}';
 assert (select count(*)=1 and min(title)='Quinn owns' from contributions.backup_shares),'another owner lost their backup';
end $$;
drop table contributions.backup_shares,contributions.backup_lines;
select add_people('pat');
call check_backups('document_id');
do $$
declare pat uuid := person('pat');
begin
 perform sign_in('pat');
 assert try_delete()='true';
 assert traces(pat)='{}',traces(pat)::text;
 assert (select count(*)=2 from contributions.backup_lines) and (select count(*)=1 from contributions.backup_shares);
end $$;
drop table contributions.backup_shares;
do $$ begin
 perform sign_in('quinn');
 assert try_delete()='true','one missing backup table stopped a deletion';
end $$;
drop table contributions.backup_lines;

-- Without the rights it needs, it must fail loudly and never claim success.
do $$
declare rae uuid := person('rae');
begin
 perform sign_in('rae');
 revoke delete on auth.users from app_owner;
 assert try_delete() like 'permission denied%';
 grant delete on auth.users to app_owner;
 alter role app_owner nobypassrls;
 create policy only_reading on auth.users for select to app_owner using(true);
 create policy only_reading on auth.sessions for select to app_owner using(true);
 assert try_delete()='not_deleted','it reported success for an account that is still there';
 alter role app_owner bypassrls;
 assert exists(select from auth.users where id=rae) and (select count(*)=2 from public.playground_kv where user_id=rae);
end $$;
