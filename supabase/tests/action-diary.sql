-- Called by run-action-diary.sh. Disposable local database only.
\ir ../action-diary.sql
\ir ../action-diary.sql
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-4000-8000-0000000000d1','diary-one@example.com','{"username":"diaryone"}'),
 ('00000000-0000-4000-8000-0000000000d2','diary-two@example.com','{"username":"diarytwo"}');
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
create function pg_temp.visit(n integer) returns uuid language sql as $$
 select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
-- A pack of one visit. Its first line is this many seconds after the year began.
create function pg_temp.pack(n integer,part integer,events integer,body text default 'lines',sealed boolean default false,
 since integer default 0) returns jsonb language sql as $$
 select jsonb_build_array(pg_temp.visit(n),part,1767225600000+since::bigint*1000,1767225600000+since::bigint*1000+events*1000,events,sealed,
   encode(convert_to(body,'utf8'),'base64')) $$;
create function pg_temp.save(who uuid,variadic packs jsonb[]) returns text language sql as $$
 select pg_temp.ask(who,format('public.action_diary_save(%L)',to_jsonb(packs))) $$;
create function pg_temp.kept(who uuid) returns text language sql as $$
 select coalesce(string_agg(right(visit::text,2)||'.'||part||'='||events||':'||convert_from(body,'utf8')
   ||case when sealed then '*' else '' end,' ' order by visit,part),'') from account_private.diary_packs where uid=who $$;

-- Who may call what.
do $$
declare f text;
begin
 for f in select unnest(array['action_diary_state()','action_diary_choose(boolean)','action_diary_save(jsonb)','action_diary_list()',
   'action_diary_read(jsonb)','action_diary_tidy(jsonb,jsonb)','action_diary_forget()']) loop
   assert has_function_privilege('authenticated','public.'||f,'execute') and not has_function_privilege('anon','public.'||f,'execute'),f;
   assert (select prosecdef and 'search_path=""'=any(proconfig) from pg_proc where oid=('public.'||f)::regprocedure),f;
 end loop;
 assert not has_function_privilege('authenticated','account_private.diary_state(uuid)','execute');
 for f in select 'account_private.'||unnest(array['diary_rules','diary_people','diary_packs']) loop
   assert not has_table_privilege('authenticated',f,'select, insert, update, delete') and not has_table_privilege('anon',f,'select, insert, update, delete'),f;
   assert (select relrowsecurity from pg_class where oid=f::regclass),f;
 end loop;
 assert (select open and diary_megabytes=200 and database_megabytes=450 and person_megabytes=10 from account_private.diary_rules);
end $$;

-- Saving and reading.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000d1';
 two uuid := '00000000-0000-4000-8000-0000000000d2';
 gone uuid := '00000000-0000-4000-8000-0000000000df';
 r text;
