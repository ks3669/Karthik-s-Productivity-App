-- Called by run-price-check.sh. Disposable local database only.
\ir ../price-check.sql
update account_private.price_check_rules set a_day=7;
\ir ../price-check.sql
do $$ begin
 assert (select count(*)=1 and min(a_day)=7 from account_private.price_check_rules),'running the file again changed the number';
end $$;
update account_private.price_check_rules set a_day=default;
begin;
-- The answer of a statement, or the reason it was refused, as the role the website uses.
create function pg_temp.ask(who text,what text) returns text language plpgsql as $$
declare answer text;
begin
 begin
   execute format('set local role %I',who);
   execute what into answer;
 exception when others then answer:=sqlstate; end;
 reset role;
 return coalesce(answer,'nothing');
end $$;
create function pg_temp.take() returns text language sql as $$ select pg_temp.ask('anon','select public.price_check_take()') $$;
create function pg_temp.kept() returns text language sql as $$
 select coalesce(string_agg((day-(now() at time zone 'utc')::date)||':'||looks,' ' order by day),'') from account_private.price_check_days $$;

-- Who may do what. 42501 is "permission denied".
do $$
declare
 who text;
 what text;
begin
 assert (select a_day=30 from account_private.price_check_rules);
 assert (select prosecdef and proconfig='{"search_path=\"\""}' and pronargs=0 and prorettype='text'::regtype
   from pg_proc where oid='public.price_check_take()'::regprocedure);
 assert (select count(*)=1 from pg_proc where proname='price_check_take'),'there is a second one with the same name';
 assert pg_temp.ask('anon','select public.price_check_take()')='on';
 assert pg_temp.ask('authenticated','select public.price_check_take()')='42501';
 assert pg_temp.kept()='0:1',pg_temp.kept();
 for who in select unnest(array['anon','authenticated']) loop
   for what in select unnest(array['select count(*)::text from account_private.price_check_rules','select count(*)::text from account_private.price_check_days',
     'update account_private.price_check_rules set a_day=600','update account_private.price_check_days set looks=0',
     'insert into account_private.price_check_days values(''2027-01-01'',0)','delete from account_private.price_check_days',
     'delete from account_private.price_check_rules','truncate account_private.price_check_days']) loop
     assert pg_temp.ask(who,what)='42501',who||': '||what;
   end loop;
   -- Closed by themselves too, not only by the schema around them.
   foreach what in array array['price_check_rules','price_check_days'] loop
     assert not has_table_privilege(who,'account_private.'||what,'select, insert, update, delete, truncate, references, trigger'),who||': '||what;
     assert (select relrowsecurity from pg_class where oid=('account_private.'||what)::regclass),what;
   end loop;
 end loop;
 assert pg_temp.kept()='0:1',pg_temp.kept();
end $$;

-- The number for one day.
do $$
declare
 today date := (now() at time zone 'utc')::date;
 place text;
begin
 delete from account_private.price_check_days;
 for i in 1..30 loop assert pg_temp.take()='on',i::text; end loop;
 assert pg_temp.take()='resting' and pg_temp.take()='resting';
 assert pg_temp.kept()='0:30',pg_temp.kept();

 -- One line changes it, also in the middle of a day.
 update account_private.price_check_rules set a_day=32;
 assert pg_temp.take()='on' and pg_temp.take()='on' and pg_temp.take()='resting';
 update account_private.price_check_rules set a_day=5;
 assert pg_temp.take()='resting' and pg_temp.kept()='0:32';

 -- 0 is off, also on a day with no look yet, and nothing is counted then.
 update account_private.price_check_rules set a_day=0;
 assert pg_temp.take()='closed' and pg_temp.kept()='0:32';
 delete from account_private.price_check_days;
 assert pg_temp.take()='closed' and pg_temp.kept()='';
 -- Without the row nobody knows the limit, so that is off too.
 delete from account_private.price_check_rules;
 assert pg_temp.take()='closed' and pg_temp.kept()='';
 insert into account_private.price_check_rules default values;
 update account_private.price_check_rules set a_day=1;
 assert pg_temp.take()='on' and pg_temp.take()='resting';

 -- Numbers that make no sense, and a second row, are refused.
 assert pg_temp.ask(session_user,'update account_private.price_check_rules set a_day=601')='23514';
 assert pg_temp.ask(session_user,'update account_private.price_check_rules set a_day=-1')='23514';
 assert pg_temp.ask(session_user,'update account_private.price_check_rules set a_day=null')='23502';
 assert pg_temp.ask(session_user,'insert into account_private.price_check_rules values(false,60)')='23514';
 assert pg_temp.ask(session_user,'insert into account_private.price_check_rules values(true,60)')='23505';

 -- A full day before does not count for the next one, and stays as it was.
 delete from account_private.price_check_days;
 insert into account_private.price_check_days values(today-1,1);
 assert pg_temp.take()='on' and pg_temp.take()='resting';
 assert pg_temp.kept()='-1:1 0:1',pg_temp.kept();

 -- Old days are cleared away by the next look. 60 days stay.
 delete from account_private.price_check_days;
 insert into account_private.price_check_days values(today-400,3),(today-61,3),(today-60,3);
 assert pg_temp.take()='on';
 assert pg_temp.kept()='-60:3 0:1',pg_temp.kept();

 -- The day is the one in UTC, wherever the database thinks it is. At every moment it is already
 -- tomorrow in the first place or still yesterday in the second one.
 foreach place in array array['Pacific/Kiritimati','Etc/GMT+12'] loop
   delete from account_private.price_check_days;
   perform set_config('timezone',place,true);
   assert pg_temp.take()='on' and pg_temp.kept()='0:1',place||' '||pg_temp.kept();
 end loop;
end $$;
rollback;
\echo 'Price check: only our server may count, one number for each day, and nothing about the look is kept.'
