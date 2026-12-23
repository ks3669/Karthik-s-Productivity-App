-- Apply in the Supabase SQL Editor before releasing private account storage.
-- Safe to run again. It adds one small table and one function, and changes no existing data.
begin;
create schema if not exists account_private;
revoke all on schema account_private from public,anon,authenticated;

-- Protects copies left in a browser. Deleting the account deletes the key, and
-- every encrypted copy on every device becomes unreadable.
create table if not exists account_private.device_keys(
 uid uuid primary key references auth.users(id) on delete cascade,
 key bytea not null check(octet_length(key)=32),
 created timestamptz not null default now()
);
alter table account_private.device_keys enable row level security;
revoke all on account_private.device_keys from public,anon,authenticated;

-- Returns only the caller's own key, and creates it on first use.
create or replace function public.account_device_key()
returns text language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 result text;
begin
 if me is null or not exists(select from auth.users where id=me and deleted_at is null
   and (banned_until is null or banned_until<=now())) then
   raise exception 'account_unavailable';
 end if;
 -- Three random ids carry 366 random bits, reduced to a 256-bit key.
 insert into account_private.device_keys(uid,key) values(me,
   sha256(uuid_send(gen_random_uuid())||uuid_send(gen_random_uuid())||uuid_send(gen_random_uuid())))
   on conflict(uid) do nothing;
 select encode(key,'base64') into result from account_private.device_keys where uid=me;
 return result;
end $$;
revoke all on function public.account_device_key() from public,anon,authenticated;
grant execute on function public.account_device_key() to authenticated;
notify pgrst, 'reload schema';
commit;