begin
 -- On for everyone who has an account, and the right time comes with it.
 r:=pg_temp.ask(one,'public.action_diary_state()');
 assert r::jsonb->>'state'='on' and abs((r::jsonb->>'now')::numeric-extract(epoch from clock_timestamp())*1000)<5000,r;
 assert pg_temp.ask(gone,'public.action_diary_state()')::jsonb->>'state'='none';
 assert pg_temp.save(gone,pg_temp.pack(1,0,1))='none' and pg_temp.ask(gone,'public.action_diary_choose(true)')='none';
 perform pg_temp.ask(gone,'public.action_diary_forget()');
 assert not exists(select from account_private.diary_people where uid=gone);

 -- The part that is being written comes again and again. The fullest one stays, in whatever order they arrive.
 assert pg_temp.save(one,pg_temp.pack(1,0,2,'two'))='on' and pg_temp.kept(one)='01.0=2:two';
 assert pg_temp.save(one,pg_temp.pack(1,0,5,'five'),pg_temp.pack(1,1,1,'next'))='on' and pg_temp.kept(one)='01.0=5:five 01.1=1:next';
 assert pg_temp.save(one,pg_temp.pack(1,0,3,'three'))='on' and pg_temp.save(one,pg_temp.pack(1,0,5,'again'))='on';
 assert pg_temp.kept(one)='01.0=5:five 01.1=1:next',pg_temp.kept(one);
 -- Encrypted after the vault was turned on, and never the other way round.
 assert pg_temp.save(one,pg_temp.pack(1,1,1,'secret',true))='on' and pg_temp.save(one,pg_temp.pack(1,1,1,'open'))='on';
 assert pg_temp.kept(one)='01.0=5:five 01.1=1:secret*',pg_temp.kept(one);

 -- A person gets their own packs, oldest first, with the same bytes.
 assert pg_temp.save(one,pg_temp.pack(2,0,1,repeat('long ',100),false,-50))='on';
 r:=pg_temp.ask(one,'public.action_diary_list()');
 assert r::jsonb=jsonb_build_array(jsonb_build_array(pg_temp.visit(2),0,1767225550000,1767225551000,1,false),
   jsonb_build_array(pg_temp.visit(1),0,1767225600000,1767225605000,5,false),jsonb_build_array(pg_temp.visit(1),1,1767225600000,1767225601000,1,true)),r;
 r:=pg_temp.ask(one,format('public.action_diary_read(%L)',jsonb_build_array(jsonb_build_array(pg_temp.visit(1),0),jsonb_build_array(pg_temp.visit(2),0),
   jsonb_build_array(pg_temp.visit(9),0))));
 assert jsonb_array_length(r::jsonb)=2 and r::jsonb->0->>6=replace(encode(convert_to(repeat('long ',100),'utf8'),'base64'),E'\n','')
   and r::jsonb->1=pg_temp.pack(1,0,5,'five'),r;
 assert pg_temp.ask(two,'public.action_diary_list()')='[]';
 assert pg_temp.ask(two,format('public.action_diary_read(%L)',jsonb_build_array(jsonb_build_array(pg_temp.visit(1),0))))='[]';
 -- The same visit id in another account is another row.
 assert pg_temp.save(two,pg_temp.pack(1,0,1,'mine'))='on' and pg_temp.kept(two)='01.0=1:mine' and pg_temp.kept(one) like '01.0=5:five%';

 -- Anything damaged is refused as a whole.
 r:=pg_temp.save(two,pg_temp.pack(3,0,1),pg_temp.pack(4,0,0)); assert r like '%violates check constraint%',r;
 r:=pg_temp.save(two,pg_temp.pack(3,0,1,'')); assert r like '%violates check constraint%',r;
 r:=pg_temp.save(two,pg_temp.pack(3,-1,1)); assert r like '%violates check constraint%',r;
 r:=pg_temp.save(two,'["no visit",0,1,1,1,false,"AQID"]'); assert r like '%uuid%',r;
 r:=pg_temp.save(two,jsonb_build_array(pg_temp.visit(3),0,null,null,1,false,'AQID')); assert r like '%not-null%',r;
 r:=pg_temp.save(two,jsonb_build_array(pg_temp.visit(3),0,1,1,1,null,'AQID')); assert r like '%not-null%',r;
 r:=pg_temp.ask(two,format('public.action_diary_save(%L)',(select jsonb_agg(pg_temp.pack(100+i,0,1)) from generate_series(1,51) i))); assert r='too_much',r;
 assert pg_temp.kept(two)='01.0=1:mine',pg_temp.kept(two);
 assert pg_temp.ask(two,$q$public.action_diary_save('[]')$q$)='on';
end $$;

-- The person's choice, the main switch, and the room there is.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000d1';
 two uuid := '00000000-0000-4000-8000-0000000000d2';
begin
 assert pg_temp.ask(two,'public.action_diary_choose(false)')='off' and pg_temp.save(two,pg_temp.pack(5,0,1))='off';
 -- What it already holds stays, and they can still read it.
 assert jsonb_array_length(pg_temp.ask(two,'public.action_diary_list()')::jsonb)=1 and pg_temp.save(one,pg_temp.pack(5,0,1,'e'))='on';
 update account_private.diary_rules set open=false;
 assert pg_temp.ask(one,'public.action_diary_state()')::jsonb->>'state'='closed' and pg_temp.save(one,pg_temp.pack(6,0,1))='closed';
 assert pg_temp.ask(one,'public.action_diary_choose(false)')='closed' and pg_temp.ask(two,'public.action_diary_choose(true)')='closed';
 update account_private.diary_rules set open=true;
 assert pg_temp.ask(one,'public.action_diary_choose(true)')='on' and pg_temp.save(two,pg_temp.pack(5,0,1,'e'))='on';

 -- One person cannot fill the diary, and the diary cannot fill the database.
 insert into account_private.diary_packs select two,pg_temp.visit(1000+i),0,now(),now(),1,false,decode(repeat('00',1700000),'hex') from generate_series(1,6) i;
 assert pg_temp.save(two,pg_temp.pack(7,0,1))='full' and pg_temp.save(one,pg_temp.pack(7,0,1,'g'))='on';
 update account_private.diary_rules set diary_megabytes=5;
 assert pg_temp.save(one,pg_temp.pack(8,0,1))='full';
 update account_private.diary_rules set diary_megabytes=200,database_megabytes=1;
 assert pg_temp.save(one,pg_temp.pack(8,0,1))='full';
 update account_private.diary_rules set database_megabytes=450;
 delete from account_private.diary_packs where uid=two and visit>=pg_temp.visit(1000);

 -- A blocked account can do nothing, even with a token that still works.
 update auth.users set banned_until=now()+interval '1 day' where id=one;
 assert pg_temp.save(one,pg_temp.pack(8,0,1))='none';
 update auth.users set banned_until=null where id=one;
end $$;

-- Joining packs.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000d1';
 two uuid := '00000000-0000-4000-8000-0000000000d2';
 a jsonb := jsonb_build_array(pg_temp.visit(1),0);
 b jsonb := jsonb_build_array(pg_temp.visit(5),0);
 was text := pg_temp.kept(one);
 r text;
