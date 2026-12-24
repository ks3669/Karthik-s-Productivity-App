#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres "$@"; }
db -f supabase/tests/smart-search.sql

person() { echo "00000000-0000-4000-8000-0000000000c$1"; }
one=$(person 1); two=$(person 2)
# Run one statement as a person, holding the transaction open briefly.
as() { db -c "begin; set role authenticated; set test.uid='$1';" -c "$2" -c 'select pg_sleep(0.2)' -c commit; }
for i in {1..7}; do
  db -c "insert into auth.users(id,email,raw_user_meta_data) values('$(person "$i")','cross-$i@example.com','{\"username\":\"cross$i\"}')"
  as "$(person "$i")" 'select public.smart_search_choose(true)' >/dev/null
done

# 150 ms are left for today, and 30 ms of them for one person. A request costs 15 ms here.
# Seven people send three each at the same time. Two each would be 14, but the day has room for 10.
db -c "insert into account_private.search_days values((now() at time zone 'utc')::date-29,12600000-150)"
for i in {1..7}; do
  for j in 1 2 3; do as "$(person "$i")" 'select public.smart_search_spend(0,0,false)' >"$dir/spend-$i-$j" & done
done
wait
test "$(cat "$dir"/spend-* | grep -cx on)" = 10
test "$(cat "$dir"/spend-* | grep -cx resting)" = 11
test "$(db -c "select ms from account_private.search_days where day=(now() at time zone 'utc')::date")" = 150
test "$(db -c 'select max(used_ms) from account_private.search_people')" = 30
echo 'Requests that arrive together cannot pass the limit together.'

# Another device saves codes while the vault is being turned on. Nothing readable may stay.
save="select public.smart_search_save('model-1','[[\"note\",\"n1\",[\"a\"],\"AQID\"]]')"
# Waits until the one before is really under way, however slow this machine is.
started() {
  for i in {1..200}; do
    if test "$(db -c "select count(*) from pg_locks where locktype='advisory' and granted")" -gt 0; then break; fi
    sleep 0.01
  done
}
vault() { echo "select public.enable_workspace_vault('$1','{\"__e2ee_keyring\":1,\"kid\":\"x\",\"passphrase\":{},\"recovery\":{}}','{}','{}')"; }
as "$one" "$save" >/dev/null & p=$!; started
as "$one" "$(vault "$one")" >/dev/null
wait "$p"
as "$two" "$(vault "$two")" >/dev/null & p=$!; started
test "$(as "$two" "$save" | head -1)" = vault
wait "$p"
test "$(db -c 'select count(*) from account_private.search_codes')" = 0
echo 'Codes that cross with vault setup are deleted or refused.'

db -c "delete from auth.users where email like 'cross-%@example.com'"
db -f supabase/rollback/undo-smart-search.sql
test "$(db -c "select count(*) from (select proname::text name,pronamespace place from pg_proc
  union all select relname,relnamespace from pg_class union all select tgname,'public'::regnamespace from pg_trigger) x
  where name ~ 'search_(state|choose|spend|codes|save|rules|people|days)' and place in('public'::regnamespace,'account_private'::regnamespace)")" = 0
db -f supabase/smart-search.sql
echo 'The undo script removes smart search cleanly, and it can be added again.'
