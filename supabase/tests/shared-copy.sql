-- Continues in the database upgraded by shared-copy-upgrade.sql.
create function share(n text) returns uuid language sql as $$ select id from made where name=n $$;
create function doc_of(n text) returns uuid language sql as $$ select document_id from contributions.shares where id=share(n) $$;
create function rev(n text) returns bigint language sql as $$ select d.revision from contributions.documents d where d.id=doc_of(n) $$;
grant execute on all functions in schema public to authenticated;
do $$ begin
 assert not has_schema_privilege('authenticated','contributions','usage');
 assert not has_table_privilege('authenticated','contributions.documents','SELECT, INSERT, UPDATE, DELETE');
 assert (select relrowsecurity from pg_class where oid='contributions.documents'::regclass);
 assert not has_function_privilege('anon','public.contribution(text,jsonb)','execute');
end $$;

-- Combining four copies, two of which differ and one held twice by Ann.
do $$
declare req jsonb; before_ben bigint; r jsonb; copies jsonb; c jsonb;
begin
 assert rev('ann')=rev('ben'),'this test needs two copies at the same revision';
 before_ben:=rev('ben');
 req:=jsonb_build_object('document',doc_of('ann'),'revision',rev('ann'),'source','note-trip','others',
   jsonb_build_object(doc_of('ben'),rev('ben'),doc_of('cat'),rev('cat'),doc_of('ann-again'),rev('ann-again')));
 assert denied('ann','combine',req,'unavailable');
 assert denied('out','combine',req,'unavailable');
 assert denied('owner','combine',req||'{"others":{}}','invalid_document');
 assert denied('owner','combine',req||jsonb_build_object('others',jsonb_build_object(doc_of('ann'),3)),'invalid_document');
 assert denied('owner','combine',req||'{"revision":1}','changed_copy');
 perform act('ben','document',ref(share('ben'))||jsonb_build_object('revision',before_ben,'lines','[1,2,3,4,"Late"]'::jsonb));
 assert denied('owner','combine',req,'changed_copy');
 perform act('ben','document',ref(share('ben'))||jsonb_build_object('revision',before_ben+1,'lines','[1,2,3,4]'::jsonb));
 -- A role change after the review counts too.
 req:=jsonb_set(req,array['others',doc_of('ben')::text],to_jsonb(rev('ben')));
 perform act('owner','permission',ref(share('ben'))||'{"access":"read"}');
 assert denied('owner','combine',req,'changed_copy');
 perform act('owner','permission',ref(share('ben'))||'{"access":"write"}');
 req:=jsonb_set(req,array['others',doc_of('ben')::text],to_jsonb(rev('ben')));
 before_ben:=rev('ben');
 assert act('owner','combine',req)='true';
 assert rev('ann')>before_ben,'an old tab could match the combined revision';

 assert (select count(distinct document_id) from contributions.shares where id in (share('ann'),share('ben'),share('cat')))=1;
 assert not exists(select from contributions.shares where id=share('ann-again')),'Ann kept two places';
 assert (select mode from contributions.shares where id=share('ann'))='read','the lower access was not kept';
 assert (select state from contributions.shares where id=share('cat'))='pending','a pending person was let in';
 assert denied('cat','open',ref(share('cat')),'unavailable');
 assert body('owner',share('ann'))='Start|Ann was here|End' and body('ben',share('ben'))='Start|Ann was here|End';
 assert act('ben','count')='1';

 -- A tab still holding Ben's old copy cannot write its line numbers into this text.
 r:=act('ben','document',ref(share('ben'))||jsonb_build_object('revision',before_ben,'lines','["x",2]'::jsonb));
 assert r->>'saved'='false' and r->>'partial'='false' and jsonb_array_length(r->'lines')=3;
 assert body('ben',share('ben'))='Start|Ann was here|End';

 -- Nothing written is lost, and each guest reaches only the copy they had.
 copies:=act('owner','previous',ref(share('ben')));
 assert jsonb_array_length(copies)=3;
 assert exists(select from jsonb_array_elements(copies) x where
   act('owner','previous',ref(share('ben'))||jsonb_build_object('copy',x->>'id'))='["Start","Middle","End","Ben added this"]');
 assert jsonb_array_length(act('ben','previous',ref(share('ben'))))=1;
 assert act('ben','previous',ref(share('ben')))::text not like '%ann%';
 c:=ref(share('ann'))||jsonb_build_object('copy',act('ben','previous',ref(share('ben')))->0->>'id');
 assert denied('ann','previous',c,'unavailable');
 assert denied('out','previous',c,'unavailable');
 assert denied('cat','previous',c||ref(share('cat')),'unavailable');
 assert denied('ben','delete_previous',c||ref(share('ben')),'unavailable');
 -- An unrelated text cannot be read through this action.
 assert denied('ann','previous',ref(share('ann'))||jsonb_build_object('copy',doc_of('big')),'unavailable');
 assert denied('ann','previous',ref(share('ann'))||jsonb_build_object('copy',doc_of('ann')),'unavailable');
 assert act('ben','open',ref(share('ben')))->>'earlier'='1' and act('owner','open',ref(share('ben')))->>'earlier'='3';