begin
 assert was like '01.0=5:five 01.1=1:secret* %05.0=1:e%',was;
 -- More lines than there were, fewer than one pack had, a pack that is gone, no pack at all: nothing changes.
 foreach r in array array[
   format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,b),pg_temp.pack(50,0,7)),
   format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,b),pg_temp.pack(50,0,4)),
   format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,jsonb_build_array(pg_temp.visit(99),0)),pg_temp.pack(50,0,5)),
   format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,b),jsonb_set(pg_temp.pack(50,0,6),'{4}','null')),
   format('public.action_diary_tidy(%L,%L)','[]',pg_temp.pack(50,0,1))] loop
   assert pg_temp.ask(one,r)='changed',r;
 end loop;
 -- Naming one pack twice must not make room for lines that never were.
 assert pg_temp.ask(one,format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,a),pg_temp.pack(50,0,10)))='changed';
 assert pg_temp.kept(one)=was,pg_temp.kept(one);
 -- Another person's packs cannot be touched.
 assert pg_temp.ask(two,format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,jsonb_build_array(pg_temp.visit(1),1)),pg_temp.pack(50,0,6)))='changed';
 -- A new pack that the table refuses leaves the old ones in place.
 r:=pg_temp.ask(one,format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,b),pg_temp.pack(50,0,6,''))); assert r like '%violates check constraint%',r;
 assert pg_temp.kept(one)=was,pg_temp.kept(one);

 assert pg_temp.ask(one,format('public.action_diary_tidy(%L,%L)',jsonb_build_array(a,b),pg_temp.pack(50,0,6,'joined')))='done';
 assert pg_temp.kept(one) like '01.1=1:secret* %50.0=6:joined%' and pg_temp.kept(one) not like '%five%' and pg_temp.kept(one) not like '%05.0%',pg_temp.kept(one);
end $$;

-- Deleting.
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000d1';
 two uuid := '00000000-0000-4000-8000-0000000000d2';
 others text := pg_temp.kept(two);
 later integer;
begin
 assert others<>'';
 perform pg_temp.ask(one,'public.action_diary_forget()');
 assert pg_temp.kept(one)='' and pg_temp.kept(two)=others;
 -- Another device still had these lines. What was done after the deletion is new, and stays.
 later:=extract(epoch from clock_timestamp())::int-1767225600+60;
 assert pg_temp.save(one,pg_temp.pack(1,0,9,'old'),pg_temp.pack(60,0,1,'new',false,later))='forgotten';
 assert pg_temp.kept(one)='60.0=1:new',pg_temp.kept(one);
 assert pg_temp.save(one,pg_temp.pack(60,0,2,'more',false,later))='on' and pg_temp.kept(one)='60.0=2:more';
 -- It can be deleted while it is off, and stays off.
 perform pg_temp.ask(one,'public.action_diary_choose(false)'),pg_temp.ask(one,'public.action_diary_forget()');
 assert pg_temp.kept(one)='' and pg_temp.ask(one,'public.action_diary_state()')::jsonb->>'state'='off';
 perform pg_temp.ask(one,'public.action_diary_choose(true)');
end $$;

-- With a vault, nothing readable gets in.
do $$
declare
 two uuid := '00000000-0000-4000-8000-0000000000d2';
 a jsonb := jsonb_build_array(jsonb_build_array(pg_temp.visit(1),0));
 r text;
begin
 assert pg_temp.kept(two) like '01.0=1:mine %',pg_temp.kept(two);
 r:=pg_temp.ask(two,format('public.enable_workspace_vault(%L,%L,%L,%L)',two,'{"__e2ee_keyring":1,"kid":"x","passphrase":{},"recovery":{}}','{}','{}'));
 assert exists(select from public.playground_kv where user_id=two and key='e2ee_keyring_v1'),r;
 r:=pg_temp.save(two,pg_temp.pack(70,0,1,'s',true),pg_temp.pack(71,0,1)); assert r='vault',r;
 assert pg_temp.kept(two) not like '%70.0%';
 assert pg_temp.save(two,pg_temp.pack(70,0,1,'s',true))='on';
 -- What was saved before is swapped for the same lines, encrypted.
 assert pg_temp.ask(two,format('public.action_diary_tidy(%L,%L)',a,pg_temp.pack(72,0,1)))='changed';
 assert pg_temp.ask(two,format('public.action_diary_tidy(%L,%L)',a,pg_temp.pack(72,0,1,'t',true)))='done';
 assert pg_temp.kept(two) not like '%mine%' and pg_temp.kept(two) like '%72.0=1:t*%',pg_temp.kept(two);
end $$;

-- The diary goes with the account.
delete from auth.users where email like 'diary-%@example.com';
do $$ begin
 assert not exists(select from account_private.diary_packs) and not exists(select from account_private.diary_people);
end $$;
rollback;
