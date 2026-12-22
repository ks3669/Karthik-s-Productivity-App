-- Apply once before offering vault setup. No existing accounts are migrated here.
begin;
create or replace function public.vault_private_keys() returns text[]
language sql immutable security invoker set search_path = '' as $$
  select array['karthik_playground_notes_v1','karthik_playground_notes_trash_v1',
    'karthik_playground_reminders_v1','karthik_playground_reminders_trash_v1',
    'karthik_playground_email_review_v1','karthik_playground_pomodoro_v1',
    'karthik_playground_pomo_history_v1']
$$;

-- All writers (including older clients) serialize with setup for the same user.
create or replace function public.guard_vault_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := coalesce(new.user_id, old.user_id);
  k text := coalesce(new.key, old.key);
  kid text;
begin
  if tg_op = 'UPDATE' and (old.user_id,old.key) is distinct from (new.user_id,new.key) then
    raise exception 'Immutable workspace identity';
  end if;
  if k <> 'e2ee_keyring_v1' and not k = any(public.vault_private_keys()) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 38));
  if tg_op = 'DELETE' then
    -- Allow cascading account deletion.
    if pg_trigger_depth() = 1 and (k = 'e2ee_keyring_v1' or exists(
      select from public.playground_kv where user_id=uid and key='e2ee_keyring_v1'
    )) then raise exception 'Vault required'; end if;
    return old;
  end if;
  if k = 'e2ee_keyring_v1' then
    if tg_op = 'INSERT' and current_setting('app.vault_setup',true) is distinct from uid::text then
      raise exception 'Use vault setup';
    end if;
    if tg_op = 'UPDATE' and (old.value - 'passphrase') is distinct from (new.value - 'passphrase') then
      raise exception 'Cannot replace vault';
    end if;
    if (new.value @> '{"__e2ee_keyring":1}' and length(new.value->>'kid') > 0
        and jsonb_typeof(new.value->'passphrase') = 'object'
        and jsonb_typeof(new.value->'recovery') = 'object') is not true then
      raise exception 'Invalid vault';
    end if;
    return new;
  end if;
  select value->>'kid' into kid from public.playground_kv
    where user_id=uid and key='e2ee_keyring_v1';
  if kid is not null then
    if (new.value @> '{"__e2ee":1,"alg":"AES-GCM-256"}'
        and new.value->>'kid'=kid and new.value->>'comp' in ('none','gzip')
        and length(new.value->>'iv')>0 and length(new.value->>'ct')>0
        and new.value - array['__e2ee','alg','kid','comp','iv','ct'] = '{}'::jsonb) is not true then
      raise exception 'Encrypted workspace required. Refresh the app.';
    end if;
  elsif new.value @> '{"__e2ee":1}' then
    raise exception 'Missing vault';
  end if;
  return new;
end $$;
drop trigger if exists guard_vault_write on public.playground_kv;
create trigger guard_vault_write before insert or update or delete on public.playground_kv
  for each row execute function public.guard_vault_write();

-- The browser supplies timestamps and ciphertext, never a passphrase or raw key.
create or replace function public.enable_workspace_vault(account uuid, ring jsonb, versions jsonb, payloads jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  actual jsonb;
begin
  if account is null or account is distinct from auth.uid() then raise exception 'Wrong account'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 38));
  select coalesce(jsonb_object_agg(key,updated_at),'{}'::jsonb) into actual
    from public.playground_kv where user_id=account and key=any(public.vault_private_keys());
  if versions is distinct from actual or jsonb_typeof(payloads) is distinct from 'object'
    or not (payloads ?& array(select jsonb_object_keys(actual)))
    or exists(select from jsonb_object_keys(payloads) k where not k=any(public.vault_private_keys()))
  then raise exception 'Workspace changed. Sync and retry.'; end if;
  perform set_config('app.vault_setup', account::text, true);
  insert into public.playground_kv(user_id,key,value) values(account,'e2ee_keyring_v1',ring);
  insert into public.playground_kv(user_id,key,value)
    select account,key,value from jsonb_each(payloads)
    on conflict (user_id,key) do update set value=excluded.value;
end $$;
revoke all on function public.guard_vault_write() from public,anon,authenticated;
revoke all on function public.vault_private_keys(),public.enable_workspace_vault(uuid,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.vault_private_keys(),public.enable_workspace_vault(uuid,jsonb,jsonb,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
