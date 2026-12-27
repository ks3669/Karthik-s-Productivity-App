-- Apply in the Supabase SQL Editor before releasing instant updates between devices.
-- Needs schema.sql. Safe to run again. It adds one function, one trigger and one access rule, and
-- changes no existing data. An app that does not know of it ignores it.
begin;
create schema if not exists account_private;
revoke all on schema account_private from public,anon,authenticated;

-- After each save, the open devices of the same person hear that there is something new: the name
-- of the row, its new version and about how big it is. Never what is in it.
create or replace function account_private.tell_devices() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform realtime.send(
    jsonb_build_object('key',new.key,'version',new.updated_at,'size',pg_column_size(new.value)),
    'saved','account:'||new.user_id,true);
  return null;
exception when others then
  -- A save counts more than the news about it. Without the news, devices look once a minute.
  raise warning 'tell_devices: %',sqlerrm;
  return null;
end $$;
revoke all on function account_private.tell_devices() from public,anon,authenticated;

drop trigger if exists tell_devices on public.playground_kv;
create trigger tell_devices after insert or update on public.playground_kv
  for each row execute function account_private.tell_devices();

-- Supabase asks this rule when a device wants to listen: only to the channel of its own account.
-- There is no rule for sending, so no device can send anything itself.
drop policy if exists "Hear of my other devices" on realtime.messages;
create policy "Hear of my other devices" on realtime.messages for select to authenticated
  using (extension='broadcast' and (select realtime.topic())='account:'||(select auth.uid())::text);
commit;
