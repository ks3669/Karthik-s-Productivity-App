-- Disposable local database ONLY. Fills the previous version with shared notes,
-- upgrades it, undoes the upgrade and upgrades again.
create schema auth;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,raw_user_meta_data jsonb,email text,deleted_at timestamptz,banned_until timestamptz);
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
\ir ../schema.sql
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid,now(),
 jsonb_build_object('username',n),n||'@example.com',null,null
 from unnest(array['owner','ann','ben','cat','out']) with ordinality x(n,i);
insert into public.playground_kv select id,'notes','"PRIVATE ORIGINAL"' from auth.users;
insert into public.playground_kv select id,'karthik_playground_avatar_v1','12' from auth.users;
\ir ../rollback/contributions-before.sql

-- Run one action as a named person.
create function act(who text,a text,b jsonb default '{}') returns jsonb language plpgsql as $$
begin
 perform set_config('test.uid',(select id::text from auth.users where raw_user_meta_data->>'username'=who),true);
 return public.contribution(a,b);
end $$;
create function denied(who text,a text,b jsonb,reason text) returns boolean language plpgsql as $$
begin
 perform act(who,a,b);
 raise warning '% % was allowed',who,a;
 return false;
exception when others then
 if sqlerrm<>reason then raise warning '% % failed with % instead of %',who,a,sqlerrm,reason; return false; end if;
 return true;
end $$;
create function invite(who text,guest text,title text,lines jsonb,access text,extra jsonb default '{}') returns uuid language sql as $$
 select (act(who,'invite',jsonb_build_object('recipient',id,'email',email,'title',title,'lines',lines,'access',access)||extra)#>>'{}')::uuid
 from auth.users where raw_user_meta_data->>'username'=guest $$;
create function ref(share uuid) returns jsonb language sql as $$ select jsonb_build_object('id',share) $$;
create function body(who text,share uuid) returns text language sql as $$
 select string_agg(l->>'body','|' order by n) from jsonb_array_elements(act(who,'open',ref(share))->'lines') with ordinality x(l,n) $$;

create table made(name text primary key,id uuid);
do $$
declare s uuid;
begin
 -- One note sent to three people. Ann and Ben's copies then change differently.
 insert into made values('ann',invite('owner','ann','Trip','["Start","Middle","End"]','write'));
 insert into made values('ben',invite('owner','ben','Trip','["Start","Middle","End"]','write'));
 insert into made values('cat',invite('owner','cat','Trip','["Start","Middle","End"]','read'));
 insert into made values('ann-again',invite('owner','ann','Trip','["Start"]','read'));
 insert into made values('declined',invite('owner','ben','Refused','["No"]','read'));
 insert into made values('revoked',invite('owner','cat','Ended','["Gone"]','write'));
 insert into made values('left',invite('owner','cat','Walked','["Bye"]','write'));
 insert into made values('big',invite('owner','ann','Big',(select jsonb_agg(repeat('é',120)) from generate_series(1,400)),'read'));
 perform act('ann','accept',ref((select id from made where name='ann')));
 perform act('ann','accept',ref((select id from made where name='ann-again')));
 perform act('ben','accept',ref((select id from made where name='ben')));
 perform act('ben','decline',ref((select id from made where name='declined')));
 perform act('cat','accept',ref((select id from made where name='revoked')));
 perform act('owner','revoke',ref((select id from made where name='revoked')));
 perform act('cat','accept',ref((select id from made where name='left')));
 perform act('cat','leave',ref((select id from made where name='left')));
 perform act('ann','document',ref((select id from made where name='ann'))||'{"revision":2,"lines":[1,"Ann was here",3]}');
 -- Same revision as Ann's copy, different text.
 perform act('ben','document',ref((select id from made where name='ben'))||'{"revision":2,"lines":[1,2,3,"Ben added this"]}');
end $$;

-- What every person sees through every request the older app makes.
create function older_app() returns table(who text,what text,answer jsonb) language plpgsql as $$
declare p text; m record; v jsonb;
begin
 foreach p in array array['owner','ann','ben','cat','out'] loop
   who:=p;
   foreach what in array array['count','library','inbox'] loop
     v:=act(p,what);
     if jsonb_typeof(v)='object' then
       v:=jsonb_set(v,'{items}',(select coalesce(jsonb_agg(i-'doc'-'people'-'source' order by i->>'id'),'[]') from jsonb_array_elements(v->'items') i));
     end if;
     answer:=v; return next;
   end loop;
   for m in select * from made order by name loop
     what:='open '||m.name;
     begin
       answer:=act(p,'open',ref(m.id))-'doc'-'people'-'told'-'earlier';
       answer:=jsonb_set(answer,'{lines}',(select jsonb_agg(l-'by') from jsonb_array_elements(answer->'lines') l));
     exception when others then answer:=to_jsonb(sqlerrm); end;
     return next;
   end loop;
 end loop;
end $$;
create table seen_before as select * from older_app();
create table lines_before as select share_id,ordinal,body,author,modified,version from contributions.lines;

-- A failure part way leaves the previous version untouched.
begin;
\set ON_ERROR_STOP off
alter table contributions.lines rename constraint lines_share_id_fkey to unexpected;
commit;
\o /dev/null
\ir ../contributions.sql
\o
rollback;
\set ON_ERROR_STOP on
do $$ begin
 assert to_regclass('contributions.documents') is null,'a failed upgrade left a table behind';
 assert not exists(select * from older_app() except select * from seen_before);
end $$;
alter table contributions.lines rename constraint unexpected to lines_share_id_fkey;

\ir ../contributions.sql
\ir ../contributions.sql
create procedure same_as_before() language plpgsql as $$ begin
 assert not exists(select * from older_app() except select * from seen_before),'the older app sees something new';
 assert not exists(select * from seen_before except select * from older_app()),'the older app lost something';
end $$;
call same_as_before();
do $$ begin
 assert not exists(select from lines_before b full join contributions.lines l on l.document_id=b.share_id and l.ordinal=b.ordinal
   where (l.body,l.author,l.modified,l.version) is distinct from (b.body,b.author,b.modified,b.version));
 assert (select count(*) from contributions.documents)=8 and (select count(*) from contributions.shares)=8;
end $$;

-- Undo restores the previous version exactly, including a share created since.
\ir ../rollback/undo-one-shared-copy.sql
\ir ../rollback/contributions-before.sql
call same_as_before();
\ir ../contributions.sql
call same_as_before();
insert into made values('new',invite('owner','cat','New','["Fresh"]','read','{"source":"note-new"}'));
\ir ../rollback/undo-one-shared-copy.sql
\ir ../rollback/contributions-before.sql
do $$ begin assert body('owner',(select id from made where name='new'))='Fresh'; end $$;
\ir ../contributions.sql
do $$ begin
 assert body('owner',(select id from made where name='new'))='Fresh';
 perform act('owner','delete',ref((select id from made where name='new')));
 delete from made where name='new';
 assert (select count(*) from contributions.documents)=8,'a text nobody can reach was kept';
end $$;
