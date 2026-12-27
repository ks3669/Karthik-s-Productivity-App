-- Called by run-instant-devices.sh. Disposable local database only.
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
grant usage on schema auth to anon,authenticated;
\ir ../schema.sql
\ir ../vault.sql
\ir realtime.sql
\ir ../instant-devices.sql
\ir ../instant-devices.sql
insert into auth.users values ('00000000-0000-4000-8000-00000000000a'),('00000000-0000-4000-8000-00000000000b');

-- Runs one statement as the website does for this person. Gives back the reason when it is refused.
create function pg_temp.as_person(who text,what text) returns text language plpgsql as $$
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',who)::text,true);
 begin
  set local role authenticated;
  execute what;
 exception when others then reset role; return sqlerrm; end;
 reset role;
 return 'done';
end $$;
create function pg_temp.save(who text,row_key text,words text) returns text language sql as $$
 select pg_temp.as_person(who,format('insert into public.playground_kv(user_id,key,value) values(%L,%L,%L)
  on conflict(user_id,key) do update set value=excluded.value',who,row_key,to_jsonb(words))) $$;
-- What Supabase answers when somebody wants to listen on a channel, or to send on it. It puts a signal there,
-- looks whether that person sees it, and takes it back.
create function pg_temp.may(who text,action text,channel text,kind text default 'broadcast') returns boolean language plpgsql as $$
declare answer boolean;
begin
 begin
  insert into realtime.messages(topic,extension) values(channel,kind);
  perform set_config('realtime.topic',channel,true),
   set_config('request.jwt.claims',case when who='anon' then '{}' else jsonb_build_object('sub',who)::text end,true),
   set_config('role',case when who='anon' then 'anon' else 'authenticated' end,true);
  if action='listen' then select exists(select from realtime.messages where topic=channel and extension=kind) into answer;
  else
   begin
    insert into realtime.messages(topic,extension) values(channel,kind);
    answer:=true;
   exception when insufficient_privilege then answer:=false; end;
  end if;
  raise sqlstate 'UNDO1';
 exception when sqlstate 'UNDO1' then null; end;
 return answer;
end $$;

do $$
declare
 ann constant text:='00000000-0000-4000-8000-00000000000a';
 ben constant text:='00000000-0000-4000-8000-00000000000b';
 said realtime.messages;
 kind text;
begin
 -- One save, one signal, for the person who saved. It names the row and says nothing about what is in it.
 assert pg_temp.save(ann,'karthik_playground_notes_v1','secret words')='done';
 assert (select count(*) from realtime.messages)=1,'one save is one signal';
 select * into said from realtime.messages;
 assert said.topic='account:'||ann and said.private and said.event='saved' and said.extension='broadcast',said::text;
 assert (select array_agg(k order by k) from jsonb_object_keys(said.payload) k)='{id,key,size,version}',said.payload::text;
 assert said::text not like '%secret%' and said::text not like '%words%','a signal says what is in the row';
 assert said.payload->>'key'='karthik_playground_notes_v1' and (said.payload->>'size')::int between 1 and 100;
 -- The app compares the version with the one that it gets from the server, letter by letter.
 assert (select to_jsonb(updated_at)=said.payload->'version' from public.playground_kv where user_id=ann::uuid),'another version';
 assert pg_temp.save(ann,'karthik_playground_notes_v1','more')='done';
 assert (select count(*) from realtime.messages)=2,'a change is a signal';
 assert (select max(payload->>'version')=to_jsonb(max(k.updated_at))#>>'{}' from realtime.messages,public.playground_kv k),'the later version is the later one';
 assert pg_temp.save(ben,'karthik_playground_notes_v1','his')='done';
 assert (select count(*) from realtime.messages where topic='account:'||ben)=1;

 -- What the database refuses is no news.
 assert pg_temp.as_person(ben,format('insert into public.playground_kv values(%L,''x'',''1'')',ann)) like '%row-level security%';
 assert (select count(*) from realtime.messages)=3,'a refused save sent a signal';

 -- Everybody hears only their own channel, and nobody can send on any.
 assert pg_temp.may(ann,'listen','account:'||ann),'Ann does not hear her own devices';
 assert not pg_temp.may(ben,'listen','account:'||ann),'Ben hears Ann';
 assert not pg_temp.may('anon','listen','account:'||ann),'somebody without an account hears Ann';
 assert not pg_temp.may('anon','listen','account:'),'somebody without an account hears something';
 assert not pg_temp.may(ann,'listen','account:'||ann,'presence'),'more than signals';
 foreach kind in array array['account:','account:%','account:'||upper(ann)||' ','account:'||ann||':'||ben,ann,''] loop
  assert not pg_temp.may(ann,'listen',kind),'Ann hears '||kind;
 end loop;
 foreach kind in array array['broadcast','presence'] loop
  assert not pg_temp.may(ann,'send','account:'||ann,kind) and not pg_temp.may(ann,'send','account:'||ben,kind)
   and not pg_temp.may('anon','send','account:'||ann,kind),'somebody can send '||kind;
 end loop;
 assert not has_function_privilege('authenticated','account_private.tell_devices()','execute')
  and not has_function_privilege('anon','account_private.tell_devices()','execute');

 -- Turning on the vault saves everything again, encrypted. The other devices have to hear of it.
 delete from realtime.messages;
 assert pg_temp.as_person(ann,format('select public.enable_workspace_vault(%L,%L,(select jsonb_object_agg(key,updated_at) from public.playground_kv
   where key=any(public.vault_private_keys())),%L)',ann,'{"__e2ee_keyring":1,"kid":"k","passphrase":{},"recovery":{}}',
   '{"karthik_playground_notes_v1":{"__e2ee":1,"alg":"AES-GCM-256","kid":"k","comp":"none","iv":"aa","ct":"bb"}}'))='done';
 assert (select array_agg(payload->>'key' order by payload->>'key') from realtime.messages)='{e2ee_keyring_v1,karthik_playground_notes_v1}';

 -- A deleted account says nothing more.
 delete from realtime.messages;
 delete from auth.users where id=ann::uuid;
 assert (select count(*) from realtime.messages)=0;

 -- A signal that cannot be sent never stops a save, whatever the reason is.
 alter table realtime.messages add constraint broken check(false) not valid;
 assert pg_temp.save(ben,'karthik_playground_notes_v1','no place for signals')='done';
 alter function realtime.send(jsonb,text,text,boolean) rename to gone;
 assert pg_temp.save(ben,'karthik_playground_notes_v1','no signals at all')='done';
 assert (select value='"no signals at all"' from public.playground_kv where user_id=ben::uuid);
 alter function realtime.gone(jsonb,text,text,boolean) rename to send;
 alter table realtime.messages drop constraint broken;
end $$;
