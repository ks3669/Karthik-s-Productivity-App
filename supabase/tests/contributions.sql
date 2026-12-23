-- Disposable local database ONLY. Simulates Supabase identities.
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,raw_user_meta_data jsonb,email text,deleted_at timestamptz,banned_until timestamptz);
create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
\ir ../schema.sql
-- Simulate broad inherited defaults on an older installation.
grant all on table public.playground_kv to anon, authenticated, public;
grant execute on function public.set_playground_kv_updated_at() to public;
alter function public.set_playground_kv_updated_at() reset search_path;
\ir ../stage-a.sql
\ir ../stage-a.sql
do $$
begin
 assert not has_table_privilege('authenticated','public.playground_kv','TRUNCATE, REFERENCES, TRIGGER');
 assert not has_function_privilege('anon','public.set_playground_kv_updated_at()','EXECUTE');
 assert not has_function_privilege('authenticated','public.set_playground_kv_updated_at()','EXECUTE');
 assert exists(select from pg_proc where oid='public.set_playground_kv_updated_at()'::regprocedure
   and 'search_path=""'=any(proconfig));
end $$;
insert into auth.users select gen_random_uuid(),now(),jsonb_build_object('username','member'||i),'member'||i||'@example.com',null,null from generate_series(1,3) i;
insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),'guest@example.com','{"username":"guest"}');
insert into public.playground_kv select id,'notes','"never leak"' from auth.users;
insert into public.playground_kv select id,'karthik_playground_avatar_v1','12' from auth.users;
\ir ../contributions.sql
\ir ../contributions.sql
do $$
begin
 begin
   insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),'another@example.com','{"username":" MEMBER2 "}');
   raise exception 'duplicate username accepted';
 exception when unique_violation then null; end;
 begin
   update auth.users set email=' MEMBER2@EXAMPLE.COM ' where email='member1@example.com';
   raise exception 'duplicate email accepted';
 exception when unique_violation then null; end;
 insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at)
   values(gen_random_uuid(),'unique@example.com','{"username":"different"}',now());
 assert exists(select from contributions.directory where handle='different');
 delete from auth.users where email='unique@example.com';
 assert not exists(select from contributions.directory where handle='different');
end $$;
create function public.denied(a text,b jsonb,reason text) returns boolean language plpgsql as $$
begin
 perform public.contribution(a,b);
 return false;
exception when others then
 if sqlerrm<>reason then raise; end if;
 return true;
end $$;
select set_config('test.users',jsonb_agg(id order by email)::text,false) from auth.users where email_confirmed_at is not null;
set role authenticated;
begin;
-- Exercise the shipped private workspace policies with synthetic users.
do $$
declare
 ids jsonb := current_setting('test.users')::jsonb;
 owner_id uuid := (ids->>0)::uuid;
 other_id uuid := (ids->>1)::uuid;
 item text;
begin
 perform set_config('test.uid',owner_id::text,true);
 assert not has_table_privilege('anon','public.playground_kv','SELECT, INSERT, UPDATE, DELETE');
 foreach item in array array['notes','reminders','settings','trash','email_review','private_cache'] loop
   insert into public.playground_kv(user_id,key,value) values(owner_id,item,'{}')
     on conflict (user_id,key) do update set value=excluded.value;
   assert found;
   update public.playground_kv set updated_at='2000-01-01' where key=item;
   assert exists(select from public.playground_kv where key=item and updated_at > '2000-01-02');
   assert exists(select from public.playground_kv where user_id=owner_id and key=item);

   perform set_config('test.uid',other_id::text,true);
   assert not exists(select from public.playground_kv where user_id=owner_id);
   update public.playground_kv set value='{}' where user_id=owner_id and key=item;
   assert not found;
   delete from public.playground_kv where user_id=owner_id and key=item;
   assert not found;
   begin
     insert into public.playground_kv(user_id,key) values(owner_id,item||'_other');
     raise exception 'cross-account insert allowed';
   exception when insufficient_privilege then null; end;
   perform set_config('test.uid',owner_id::text,true);
 end loop;
 begin
   update public.playground_kv set user_id=other_id where key='trash';
   raise exception 'ownership change allowed';
 exception when insufficient_privilege then null; end;
 delete from public.playground_kv where key='trash';
 assert found;
end $$;
rollback;
do $$
declare
 ids jsonb:=current_setting('test.users')::jsonb;
 invite jsonb;
 ref jsonb;
 row1 jsonb;
 edit jsonb;
