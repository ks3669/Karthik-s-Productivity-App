#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres "$@"; }
db -f supabase/tests/action-diary.sql
echo 'The action diary saves, reads, joins and deletes only for its own person.'

person() { echo "00000000-0000-4000-8000-0000000000e$1"; }
one=$(person 1); two=$(person 2)
for i in 1 2; do
  db -c "insert into auth.users(id,email,raw_user_meta_data) values('$(person "$i")','cross-$i@example.com','{\"username\":\"cross$i\"}')"
done
# Run one statement as a person, holding the transaction open briefly.
as() { db -c "begin; set role authenticated; set test.uid='$1';" -c "$2" -c 'select pg_sleep(0.2)' -c commit; }
# Waits until the one before is really under way, however slow this machine is.
started() {
  for i in {1..200}; do
    if test "$(db -c "select count(*) from pg_locks where locktype='advisory' and granted")" -gt 0; then break; fi
    sleep 0.01
  done
}
save() { echo "select public.action_diary_save('[[\"$one\",0,1767225600000,1767225600000,$1,false,\"AQID\"]]')"; }
packs() { db -c "select count(*)||' '||coalesce(max(events),0) from account_private.diary_packs where uid='$1'"; }

# The same part arrives twice at the same moment, for example from two tabs. The fullest one stays.
as "$one" "$(save 7)" >/dev/null & p=$!; started
as "$one" "$(save 5)" >/dev/null
wait "$p"
test "$(packs "$one")" = '1 7'
# A device saves while another one deletes the diary.
as "$one" "$(save 9)" >/dev/null & p=$!; started
as "$one" 'select public.action_diary_forget()' >/dev/null
wait "$p"
test "$(packs "$one")" = '0 0'
as "$one" 'select public.action_diary_forget()' >/dev/null & p=$!; started
# These lines are from before the deletion.
test "$(as "$one" "$(save 9)" | head -1)" = forgotten
wait "$p"
test "$(packs "$one")" = '0 0'
# A device saves readable lines while the vault is being turned on.
vault="select public.enable_workspace_vault('$two','{\"__e2ee_keyring\":1,\"kid\":\"x\",\"passphrase\":{},\"recovery\":{}}','{}','{}')"
as "$two" "$vault" >/dev/null & p=$!; started
if as "$two" "$(save 3)" >"$dir/diary-late" 2>&1; then exit 1; fi
wait "$p"
grep -q vault "$dir/diary-late"
test "$(packs "$two")" = '0 0'
echo 'Diary packs that cross with a deletion, with vault setup or with each other end up right.'

db -c "delete from auth.users where email like 'cross-%@example.com'"
db -f supabase/rollback/undo-action-diary.sql
test "$(db -c "select count(*) from (select proname::text name,pronamespace place from pg_proc
  union all select relname,relnamespace from pg_class) x
  where name ~ 'diary' and place in('public'::regnamespace,'account_private'::regnamespace)")" = 0
db -f supabase/action-diary.sql
echo 'The undo script removes the action diary cleanly, and it can be added again.'
