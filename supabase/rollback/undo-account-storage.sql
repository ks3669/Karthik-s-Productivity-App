-- Only after the earlier app version is live again. This permanently deletes every device
-- key, so changes that were saved in a browser but never uploaded can no longer be opened.
-- Keeping the table and function is harmless and is the safer choice.
begin;
drop function if exists public.account_device_key();
drop table if exists account_private.device_keys;
drop schema if exists account_private;
notify pgrst, 'reload schema';
commit;
