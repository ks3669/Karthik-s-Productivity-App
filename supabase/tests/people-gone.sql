-- Accounts that are deleted or blocked. Continues in the shared_copy database.
create function person(n text) returns uuid language sql as $$ select id from auth.users where email=n||'@example.com' $$;
create function add_people(variadic names text[]) returns void language sql as $$
 insert into auth.users select gen_random_uuid(),now(),jsonb_build_object('username',n),n||'@example.com' from unnest(names) n $$;
create function notices(who text) returns jsonb language sql as $$ select act(who,'inbox','{"notices":true}')->'notices' $$;
create function badge(who text) returns int language sql as $$ select act(who,'count','{"notices":true}')::int $$;
create function doc_at(share uuid) returns uuid language sql as $$ select document_id from contributions.shares where id=share $$;
select add_people('ada','bo','cy','di','eve');

do $$ begin
 assert (select relrowsecurity from pg_class where oid='contributions.notices'::regclass);
 assert not has_table_privilege('authenticated','contributions.notices','SELECT, INSERT, UPDATE, DELETE');
 assert not has_function_privilege('authenticated','contributions.release_person(uuid,text,text)','execute');
 assert not has_function_privilege('anon','contributions.release_person(uuid,text,text)','execute');
end $$;

-- Two guests. One is blocked, then the last one is deleted.
do $$
declare b uuid; c uuid; d uuid; r jsonb; n jsonb; since bigint;
begin
 b:=invite('ada','bo','Plan','["One","Two"]','write','{"source":"note-plan"}');
 d:=doc_at(b);
 c:=invite('ada','cy','x','["x"]','read',jsonb_build_object('document',d));
 perform act('bo','accept',ref(b)); perform act('cy','accept',ref(c));
 perform act('ada','seen',ref(b)); perform act('ada','seen',ref(c));
 perform act('bo','document',ref(b)||jsonb_build_object('revision',(select revision from contributions.documents where id=d),'lines','[1,2,"From Bo"]'::jsonb));
 since:=(select revision from contributions.documents where id=d);
 assert badge('ada')=0 and notices('ada')='[]';

 update auth.users set banned_until=now()+interval '1 day' where id=person('bo');
 assert badge('ada')=1 and act('ada','count')='0' and not act('ada','inbox') ? 'notices','an older app got a badge it cannot clear';
 n:=notices('ada')->0;
 assert n->>'name'='bo' and n->>'reason'='blocked' and n->>'others'='1' and n->>'last'='false' and n->>'source'='note-plan' and n->>'share'=b::text;
 assert denied('bo','open',ref(b),'verified_account_required');
 -- An open tab hears about it, and the other guest carries on without them.
 r:=act('cy','open',ref(c)||jsonb_build_object('revision',since));
 assert r->>'unchanged' is null and jsonb_array_length(r->'people')=2 and r::text not like '%bo%';
 assert body('cy',c)='One|Two|From Bo';
 -- Extending the block does not tell the owner twice.
 update auth.users set banned_until=now()+interval '9 days' where id=person('bo');
 assert badge('ada')=1;
 -- Nobody else can see, read or clear the notice.
 assert notices('cy')='[]' and notices('out')='[]' and badge('cy')=act('cy','count')::int and badge('out')=act('out','count')::int;
 assert denied('cy','notice_text',ref((n->>'id')::uuid),'unavailable');
 perform act('cy','notice_done',jsonb_build_object('ids',jsonb_build_array(n->>'id')));
 assert badge('ada')=1,'someone else cleared the notice';
 perform act('ada','notice_done',jsonb_build_object('ids',jsonb_build_array(n->>'id')));
 assert badge('ada')=0 and body('ada',c)='One|Two|From Bo','reading a notice ended a note others use';

 -- A lifted block gives nothing back by itself.
 update auth.users set banned_until=null where id=person('bo');
 assert denied('bo','open',ref(b),'unavailable') and badge('ada')=0;

 delete from auth.users where id=person('cy');
 n:=notices('ada')->0;
 assert n->>'name'='cy' and n->>'reason'='deleted' and n->>'others'='0' and n->>'last'='true' and n->>'edited'='true';
 assert act('ada','library')->'items'='[]','the note still looks shared';
 assert act('ada','notice_text',ref((n->>'id')::uuid))='["One","Two","From Bo"]','the last person took the text with them';
 assert denied('bo','notice_text',ref((n->>'id')::uuid),'unavailable');
 -- The note can be shared afresh while the notice is unread.
 b:=invite('ada','bo','Plan','["Fresh"]','read','{"source":"note-plan"}');
 assert body('ada',b)='Fresh' and doc_at(b)<>d;
 perform act('ada','notice_done',jsonb_build_object('ids',jsonb_build_array(n->>'id')));
 assert not exists(select from contributions.documents where id=d) and not exists(select from contributions.lines where document_id=d);
 assert notices('ada')='[]' and body('ada',b)='Fresh';
 perform act('ada','delete_all',ref(b));
