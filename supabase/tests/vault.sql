reset role;
\ir ../vault.sql
\ir ../vault.sql
grant usage on schema auth to authenticated;
select id as vault_uid from auth.users order by id limit 1 \gset
set role authenticated;
set test.uid=:'vault_uid';
do $$
declare
  uid uuid := auth.uid();
  notes text := 'karthik_playground_notes_v1';
  tasks text := 'karthik_playground_reminders_v1';
  ring jsonb := '{"__e2ee_keyring":1,"kid":"demo","passphrase":{},"recovery":{}}';
  envelope jsonb := '{"__e2ee":1,"kid":"demo","alg":"AES-GCM-256","comp":"none","iv":"demo","ct":"example"}';
  versions jsonb;
begin
  assert not has_function_privilege('anon','public.enable_workspace_vault(uuid,jsonb,jsonb,jsonb)','EXECUTE');
  insert into public.playground_kv(user_id,key,value) values(uid,notes,'[]'),(uid,tasks,'[]');
  select jsonb_object_agg(key,updated_at) into versions from public.playground_kv where key in (notes,tasks);
  begin
    perform public.enable_workspace_vault(gen_random_uuid(),ring,versions,'{}');
    assert false;
  exception when raise_exception then assert sqlerrm='Wrong account'; end;
  begin
    perform public.enable_workspace_vault(uid,ring,versions,jsonb_build_object(notes,envelope));
    assert false;
  exception when raise_exception then assert sqlerrm like 'Workspace changed%'; end;
  update public.playground_kv set value='[1]' where key=notes;
  begin
    perform public.enable_workspace_vault(uid,ring,versions,jsonb_build_object(notes,envelope,tasks,envelope));
    assert false;
  exception when raise_exception then assert sqlerrm like 'Workspace changed%'; end;
  select jsonb_object_agg(key,updated_at) into versions from public.playground_kv where key in (notes,tasks);
  begin
    perform public.enable_workspace_vault(uid,ring,versions,jsonb_build_object(notes,envelope,tasks,'[]'::jsonb));
    assert false;
  exception when raise_exception then assert sqlerrm like 'Encrypted workspace%'; end;
  assert not exists(select from public.playground_kv where key='e2ee_keyring_v1');
  assert (select value from public.playground_kv where key=notes)='[1]'::jsonb;
  perform public.enable_workspace_vault(uid,ring,versions,jsonb_build_object(notes,envelope,tasks,envelope));
  begin
    insert into public.playground_kv(user_id,key,value) values(uid,notes,'[]')
      on conflict (user_id,key) do update set value=excluded.value;
    assert false;
  exception when raise_exception then assert sqlerrm like 'Encrypted workspace%'; end;
  begin
    delete from public.playground_kv where key='e2ee_keyring_v1';
    assert false;
  exception when raise_exception then assert sqlerrm='Vault required'; end;
  update public.playground_kv set value=envelope where key=tasks;
  update public.playground_kv set value='13' where key='karthik_playground_avatar_v1';
  assert (select count(*) from public.playground_kv where value=envelope)=2;
end $$;
reset role;
\echo Vault isolation, stale setup, rollback and legacy writes passed
