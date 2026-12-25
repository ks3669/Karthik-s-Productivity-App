-- Only after an app version without the action diary is live again. This deletes everyone's diary for
-- good. Notes and reminders are not touched. To stop the diary for a while, run this instead and
-- leave everything in place:
--   update account_private.diary_rules set open=false;
begin;
drop function if exists public.action_diary_state();
drop function if exists public.action_diary_choose(boolean);
drop function if exists public.action_diary_save(jsonb);
drop function if exists public.action_diary_list();
drop function if exists public.action_diary_read(jsonb);
drop function if exists public.action_diary_tidy(jsonb,jsonb);
drop function if exists public.action_diary_forget();
drop function if exists account_private.diary_state(uuid);
drop table if exists account_private.diary_packs;
drop table if exists account_private.diary_people;
drop table if exists account_private.diary_rules;
notify pgrst, 'reload schema';
commit;
