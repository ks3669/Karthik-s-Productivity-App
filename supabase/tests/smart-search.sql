-- Called by run-smart-search.sh. Disposable local database only.
\ir ../smart-search.sql
\ir ../smart-search.sql
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-4000-8000-0000000000b1','read-one@example.com','{"username":"readone"}'),
 ('00000000-0000-4000-8000-0000000000b2','read-two@example.com','{"username":"readtwo"}');
-- The answer of a function, or the reason it refused, as the role the website uses.
create function pg_temp.ask(who uuid,what text) returns text language plpgsql as $$
declare answer text;
begin
 perform set_config('test.uid',who::text,true);
 begin
   set local role authenticated;
   execute 'select '||what into answer;
 exception when others then answer:=sqlerrm; end;
 reset role;
 return answer;
end $$;
-- A code of four numbers for each part.
create function pg_temp.item(kind text,id text,variadic parts text[]) returns jsonb language sql as $$
 select jsonb_build_array(kind,id,to_jsonb(parts),encode(decode(repeat('01020304',cardinality(parts)),'hex'),'base64')) $$;
create function pg_temp.save(who uuid,variadic items jsonb[]) returns text language sql as $$
 select pg_temp.ask(who,format('public.smart_search_save(%L,%L)','model-1',to_jsonb(items))) $$;
create function pg_temp.kept(who uuid) returns text language sql as $$
 select coalesce(string_agg(kind||':'||item,' ' order by kind,item),'') from account_private.search_codes where uid=who $$;

-- Who may call what.
do $$
declare f text;
begin
 for f in select unnest(array['smart_search_state()','smart_search_choose(boolean)','smart_search_spend(integer,integer,boolean)',
   'smart_search_codes(text,jsonb)','smart_search_save(text,jsonb)']) loop
   assert has_function_privilege('authenticated','public.'||f,'execute') and not has_function_privilege('anon','public.'||f,'execute'),f;
   assert (select prosecdef and 'search_path=""'=any(proconfig) from pg_proc where oid=('public.'||f)::regprocedure),f;
 end loop;
 assert not has_function_privilege('authenticated','account_private.search_state(uuid)','execute');
 assert not has_function_privilege('authenticated','account_private.forget_search_codes()','execute');
 for f in select 'account_private.'||unnest(array['search_rules','search_people','search_codes','search_days']) loop
   assert not has_table_privilege('authenticated',f,'select, insert, update, delete') and not has_table_privilege('anon',f,'select, insert, update, delete'),f;
   assert (select relrowsecurity from pg_class where oid=f::regclass),f;
 end loop;
 assert (select open and seconds=12600 and megabytes=400 from account_private.search_rules);
end $$;

-- The answer, and what each state allows.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000b1';
 two uuid := '00000000-0000-4000-8000-0000000000b2';
 gone uuid := '00000000-0000-4000-8000-0000000000bf';
 r text;
