#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres -c 'create database delete_account'
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d delete_account "$@"; }
db -f supabase/tests/delete-account.sql >"$dir/delete" 2>&1 || { cat "$dir/delete"; exit 1; }
echo 'Delete my account: refusals, vault, shared notes, backups and missing rights passed.'

one() { db -c "$1"; }
claims() { one "select jsonb_build_object('sub',person('$1'),'session_id',(select id from auth.sessions where user_id=person('$1') limit 1))"; }
# Run one statement as a person, holding the transaction open briefly.
as() { db -c "begin; set role authenticated; set request.jwt.claims='$1';" -c "$2" -c 'select pg_sleep(0.4)' -c commit; }
nobody=00000000-0000-0000-0000-000000000000
# Prepares an owner, two editors and one note that holds a line from the first editor.
setup() {
  one "select add_people('$1o','$1g','$1h')" >/dev/null
  share=$(one "select invite('$1o','$1g','Race','[\"One\"]')")
  doc=$(one "select doc_at('$share')")
  other=$(one "select invite('$1o','$1h','x','[\"x\"]',jsonb_build_object('document','$doc'))")
  one "select save('$1g','$share','[1,\"From the guest\"]')" >/dev/null
  revision=$(one "select revision from contributions.documents where id='$doc'")
  guest=$(claims "$1g"); helper=$(claims "$1h"); id=$(one "select person('$1g')")
}
save() { echo "select public.contribution('document','{\"id\":\"$1\",\"revision\":$revision,\"lines\":$2}')"; }
gone() { test "$(one "select traces('$id')")" = '{}'; }

# Their own save is under way on another device. It is included, without their id.
setup a
as "$guest" "$(save "$share" '[1,2,"Typed at the last moment"]')" >/dev/null &
p=$!; sleep 0.15
as "$guest" 'select public.delete_my_account()' >/dev/null
wait "$p"; gone
test "$(one "select text_of('$doc')")" = 'One|From the guest|Typed at the last moment'

# Their own save waits behind the deletion and is refused.
setup b
as "$guest" 'select public.delete_my_account()' >/dev/null &
p=$!; sleep 0.15
if as "$guest" "$(save "$share" '[1,"Too late"]')" >"$dir/late" 2>&1; then exit 1; fi
wait "$p"; grep -q unavailable "$dir/late"; gone

# Someone else moves the guest's line while the deletion waits. The id must not come back.
setup c
as "$helper" "$(save "$other" '["New first line",1,2]')" >/dev/null &
p=$!; sleep 0.15
as "$guest" 'select public.delete_my_account()' >/dev/null
wait "$p"; gone
test "$(one "select text_of('$doc')")" = 'New first line|One|From the guest'
test "$(one "select author from contributions.lines where document_id='$doc' and body='From the guest'")" = "$nobody"
echo 'Saves that cross with a deletion keep the text and never bring the id back.'

# An upload from another device crosses with the deletion, in both orders.
upload() { echo "insert into public.playground_kv(user_id,key,value) values('$id','karthik_playground_notes_v1','\"late\"'),('$id','karthik_playground_reminders_v1','\"late\"') on conflict(user_id,key) do update set value=excluded.value"; }
setup d
as "$guest" "$(upload)" >/dev/null &
p=$!; sleep 0.15
as "$guest" 'select public.delete_my_account()' >/dev/null
wait "$p"; gone
setup e
as "$guest" 'select public.delete_my_account()' >/dev/null &
p=$!; sleep 0.15
if as "$guest" "$(upload)" >"$dir/upload" 2>&1; then exit 1; fi
wait "$p"; grep -q 'violates foreign key constraint' "$dir/upload"; gone
echo 'An upload that crosses with a deletion leaves nothing behind.'

# Someone removed earlier is invited again while deleting. Both want what the other has.
setup f
one "select act('fo','delete',jsonb_build_object('id','$share'))" >/dev/null
as "$guest" 'select public.delete_my_account()' >"$dir/again" 2>&1 & p=$!
db -c "begin; set role authenticated; set request.jwt.claims='$(claims fo)';" \
  -c "select public.contribution('invite','{\"recipient\":\"$id\",\"email\":\"fg@example.com\",\"title\":\"x\",\"lines\":[\"x\"],\"access\":\"read\",\"document\":\"$doc\"}')" \
  -c commit >/dev/null 2>&1 || true
wait "$p"; gone

# An upload adds one item, then another. The deletion holds what the second one needs,
# and waits for the first. PostgreSQL stops one of them, and the deletion still finishes.
setup g
db -c "begin; set role authenticated; set request.jwt.claims='$guest';" \
  -c "update public.playground_kv set value='\"x\"' where key='karthik_playground_avatar_v1'" -c 'select pg_sleep(0.5)' \
  -c "insert into public.playground_kv(user_id,key,value) values('$id','new','1')" -c commit >"$dir/crossed" 2>&1 & p=$!
sleep 0.2
as "$guest" 'select public.delete_my_account()' >/dev/null
wait "$p" || grep -q 'deadlock\|violates foreign key' "$dir/crossed"
gone

# An owner and their guest, who also shares back, delete their accounts at the same moment.
for i in 1 2 3; do
  setup "h$i"
  back=$(one "select invite('h${i}g','h${i}o','Back','[\"b\"]')")
  owner=$(claims "h${i}o"); owner_id=$(one "select person('h${i}o')")
  db -c "set role authenticated; set request.jwt.claims='$owner'" -c 'select public.delete_my_account()' >/dev/null & p=$!
  db -c "set role authenticated; set request.jwt.claims='$guest'" -c 'select public.delete_my_account()' >/dev/null
  wait "$p"; gone
  test "$(one "select traces('$owner_id')")" = '{}'
done
echo 'Deletions that block each other finish without leaving anything behind.'

# Removing a trigger needs more rights than adding one. Supabase allows it on auth.users.
db -f supabase/rollback/undo-delete-account.sql
test "$(one "select count(*) from pg_proc where proname in ('delete_my_account','forget_person','forget_backups')")" = 0
echo 'The undo script removed it cleanly.'