end $$;

-- Names, roles and the private original.
do $$
declare r jsonb; p jsonb; peer text;
begin
 perform act('cat','accept',ref(share('cat'))||'{"names":true}');
 r:=act('ben','open',ref(share('ben'))||'{"known":[]}');
 assert jsonb_array_length(r->'people')=4 and r->>'told'='false';
 assert r->'people'->0->>'name'='owner' and r->'people'->0->>'role'='owner';
 -- Ann has not been told yet. Cat accepted in the new app.
 select x into p from jsonb_array_elements(r->'people') x where x->>'key'=share('ann')::text;
 assert p->>'name' is null and not p ? 'avatar';
 select x into p from jsonb_array_elements(r->'people') x where x->>'key'=share('cat')::text;
 assert p->>'name'='cat' and p->>'avatar'='12';
 select x into p from jsonb_array_elements(act('ben','open',ref(share('ben'))||jsonb_build_object('known',jsonb_build_array(share('cat'))))->'people') x
   where x->>'key'=share('cat')::text;
 assert p->>'name'='cat' and not p ? 'avatar','a known picture was sent again';
 foreach peer in array array['ann','ben','cat'] loop
   r:=jsonb_build_array(act(peer,'open',ref(share(peer))),act(peer,'open',ref(share(peer))||'{"known":[]}'),act(peer,'library'),act(peer,'inbox'));
   assert r::text not like '%PRIVATE ORIGINAL%' and r::text not like '%note-trip%' and r::text not like '%@example.com%',peer||' saw something private';
   -- Another guest's account id is never sent.
   assert not exists(select from auth.users where raw_user_meta_data->>'username' in ('ann','ben','cat')
     and raw_user_meta_data->>'username'<>peer and r::text like '%'||id||'%'),peer||' saw an account id';
 end loop;
 assert act('owner','library')::text like '%note-trip%' and act('owner','inbox')::text like '%note-trip%';
 assert act('ann','names',ref(share('ann')))='true';
 assert denied('owner','names',ref(share('ann')),'unavailable');
 assert denied('out','names',ref(share('ann')),'unavailable');
 select x into p from jsonb_array_elements(act('ben','open',ref(share('ben')))->'people') x where x->>'key'=share('ann')::text;
 assert p->>'name'='ann';
end $$;

-- Three people in one text, each with their own role.
do $$
declare r jsonb; since bigint; a text; w text;
begin
 since:=rev('ben');
 assert act('ben','document',ref(share('ben'))||jsonb_build_object('revision',since,'lines','[1,2,3,"From Ben"]'::jsonb))->>'saved'='true';
 assert body('owner',share('cat')) like '%From Ben' and body('cat',share('cat')) like '%From Ben' and body('ann',share('ann')) like '%From Ben';
 r:=act('ann','open',ref(share('ann'))||jsonb_build_object('revision',since));
 assert r->>'partial'='true' and jsonb_array_length(r->'lines')=1 and r->'lines'->0->>'by'=share('ben')::text;
 assert denied('ann','document',ref(share('ann')),'read_only');
 assert denied('cat','document',ref(share('cat')),'read_only');
 -- Using someone else's place never works.
 foreach a in array array['open','document','accept','leave','revoke','permission','delete','delete_all','previous','seen','names'] loop
   foreach w in array array['ann','cat','out'] loop
     assert denied(w,a,ref(share('ben')),'unavailable');
   end loop;
 end loop;
 assert denied('ben','delete',ref(share('ben')),'unavailable');
 assert denied('ben','delete_all',ref(share('ben')),'unavailable');
 assert denied('ben','revoke',ref(share('ben')),'unavailable');
 -- Changing or ending one person's access leaves the others alone.
 perform act('owner','permission',ref(share('cat'))||'{"access":"write"}');
 assert act('cat','document',ref(share('cat'))||jsonb_build_object('revision',rev('cat'),'lines','[1,2,3,4,"From Cat"]'::jsonb))->>'saved'='true';
 perform act('owner','revoke',ref(share('ben')));
 assert denied('ben','open',ref(share('ben')),'unavailable');
 assert denied('ben','previous',ref(share('ben')),'unavailable');
 assert denied('ben','document',ref(share('ben')),'unavailable');
 assert body('cat',share('cat')) like '%From Ben|From Cat';
 assert (select x->>'by' from jsonb_array_elements(act('cat','open',ref(share('cat')))->'lines') x where x->>'body'='From Ben') is null;
 -- The older app's "Delete shared version" on a removed person must keep the text for others.
 perform act('owner','delete',ref(share('ben')));
 assert body('cat',share('cat')) like '%From Cat';
end $$;