begin
 assert pg_temp.ask(one,'public.smart_search_state()')='ask';
 assert pg_temp.ask(one,'public.smart_search_spend(1,20,false)')='ask','read before the person said yes';
 assert pg_temp.save(one,pg_temp.item('note','n1','a'))='ask' and pg_temp.kept(one)='';
 assert pg_temp.ask(gone,'public.smart_search_state()')='unavailable';
 assert pg_temp.ask(gone,'public.smart_search_spend(1,20,false)')='unavailable';
 assert pg_temp.ask(gone,'public.smart_search_choose(true)')='unavailable';

 assert pg_temp.ask(one,'public.smart_search_choose(true)')='on';
 assert pg_temp.ask(one,'public.smart_search_state()')='on' and pg_temp.ask(two,'public.smart_search_state()')='ask';
 assert pg_temp.save(one,pg_temp.item('note','n1','a','b'),pg_temp.item('reminder','r1','c'))='on';
 assert pg_temp.kept(one)='note:n1 reminder:r1';

 -- Only the person themself gets their codes, and only from the same model.
 r:=pg_temp.ask(one,$q$public.smart_search_codes('model-1')$q$);
 assert jsonb_array_length(r::jsonb)=2 and r::jsonb @> '[["note","n1",["a","b"],"AQIDBAECAwQ="]]',r;
 assert pg_temp.ask(one,$q$public.smart_search_codes('model-2')$q$)='[]';
 assert pg_temp.ask(one,$q$public.smart_search_codes('model-1','{"note":["n1","r1"]}')$q$)::jsonb='[["note","n1",["a","b"],"AQIDBAECAwQ="]]';
 assert pg_temp.ask(one,$q$public.smart_search_codes('model-1','{"reminder":[]}')$q$)='[]';
 assert pg_temp.ask(two,$q$public.smart_search_codes('model-1')$q$)='[]';
 assert pg_temp.ask(two,'public.smart_search_choose(true)')='on';
 assert pg_temp.ask(two,$q$public.smart_search_codes('model-1')$q$)='[]';

 -- A changed note and a newer model both replace the row.
 assert pg_temp.save(one,pg_temp.item('note','n1','x'))='on';
 assert (select prints='{x}' and octet_length(codes)=4 from account_private.search_codes where uid=one and item='n1');
 assert pg_temp.ask(one,format($q$public.smart_search_save('model-2',%L)$q$,jsonb_build_array(pg_temp.item('note','n1','x'))))='on';
 assert (select count(*)=1 and min(model)='model-2' from account_private.search_codes where uid=one and item='n1');

 -- Anything damaged is refused as a whole.
 r:=pg_temp.save(one,pg_temp.item('note','n5','a'),pg_temp.item('secret','n2','a')); assert r like '%violates check constraint%',r;
 r:=pg_temp.save(one,jsonb_build_array('note','n2','["a","b","c"]'::jsonb,'AQIDBA==')); assert r like '%violates check constraint%',r;
 r:=pg_temp.save(one,jsonb_build_array('note','n2','[]'::jsonb,'AQIDBA==')); assert r like '%violates check constraint%',r;
 r:=pg_temp.save(one,jsonb_build_array('note','n2','["a"]'::jsonb,'')); assert r like '%violates check constraint%',r;
 assert pg_temp.kept(one)='note:n1 reminder:r1',pg_temp.kept(one);

 -- One person cannot fill the database.
 insert into account_private.search_codes select two,'note','big'||i,'model-1','{a}',decode(repeat('00',1000000),'hex') from generate_series(1,4) i;
 assert pg_temp.save(two,pg_temp.item('note','one-more','a'))='full' and pg_temp.kept(two)='note:big1 note:big2 note:big3 note:big4';

 -- Notes come first. Nothing more is saved for search once the whole database is nearly full.
 update account_private.search_rules set megabytes=1;
 assert pg_temp.save(one,pg_temp.item('note','one-more','a'))='full' and pg_temp.kept(one)='note:n1 reminder:r1';
 update account_private.search_rules set megabytes=400;
 assert pg_temp.save(one,pg_temp.item('note','n1','x'))='on';

 -- No deletes the person's own codes at once and nobody else's.
 assert pg_temp.ask(two,'public.smart_search_choose(false)')='off' and pg_temp.kept(two)='';
 assert pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='off' and pg_temp.save(two,pg_temp.item('note','n1','a'))='off';
 assert pg_temp.kept(two)='' and pg_temp.kept(one)='note:n1 reminder:r1';

 -- The main switch stops everything for everyone. Saying no still works.
 update account_private.search_rules set open=false;
 assert pg_temp.ask(one,'public.smart_search_state()')='closed' and pg_temp.ask(one,'public.smart_search_spend(1,20,false)')='closed';
 assert pg_temp.ask(one,$q$public.smart_search_codes('model-1')$q$)='[]';
 assert pg_temp.ask(two,'public.smart_search_choose(true)')='closed';
 assert not (select allowed from account_private.search_people where uid=two);
 assert pg_temp.ask(one,'public.smart_search_choose(false)')='closed' and pg_temp.kept(one)='';
 update account_private.search_rules set open=true;
 assert pg_temp.ask(one,'public.smart_search_state()')='off';

 -- A blocked account can do nothing, even with a token that still works.
 perform pg_temp.ask(one,'public.smart_search_choose(true)');
 update auth.users set banned_until=now()+interval '1 day' where id=one;
 assert pg_temp.ask(one,'public.smart_search_spend(1,20,false)')='unavailable';
 update auth.users set banned_until=null where id=one;
