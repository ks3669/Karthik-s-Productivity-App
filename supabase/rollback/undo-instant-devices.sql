-- Removes instant updates between devices. No note, reminder or setting is touched, and every app
-- version goes on working: devices look for news once a minute again, as before.
begin;
drop trigger if exists tell_devices on public.playground_kv;
drop function if exists account_private.tell_devices();
drop policy if exists "Hear of my other devices" on realtime.messages;
commit;
