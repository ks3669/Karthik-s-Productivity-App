#!/bin/bash
# Run from the repository root. No remote database or API credentials needed.
set -eu
dir=$(mktemp -d "${TMPDIR:-/tmp}/contrib.XXXXXX")
chmod 700 "$dir"
initdb -A trust -D "$dir/db" --no-locale -E UTF8 >/dev/null
pg_ctl -D "$dir/db" -o "-k $dir -h ''" -l "$dir/log" start
trap 'pg_ctl -D "$dir/db" stop' EXIT
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres "$@"; }
db -f supabase/tests/contributions.sql
owner=$(db -c "select owner_id from contributions.shares limit 1")
guest=$(db -c "select guest_id from contributions.shares limit 1")
doc=$(db -c "insert into contributions.documents(owner_id,title) values('$owner','Race') returning id")
share=$(db -c "insert into contributions.shares(owner_id,guest_id,document_id,mode,state) values('$owner','$guest','$doc','write','accepted') returning id")
line=$(db -c "insert into contributions.lines(document_id,body,author) values('$doc','Start','$owner') returning ordinal")
write_line() {
  db -c "begin; set role authenticated; set test.uid='$1';
    select public.contribution('edit',jsonb_build_object('id','$share','line',$line,'version',1,'body','$2'));
    select pg_sleep(0.2); commit;"
}
write_line "$owner" first >"$dir/first" 2>&1 &
a=$!
write_line "$guest" second >"$dir/second" 2>&1 &
b=$!
wins=0
if wait "$a"; then wins=$((wins+1)); fi
if wait "$b"; then wins=$((wins+1)); fi
test "$wins" = 1
grep -q stale_line "$dir/first" "$dir/second"
test "$(db -c "select version from contributions.lines where document_id='$doc'")" = 2
echo 'Concurrent update passed. One commit and one stale draft.'

# Only one writer can save a batch against a given document revision.
write_document() {
  db -c "begin; set role authenticated; set test.uid='$1';
    select public.contribution('document',jsonb_build_object('id','$share','revision',2,
      'lines',jsonb_build_array('$2',1)))->>'saved';" -c "select pg_sleep(0.2); commit;"
}
write_document "$owner" owner >"$dir/doc-a" &
a=$!
write_document "$guest" guest >"$dir/doc-b" &
b=$!
wait "$a"
wait "$b"
test "$(cat "$dir/doc-a" "$dir/doc-b" | grep -cx true)" = 1
test "$(cat "$dir/doc-a" "$dir/doc-b" | grep -cx false)" = 1
test "$(db -c "select revision from contributions.documents where id='$doc'")" = 3
test "$(db -c "select count(*) from contributions.lines where document_id='$doc'")" = 2
echo 'Concurrent document save passed. One batch committed and one received the latest version.'

# Both sessions attempt to claim the same handle with distinct email addresses.
signup() {
  db -c "begin; insert into auth.users(id,email,raw_user_meta_data)
    values(gen_random_uuid(),'$2@example.com',jsonb_build_object('username','$1'));
    select pg_sleep(0.2); commit;"
}
signup RaceUser first-account >"$dir/signup-a" 2>&1 &
a=$!
signup raceuser second-account >"$dir/signup-b" 2>&1 &
b=$!
wins=0
if wait "$a"; then wins=$((wins+1)); fi
if wait "$b"; then wins=$((wins+1)); fi
test "$wins" = 1
grep -q directory_handle_key "$dir/signup-a" "$dir/signup-b"
echo "Concurrent signup passed. Only one username registered."
db -f supabase/tests/vault.sql
db -f supabase/tests/account-storage.sql

# An old device tries to insert a new private record while setup is committing.
vault_user=$(db -c "select id from auth.users where id not in
  (select user_id from public.playground_kv where key='e2ee_keyring_v1') limit 1")
db -c "begin; set role authenticated; set test.uid='$vault_user';
  select public.enable_workspace_vault('$vault_user',
    '{\"__e2ee_keyring\":1,\"kid\":\"race\",\"passphrase\":{},\"recovery\":{}}','{}','{}');
  select pg_sleep(0.6); commit;" >"$dir/setup" 2>&1 &
setup=$!
for i in {1..50}; do
  if test "$(db -c "select count(*) from pg_locks where locktype='advisory' and granted")" -gt 0; then break; fi
  sleep 0.01
done
if db -c "begin; set role authenticated; set test.uid='$vault_user';
  insert into public.playground_kv(user_id,key,value) values('$vault_user','karthik_playground_notes_v1','[]');
  commit;" >"$dir/legacy" 2>&1; then exit 1; fi
wait "$setup"
grep -q 'Encrypted workspace required' "$dir/legacy"
echo 'Concurrent setup blocked the legacy plaintext write.'
bash supabase/tests/run-shared-copy.sh "$dir"
bash supabase/tests/run-delete-account.sh "$dir"
bash supabase/tests/run-smart-search.sh "$dir"
bash supabase/tests/run-price-check.sh "$dir"
bash supabase/tests/run-instant-devices.sh "$dir"
bash supabase/tests/run-every-table.sh "$dir"