end $$;

-- The limit on processor time.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000b1';
 two uuid := '00000000-0000-4000-8000-0000000000b2';
 today date := (now() at time zone 'utc')::date;
 used integer;
 reads integer := 0;
begin
 perform pg_temp.ask(one,'public.smart_search_choose(true)'),pg_temp.ask(two,'public.smart_search_choose(true)');
 delete from account_private.search_days;
 update account_private.search_people set used_ms=0;
 -- A search of 20 letters, then ten notes while the model wakes up.
 assert pg_temp.ask(one,'public.smart_search_spend(1,20,false)')='on';
 assert (select ms=37 from account_private.search_days where day=today);
 assert pg_temp.ask(one,'public.smart_search_spend(10,1000,true)')='on';
 assert (select ms=37+3135 from account_private.search_days where day=today);
 assert (select used_ms=37+3135 and used_on=today from account_private.search_people where uid=one);
 -- Amounts that make no sense are refused and cost nothing.
 assert pg_temp.ask(one,'public.smart_search_spend(33,20,false)')='too_much' and pg_temp.ask(one,'public.smart_search_spend(-1,20,false)')='too_much';
 assert pg_temp.ask(one,'public.smart_search_spend(1,32001,false)')='too_much' and pg_temp.ask(one,'public.smart_search_spend(1,-32001,false)')='too_much';
 assert pg_temp.ask(one,'public.smart_search_spend(null,20,false)')='too_much' and pg_temp.ask(one,'public.smart_search_spend(1,null,false)')='too_much';
 assert pg_temp.ask(one,'public.smart_search_spend(1,20,null)')='too_much';
 assert (select ms=37+3135 from account_private.search_days where day=today);

 -- One person stops at a fifth of the day, and everyone else goes on.
 delete from account_private.search_days;
 update account_private.search_people set used_ms=0;
 while pg_temp.ask(one,'public.smart_search_spend(32,20000,true)')='on' loop reads:=reads+1; end loop;
 select ms into used from account_private.search_days where day=today;
 assert used=reads*12899 and used<=780000 and used>780000-12899,used::text;
 assert pg_temp.ask(one,'public.smart_search_spend(32,20000,true)')='resting' and pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='on';
 -- Their own share is new the next day.
 update account_private.search_people set used_on=today-1 where uid=one;
 assert pg_temp.ask(one,'public.smart_search_spend(1,20,false)')='on';
 assert (select used_ms=37 from account_private.search_people where uid=one);

 -- Everyone together stops when the 30 days are used up. Older days do not count.
 delete from account_private.search_days;
 update account_private.search_people set used_ms=0;
 insert into account_private.search_days values(today-30,99999999),(today-29,12600000-100);
 assert pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='resting','100 ms are left, so one person gets 20';
 update account_private.search_days set ms=12600000-200 where day=today-29;
 assert pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='on','200 ms are left, so one person gets 40';
 update account_private.search_people set used_ms=0;
 update account_private.search_days set ms=12600000-60 where day=today-29;
 assert pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='resting','23 ms are left for everyone';
 -- Old days are cleared away.
 delete from account_private.search_days;
 insert into account_private.search_days values(today-61,1),(today-60,1);
 assert pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='on';
 assert (select array_agg(day order by day)=array[today-60,today] from account_private.search_days);

 -- Two months in which people always want more. The first day may use a lot, every later day
 -- still gets its 300 seconds, and no 30 days together pass the limit.
 delete from account_private.search_days;
 for i in 1..60 loop
   loop
     update account_private.search_people set used_ms=0;
     exit when pg_temp.ask(two,'public.smart_search_spend(32,20000,true)')='resting';
   end loop;
   select ms into used from account_private.search_days where day=today;
   assert used between case i when 1 then 3800000 else 220000 end and 3900000,i||': '||used;
   assert (select sum(ms)<=12600000 from account_private.search_days where day>today-30);
   update account_private.search_days set day=day+1000;
   update account_private.search_days set day=day-1001;
 end loop;
 -- A smaller allowance keeps the same shape, and zero stops it.
 delete from account_private.search_days;
 update account_private.search_people set used_ms=0;
 update account_private.search_rules set seconds=60;
 assert pg_temp.ask(two,'public.smart_search_spend(10,1000,true)')='on','a minute leaves 18 seconds for today and 3 for one person';
 assert pg_temp.ask(two,'public.smart_search_spend(10,1000,true)')='resting';
 update account_private.search_rules set seconds=0;
 assert pg_temp.ask(two,'public.smart_search_spend(0,0,false)')='resting';
 update account_private.search_rules set seconds=12600;
