-- Review before applying to an existing workspace with schema.sql installed.
-- All statements roll back together if the expected function or table is absent.
begin;
alter table public.playground_kv enable row level security;
revoke all on table public.playground_kv from public, anon, authenticated;
grant select, insert, update, delete on table public.playground_kv to authenticated;
alter function public.set_playground_kv_updated_at() set search_path = '';
revoke all on function public.set_playground_kv_updated_at() from public, anon, authenticated;
commit;