begin
 assert not has_function_privilege('anon','public.contribution(text,jsonb)','execute');
 assert not has_schema_privilege('authenticated','contributions','usage');
 perform set_config('test.uid',ids->>1,true);
 invite:=jsonb_build_object('recipient',ids->>1,'email','member2@example.com','title','Plan','lines',jsonb_build_array('A','B'),'access','read');
 assert denied('invite',invite,'invalid_invite');
 perform set_config('test.uid',ids->>0,true);
 assert not exists(select from jsonb_array_elements(contribution('search','{"query":"member1"}')) e where e->>'id'=ids->>0);
 assert jsonb_array_length(contribution('search','{"query":"member"}'))=2;
 assert contribution('search','{"query":"membr2"}')->0->>'email' is null;
 assert jsonb_array_length(contribution('search','{"query":"membr2"}'))>0;
 assert contribution('library')->'items'='[]'::jsonb;
 assert contribution('search','{"query":"guest@example.com"}')='[]'::jsonb;
 assert contribution('search','{"query":"MEMBER2"}')->0->>'email'='member2@example.com';
 assert contribution('search','{"query":"member2@example.com"}')->0->>'avatar'='12';
 assert denied('invite',invite||'{"email":"member3@example.com"}','invalid_invite');
 assert denied('invite',(invite-'email')||'{"handle":"member3"}','invalid_invite');
 ref:=jsonb_build_object('id',contribution('invite',(invite-'email')||'{"handle":"member2"}'));
 assert denied('accept',ref,'unavailable');
 perform set_config('test.uid',ids->>2,true);
 assert denied('open',ref,'unavailable');
 assert denied('accept',ref,'unavailable');
 assert denied('append',ref,'unavailable');
 assert contribution('inbox')->'items'='[]'::jsonb;
 perform set_config('test.uid',ids->>1,true);
 assert contribution('count')='1'::jsonb;
 assert denied('open',ref,'unavailable');
 perform contribution('accept',ref);
 assert contribution('library')->'items'->0->>'peer'=ids->>0;
 assert contribution('library')->'avatars'->>(ids->>0)='12';
 assert contribution('library',jsonb_build_object('known',jsonb_build_array(ids->>0)))->'avatars'='{}'::jsonb;
 assert contribution('library')::text not like '%never leak%';
 assert denied('append',ref,'read_only');
 assert denied('document',ref,'read_only');
 assert denied('permission',ref,'read_only');
 assert contribution('open',ref)->>'avatar'='12';
 assert contribution('open',ref)::text not like '%never leak%';
 -- A guest is told they are not the owner and gets no route to the private original.
 assert contribution('library')->'items'->0->>'owner'='false';
 assert contribution('inbox')->'items'->0->>'owner'='false';
 assert contribution('inbox')::text not like '%never leak%';
 assert not exists(select from public.playground_kv where user_id=(ids->>0)::uuid);
 perform set_config('test.uid',ids->>0,true);
 assert contribution('library')->'items'->0->>'owner'='true';
 perform set_config('test.uid',ids->>1,true);
 row1:=contribution('open',ref)->'lines'->0;
 edit:=ref||jsonb_build_object('line',row1->'id','version',1,'body','guest');
 perform set_config('test.uid',ids->>0,true);
 assert contribution('count')='1'::jsonb;
 perform contribution('permission',ref||'{"access":"write"}');
 perform set_config('test.uid',ids->>1,true);
 perform contribution('edit',edit);
 assert denied('delete',ref,'unavailable');
 perform set_config('test.uid',ids->>0,true);
 assert denied('edit',edit,'stale_line');
 assert contribution('open',ref)->'lines'->0->>'mine'='false';
 perform contribution('edit',edit||jsonb_build_object('line',contribution('open',ref)->'lines'->1->'id','body','owner'));
 assert contribution('open',ref)->'lines'->0->>'body'='guest';
 assert jsonb_array_length(contribution('open',ref||'{"revision":4}')->'lines')=1;
 assert contribution('open',ref||'{"revision":5}')->>'unchanged'='true';
 perform contribution('remove',edit||'{"version":2}');
 assert contribution('open',ref||'{"revision":5}')->>'partial'='false';
 -- Atomic multiline save, unchanged author, invalid references, stale and denied writes.
 perform set_config('test.uid',ids->>1,true);
 assert contribution('document',ref||'{"revision":6,"lines":["new",1,""]}')->>'saved'='true';
 assert contribution('open',ref)->'lines'->1->>'mine'='false';
 assert contribution('document',ref||'{"revision":6,"lines":["lost"]}')->>'saved'='false';
 assert denied('document',ref||'{"revision":7,"lines":["bad",2,2]}','invalid_document');
 assert denied('document',ref||'{"revision":7,"lines":[4]}','invalid_document');
 assert denied('document',ref||'{"revision":7,"lines":[]}', 'too_large');
 assert denied('document',ref||jsonb_build_object('revision',7,'lines',array_fill(repeat('x',8192),array[13])), 'too_large');
 assert contribution('open',ref)->'lines'->0->>'body'='new';
 assert contribution('document',ref||'{"revision":7,"lines":[2]}')->>'partial'='false';
 assert contribution('open',ref)->'lines'->0->>'body'='owner';
 perform set_config('test.uid',ids->>2,true);
 assert denied('document',ref,'unavailable');
 perform set_config('test.uid',ids->>0,true);
 perform contribution('revoke',ref);
 assert contribution('library')->'items'='[]'::jsonb;
 perform set_config('test.uid',ids->>1,true);
 assert denied('open',ref,'unavailable');
 assert denied('edit',edit,'unavailable');
 assert denied('document',ref,'unavailable');
 assert denied('accept',ref,'unavailable');
 perform set_config('test.uid',ids->>0,true);
 ref:=jsonb_build_object('id',contribution('invite',invite));
 perform set_config('test.uid',ids->>1,true);
 perform contribution('decline',ref);
 assert denied('open',ref,'unavailable');
 perform set_config('test.uid',ids->>0,true);
 assert contribution('inbox')->'items'->0->>'state'='declined' or contribution('inbox')->'items'->1->>'state'='declined';
 for i in 1..53 loop perform contribution('search','{"query":"nobody"}'); end loop;
 assert denied('search','{"query":"member2"}','lookup_limit');
end $$;