end $$;

-- Codes go together with what they came from.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000b1';
 two uuid := '00000000-0000-4000-8000-0000000000b2';
 notes text := 'karthik_playground_notes_v1';
 tasks text := 'karthik_playground_reminders_v1';
 started timestamptz;
begin
 delete from account_private.search_codes;
 insert into public.playground_kv(user_id,key,value) values(one,notes,'[{"id":"n1"},{"id":"n2"}]'),(one,tasks,'[{"id":"n1"}]'),(two,notes,'[{"id":"n1"}]');
 perform pg_temp.save(one,pg_temp.item('note','n1','a'),pg_temp.item('note','n2','a'),pg_temp.item('reminder','n1','a')),pg_temp.save(two,pg_temp.item('note','n1','a'));
 update public.playground_kv set value='[{"id":"n2"},{"id":"n3"}]' where user_id=one and key=notes;
 assert pg_temp.kept(one)='note:n2 reminder:n1' and pg_temp.kept(two)='note:n1',pg_temp.kept(one);
 update public.playground_kv set value='[]' where user_id=one and key=tasks;
 assert pg_temp.kept(one)='note:n2';
 -- A strange value is saved as before and deletes nothing.
 update public.playground_kv set value='{"id":"n9"}' where user_id=one and key=notes;
 update public.playground_kv set value='"text"' where user_id=one and key=notes;
 assert pg_temp.kept(one)='note:n2';
 update public.playground_kv set value='[1,null,"n2",{"id":null},{"id":{"a":1}}]' where user_id=one and key=notes;
 assert pg_temp.kept(one)='' and pg_temp.kept(two)='note:n1';

 -- Two thousand notes do not make saving slow.
 insert into account_private.search_codes select one,'note','m'||i,'model-1','{a}','\x01' from generate_series(1,2000) i;
 started:=clock_timestamp();
 update public.playground_kv set value=(select jsonb_agg(jsonb_build_object('id','m'||i,'body',repeat('words ',50))) from generate_series(2,2000) i) where user_id=one and key=notes;
 assert clock_timestamp()-started<interval '1 second',(clock_timestamp()-started)::text;
 assert (select count(*)=1999 from account_private.search_codes where uid=one);

 -- Turning on the vault deletes all of them, and the server may never read again.
 perform pg_temp.save(two,pg_temp.item('reminder','r1','a'));
 perform set_config('test.uid',two::text,true);
 perform public.enable_workspace_vault(two,'{"__e2ee_keyring":1,"kid":"demo","passphrase":{},"recovery":{}}',
   (select jsonb_object_agg(key,updated_at) from public.playground_kv where user_id=two and key=notes),
   jsonb_build_object(notes,'{"__e2ee":1,"kid":"demo","alg":"AES-GCM-256","comp":"none","iv":"demo","ct":"example"}'::jsonb));
 assert pg_temp.kept(two)='' and (select count(*)=1999 from account_private.search_codes where uid=one);
 assert pg_temp.ask(two,'public.smart_search_state()')='vault' and pg_temp.ask(two,'public.smart_search_spend(1,20,false)')='vault';
 assert pg_temp.ask(two,'public.smart_search_choose(true)')='vault' and pg_temp.save(two,pg_temp.item('note','n1','a'))='vault';
 assert pg_temp.ask(two,$q$public.smart_search_codes('model-1')$q$)='[]' and pg_temp.kept(two)='';

 -- Everything goes with the account.
 delete from auth.users where id in(one,two);
 assert not exists(select from account_private.search_codes) and not exists(select from account_private.search_people);
end $$;
rollback;
\echo 'Smart search: private, only after a yes, never with a vault, within the limit, and codes go with their notes.'
