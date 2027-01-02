-- Only after an app version without the look at price pages is live again. Until then every press
-- ends with "The check did not get through." This deletes the number of looks for each day and the
-- limit. Nothing else is touched. To stop the price check for a while, run this instead and leave
-- everything in place:
--   update account_private.price_check_rules set a_day=0;
begin;
drop function if exists public.price_check_take();
drop table if exists account_private.price_check_days;
drop table if exists account_private.price_check_rules;
notify pgrst, 'reload schema';
commit;
