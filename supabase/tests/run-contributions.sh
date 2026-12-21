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
share=$(db -c "insert into contributions.shares(owner_id,guest_id,title,mode,state) values('$owner','$guest','Race','write','accepted') returning id")
line=$(db -c "insert into contributions.lines(share_id,body,author) values('$share','Start','$owner') returning ordinal")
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
test "$(db -c "select version from contributions.lines where share_id='$share'")" = 2
echo 'Concurrent update passed. One commit and one stale draft.'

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