end $$;

-- An invitation nobody answered, a soft delete, and places that had already ended.
do $$
declare p uuid; ended uuid; s uuid; n jsonb;
begin
 update contributions.members set sent=0;
 p:=invite('ada','di','Waiting','["w"]','read');
 ended:=invite('ada','di','Ended','["e"]','read');
 perform act('di','accept',ref(ended)); perform act('ada','revoke',ref(ended));
 update auth.users set deleted_at=now() where id=person('di');
 assert jsonb_array_length(notices('ada'))=1,'told about a place that had already ended';
 n:=notices('ada')->0;
 assert n->>'title'='Waiting' and n->>'name'='di' and n->>'reason'='deleted' and n->>'edited'='false';
 assert exists(select from contributions.shares where id=ended);
 delete from auth.users where id=person('di');
 assert jsonb_array_length(notices('ada'))=1,'a later hard delete told the owner again';
 perform act('ada','notice_done',jsonb_build_object('ids',jsonb_build_array(n->>'id')));

 -- An ordinary profile change or an expired block does nothing.
 s:=invite('ada','eve','Calm','["c"]','read');
 update auth.users set banned_until=now()-interval '1 day' where id=person('eve');
 update auth.users set raw_user_meta_data=raw_user_meta_data||'{"x":1}' where id=person('eve');
 assert notices('ada')='[]' and (select state from contributions.shares where id=s)='pending';
 perform act('ada','delete_all',ref(s));
end $$;

-- A notice follows its text into a combined copy, and the kept copies stay private.
do $$
declare a uuid; b uuid; c uuid; da uuid; dc uuid; n jsonb;
begin
 perform add_people('fay');
 update contributions.members set sent=0;
 a:=invite('ada','fay','Mix','["A"]','read'); b:=invite('ada','bo','x','["x"]','read',jsonb_build_object('document',doc_at(a)));
 c:=invite('ada','eve','Mix','["C"]','read');
 perform act('fay','accept',ref(a)); perform act('bo','accept',ref(b)); perform act('eve','accept',ref(c));
 da:=doc_at(a); dc:=doc_at(c);
 update auth.users set banned_until='infinity' where id=person('fay');
 perform act('ada','combine',jsonb_build_object('document',dc,'revision',(select revision from contributions.documents where id=dc),
   'others',jsonb_build_object(da,(select revision from contributions.documents where id=da))));
 n:=notices('ada')->0;
 assert n->>'doc'=dc::text and n->>'others'='2' and n->>'earlier'='1';
 -- Someone listed as a reader of an earlier copy is taken off it.
 update auth.users set banned_until='infinity' where id=person('bo');
 assert not exists(select from contributions.documents where person('bo')=any(readers));
 perform act('ada','delete_all',ref(c));
 assert notices('ada')='[]','a notice outlived the note it was about';
end $$;

-- An owner and their guest removed together, in either order and in one statement.
do $$
declare i int; s uuid;
begin
 for i in 1..2 loop
   perform add_people('own'||i,'gst'||i);
   s:=invite('own'||i,'gst'||i,'Both','["b"]','read');
   perform invite('gst'||i,'own'||i,'Back','["b"]','read');
   delete from auth.users where email in ('own'||i||'@example.com','gst'||i||'@example.com');
 end loop;
 perform add_people('own3','gst3');
 perform invite('own3','gst3','Both','["b"]','read');
 delete from auth.users where email='own3@example.com';
 delete from auth.users where email='gst3@example.com';
 assert not exists(select from contributions.documents where title in ('Both','Back'));
 assert not exists(select from contributions.notices where name like 'own%' or name like 'gst%');
end $$;

-- Installing it takes care of anyone blocked before, once, and never twice.
alter table auth.users disable trigger note_person_blocked;
select add_people('gil');
create table late as select invite('ada','gil','Before','["b"]','read') id;
update auth.users set banned_until='infinity' where id=person('gil');
alter table auth.users enable trigger note_person_blocked;
\o /dev/null
\ir ../contributions.sql
\ir ../contributions.sql
\o
do $$ begin
 assert jsonb_array_length(notices('ada'))=1 and notices('ada')->0->>'name'='gil';
 assert not exists(select from contributions.shares where id=(select id from late));
 perform act('ada','notice_done',jsonb_build_object('ids',jsonb_build_array(notices('ada')->0->>'id')));
 assert not exists(select from contributions.documents where title='Before');
end $$;
