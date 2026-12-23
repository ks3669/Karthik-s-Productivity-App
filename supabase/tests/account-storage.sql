-- Called by run-contributions.sh. Disposable local database only.
\ir ../account-storage.sql
\ir ../account-storage.sql
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('00000000-0000-4000-8000-0000000000a1','key-one@example.com','{"username":"keyone"}'),
 ('00000000-0000-4000-8000-0000000000a2','key-two@example.com','{"username":"keytwo"}');
do $$
declare
 one uuid := '00000000-0000-4000-8000-0000000000a1';
 two uuid := '00000000-0000-4000-8000-0000000000a2';
 first text; again text; other text; reason text;
begin
 assert not has_function_privilege('anon','public.account_device_key()','EXECUTE');
 assert has_function_privilege('authenticated','public.account_device_key()','EXECUTE');
 assert not has_schema_privilege('authenticated','account_private','USAGE');
 assert not has_table_privilege('authenticated','account_private.device_keys','SELECT, INSERT, UPDATE, DELETE');
 perform set_config('test.uid',one::text,true);
 set local role authenticated;
 first := public.account_device_key();
 again := public.account_device_key();
 perform set_config('test.uid',two::text,true);
 other := public.account_device_key();
 begin
   perform key from account_private.device_keys;
   raise exception 'keys are readable';
 exception when insufficient_privilege then null; end;
 reset role;
 assert first = again and first <> other and octet_length(decode(first,'base64')) = 32;
 assert (select count(*) from account_private.device_keys where uid in (one,two)) = 2;

 -- A blocked account loses its key immediately, even with a token that still works.
 update auth.users set banned_until = now() + interval '1 day' where id = two;
 begin
   perform public.account_device_key();
   raise exception 'blocked account got a key';
 exception when others then get stacked diagnostics reason = message_text; end;
 assert reason = 'account_unavailable', reason;
 -- Lifting the block returns the same key, so unsent work can still be opened.
 update auth.users set banned_until = null where id = two;
 assert public.account_device_key() = other;

 -- Deleting the account deletes the key, and an old token cannot make a new one.
 delete from auth.users where id = two;
 assert not exists(select from account_private.device_keys where uid = two);
 begin
   perform public.account_device_key();
   raise exception 'deleted account got a key';
 exception when others then get stacked diagnostics reason = message_text; end;
 assert reason = 'account_unavailable', reason;
end $$;
rollback;
\echo 'Device keys: private, stable, blocked at once and deleted with the account.'
