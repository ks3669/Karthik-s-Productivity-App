-- Only after an app version without smart search on our server is live again. This deletes
-- everyone's answer and codes. Notes and reminders are not touched. To stop smart search for
-- a while, run this instead and leave everything in place:
--   update account_private.search_rules set open=false;
begin;
drop trigger if exists forget_search_codes on public.playground_kv;
drop function if exists account_private.forget_search_codes();
drop function if exists public.smart_search_state();
drop function if exists public.smart_search_choose(boolean);
drop function if exists public.smart_search_spend(integer,integer,boolean);
drop function if exists public.smart_search_codes(text,jsonb);
drop function if exists public.smart_search_save(text,jsonb);
drop function if exists account_private.search_state(uuid);
drop table if exists account_private.search_codes;
drop table if exists account_private.search_people;
drop table if exists account_private.search_days;
drop table if exists account_private.search_rules;
notify pgrst, 'reload schema';
commit;