-- New invitations join the one shared text.
do $$
declare d uuid:=doc_of('ann'); s uuid; r jsonb; again jsonb;
begin
 update contributions.members set sent=0;
 assert denied('owner','invite',jsonb_build_object('recipient',(select id from auth.users where email='ben@example.com'),'email','ben@example.com',
   'title','Trip','lines','["PRIVATE EDIT"]'::jsonb,'access','read','source','note-trip'),'already_shared');
 s:=invite('owner','ben','Ignored','["PRIVATE EDIT"]','read',jsonb_build_object('document',d));
 update made set id=s where name='ben';
 assert body('owner',s) not like '%PRIVATE EDIT%';
 r:=act('ben','inbox')->'items'->0;
 assert r->>'title'='Trip' and r->>'people'='3' and r::text not like '%cat%' and r::text not like '%ann%';
 again:=jsonb_build_object('recipient',(select id from auth.users where email='ben@example.com'),'email','ben@example.com','access','write','document',d);
 assert denied('owner','invite',again,'already_invited');
 assert denied('ann','invite',again,'unavailable');
 assert denied('out','invite',again,'unavailable');
 perform act('ben','decline',ref(s));
 assert act('owner','invite',again)=to_jsonb(s),'a returning person should reuse their place';
 perform act('ben','accept',ref(s));
 assert body('ben',s)=body('owner',share('ann'));
 assert act('ben','previous',ref(s))='[]','a returning person regained an earlier copy';
 perform act('ben','leave',ref(s));
 assert denied('ben','open',ref(s),'unavailable');
 perform act('owner','invite',again);
 perform act('ben','accept',ref(s));

 -- At most twenty people including the owner.
 insert into auth.users select gen_random_uuid(),now(),jsonb_build_object('username','extra'||i),'extra'||i||'@example.com' from generate_series(1,16) i;
 insert into contributions.shares(owner_id,guest_id,document_id,mode,state)
   select (select id from auth.users where email='owner@example.com'),id,d,'read','accepted' from auth.users where email like 'extra%';
 assert denied('owner','invite',jsonb_build_object('recipient',(select id from auth.users where email='out@example.com'),'email','out@example.com','access','read','document',d),'people_limit');
 r:=act('ann','open',ref(share('ann'))||'{"known":[]}');
 assert jsonb_array_length(r->'people')=20;
 assert (select count(*) from jsonb_array_elements(r->'people') x where x ? 'avatar')<=8;
 delete from auth.users where email like 'extra%';
 assert body('ann',share('ann')) is not null,'deleting some accounts removed the shared text';
end $$;

-- The chosen text survives when its only person moves to another place.
do $$
declare a uuid; b uuid; da uuid; db uuid;
begin
 update contributions.members set sent=0;
 a:=invite('owner','out','Pair','["Keep me"]','read');
 b:=invite('owner','out','Pair','["Other"]','write');
 perform act('out','decline',ref(a)); perform act('out','accept',ref(b));
 select document_id into da from contributions.shares where id=a;
 select document_id into db from contributions.shares where id=b;
 perform act('owner','combine',jsonb_build_object('document',da,'revision',(select revision from contributions.documents where id=da),
   'others',jsonb_build_object(db,(select revision from contributions.documents where id=db))));
 assert body('out',b)='Keep me';
 assert (select mode from contributions.shares where id=b)='write';
 -- Deleting an earlier copy, then the shared text for everyone.
 perform act('owner','delete_previous',ref(b)||jsonb_build_object('copy',db));
 assert act('out','previous',ref(b))='[]';
 perform act('owner','delete_all',ref(b));
 assert denied('out','open',ref(b),'unavailable');
 assert not exists(select from contributions.lines where document_id in (da,db));
end $$;

-- A copy everyone left does not force its old text on the next person, and a
-- removed guest never learns the title it was combined into.
do $$
declare a uuid; b uuid; c uuid; da uuid; dc uuid; r jsonb;
begin
 update contributions.members set sent=0;
 a:=invite('owner','ben','Old title','["Old"]','read','{"source":"note-fresh"}');
 assert denied('owner','invite',jsonb_build_object('recipient',(select id from auth.users where email='cat@example.com'),
   'email','cat@example.com','title','x','lines','["New"]'::jsonb,'access','read','source','note-fresh'),'already_shared');
 perform act('ben','accept',ref(a));
 perform act('owner','revoke',ref(a));
 c:=invite('owner','cat','SECRET TITLE','["New"]','read','{"source":"note-fresh"}');
 assert body('owner',c)='New';
 select x into r from jsonb_array_elements(act('ben','inbox')->'items') x where x->>'id'=a::text;
 assert r->>'title'='Old title' and r->>'people' is null;
 select document_id into da from contributions.shares where id=a;
 select document_id into dc from contributions.shares where id=c;
 perform act('owner','combine',jsonb_build_object('document',dc,'revision',(select revision from contributions.documents where id=dc),
   'others',jsonb_build_object(da,(select revision from contributions.documents where id=da))));
 assert act('ben','inbox')::text not like '%SECRET%','a removed guest saw another title';
 perform act('owner','delete_all',ref(c));
end $$;

-- Undo refuses once people are together.
\set ON_ERROR_STOP off
\ir ../rollback/undo-one-shared-copy.sql
rollback;
\set ON_ERROR_STOP on
do $$ begin assert to_regclass('contributions.documents') is not null; end $$;
