-- Run this in Supabase Dashboard -> SQL Editor (safe to re-run anytime).
-- Creates the per-user key/value workspace store with Row-Level Security.

create table if not exists public.playground_kv (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.playground_kv enable row level security;

drop policy if exists "Users can view own playground data" on public.playground_kv;
create policy "Users can view own playground data"
  on public.playground_kv
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own playground data" on public.playground_kv;
create policy "Users can insert own playground data"
  on public.playground_kv
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own playground data" on public.playground_kv;
create policy "Users can update own playground data"
  on public.playground_kv
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own playground data" on public.playground_kv;
create policy "Users can delete own playground data"
  on public.playground_kv
  for delete
  using (auth.uid() = user_id);
