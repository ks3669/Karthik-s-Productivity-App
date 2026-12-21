-- Run this in Supabase Dashboard -> SQL Editor (safe to re-run anytime).
-- Creates the per-user key/value workspace store with Row-Level Security & grants.

create table if not exists public.playground_kv (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Speeds up incremental delta pulls: WHERE user_id = $1 AND updated_at > $2
create index if not exists idx_playground_kv_user_updated
  on public.playground_kv (user_id, updated_at);

-- Stamp updated_at using Postgres's single server clock on every insert/upsert
-- so multi-device delta cursors never suffer from client clock skew.
create or replace function public.set_playground_kv_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists trg_playground_kv_updated_at on public.playground_kv;
create trigger trg_playground_kv_updated_at
  before insert or update on public.playground_kv
  for each row
  execute function public.set_playground_kv_updated_at();

grant usage on schema public to anon, authenticated;
revoke all on table public.playground_kv from public, anon, authenticated;
revoke all on function public.set_playground_kv_updated_at() from public, anon, authenticated;
grant select, insert, update, delete on table public.playground_kv to authenticated;

alter table public.playground_kv enable row level security;

drop policy if exists "Users can view own playground data" on public.playground_kv;
create policy "Users can view own playground data"
  on public.playground_kv
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own playground data" on public.playground_kv;
create policy "Users can insert own playground data"
  on public.playground_kv
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own playground data" on public.playground_kv;
create policy "Users can update own playground data"
  on public.playground_kv
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own playground data" on public.playground_kv;
create policy "Users can delete own playground data"
  on public.playground_kv
  for delete
  to authenticated
  using (auth.uid() = user_id);

notify pgrst, 'reload schema';
