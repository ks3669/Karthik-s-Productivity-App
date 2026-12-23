#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres -c 'create database shared_copy'
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d shared_copy "$@"; }
db -f supabase/tests/shared-copy-upgrade.sql 2>"$dir/upgrade" || { cat "$dir/upgrade"; exit 1; }
grep -q 'constraint "lines_share_id_fkey" of relation "lines" does not exist' "$dir/upgrade"
echo 'Upgrade kept every copy, repeated safely, failed safely and undid exactly.'
db -f supabase/tests/shared-copy.sql 2>"$dir/shared" || { cat "$dir/shared"; exit 1; }
grep -q 'Roll back the app instead' "$dir/shared"
echo 'One shared copy: roles, names, combining, invitations and limits passed.'

# Run one action as a person, holding the transaction open briefly.
as() { db -c "begin; set role authenticated; set test.uid='$1';" -c "select public.contribution('$2','$3')" -c "select pg_sleep(0.3)" -c 'commit'; }
one() { db -c "$1"; }
user() { one "select id from auth.users where email='$1@example.com'"; }
owner=$(user owner); ann=$(user ann); ben=$(user ben); cat=$(user cat); out=$(user out)
doc=$(one "select document_id from contributions.shares where id=(select id from made where name='ann')")
place() { one "select id from contributions.shares where document_id='$doc' and guest_id='$1'"; }
a=$(place "$ann"); b=$(place "$ben"); c=$(place "$cat")
one "update contributions.shares set mode='write',state='accepted' where document_id='$doc'"
revision() { one "select revision from contributions.documents where id='$doc'"; }

# Four people save against the same revision. Exactly one wins and nobody's is silently lost.
r=$(revision)
i=0; pids=
for who in "$owner $a" "$ann $a" "$ben $b" "$cat $c"; do
  set -- $who; i=$((i+1))
  as "$1" document "{\"id\":\"$2\",\"revision\":$r,\"lines\":[1,\"writer $i\"]}" >"$dir/save-$i" &
  pids="$pids $!"
done
for p in $pids; do wait "$p"; done
test "$(cat "$dir"/save-? | grep -c '"saved": true')" = 1
test "$(cat "$dir"/save-? | grep -c '"saved": false')" = 3
test "$(revision)" = $((r+1))
echo 'Four simultaneous saves passed. One committed and three received the latest version.'

# A save that waits behind a removal is refused.
as "$owner" revoke "{\"id\":\"$b\"}" >/dev/null &
p=$!; sleep 0.15
if as "$ben" document "{\"id\":\"$b\",\"revision\":$((r+1)),\"lines\":[\"too late\"]}" >"$dir/late" 2>&1; then exit 1; fi
wait "$p"; grep -q unavailable "$dir/late"
echo 'A save during removal was refused.'

# Two devices invite two people to one unshared note at once.
one "update contributions.members set sent=0"
start() { as "$owner" invite "{\"recipient\":\"$1\",\"email\":\"$2@example.com\",\"title\":\"Two\",\"lines\":[\"x\"],\"access\":\"read\",\"source\":\"two-devices\"}" >"$dir/device-$2" 2>&1; }
start "$ann" ann & p=$!
start "$cat" cat & q=$!
wins=0; if wait "$p"; then wins=$((wins+1)); fi; if wait "$q"; then wins=$((wins+1)); fi
test "$wins" = 1; grep -q already_shared "$dir/device-ann" "$dir/device-cat"
test "$(one "select count(*) from contributions.documents where source_ref='two-devices'")" = 1
echo 'Two devices sharing at once made one shared copy.'

# A save that waits behind combining must not reach the combined text.
other=$(one "select (invite('owner','out','Trip','[\"old one\",\"old two\"]','write'))")
as "$out" accept "{\"id\":\"$other\"}" >/dev/null
od=$(one "select document_id from contributions.shares where id='$other'")
or=$(one "select revision from contributions.documents where id='$od'")
before=$(one "select string_agg(body,'|' order by ordinal) from contributions.lines where document_id='$doc'")
as "$owner" combine "{\"document\":\"$doc\",\"revision\":$(revision),\"others\":{\"$od\":$or}}" >/dev/null &
p=$!; sleep 0.15
as "$out" document "{\"id\":\"$other\",\"revision\":$or,\"lines\":[2]}" >"$dir/crossed"
wait "$p"
grep -q '"saved": false' "$dir/crossed"
test "$(one "select string_agg(body,'|' order by ordinal) from contributions.lines where document_id='$doc'")" = "$before"
test "$(one "select count(*) from contributions.lines where document_id='$od'")" = 2
echo 'A save during combining kept both texts intact.'

# The last two guests' accounts are deleted at once. The text waits for the owner to
# read both notices, however they arrive, and then nothing stays behind.
one "insert into auth.users select gen_random_uuid(),now(),jsonb_build_object('username',n),n||'@example.com' from unnest(array['bye1','bye2']) n"
gd=$(one "insert into contributions.documents(owner_id,title) values('$owner','Leaving') returning id")
one "insert into contributions.shares(owner_id,guest_id,document_id,mode,state) select '$owner',id,'$gd','read','accepted' from auth.users where email like 'bye%'"
for who in bye1 bye2; do
  db -c "begin; delete from auth.users where email='$who@example.com';" -c "select pg_sleep(0.3)" -c 'commit' >/dev/null &
done
wait
test "$(one "select count(*) from contributions.shares where document_id='$gd'")" = 0
test "$(one "select count(*) from contributions.notices where document_id='$gd'")" = 2
test "$(one "select count(*) from contributions.documents where id='$gd'")" = 1
for id in $(one "select id from contributions.notices where document_id='$gd'"); do
  as "$owner" notice_done "{\"ids\":[\"$id\"]}" >/dev/null &
done
wait
test "$(one "select count(*) from contributions.documents where id='$gd'")" = 0
echo 'Two accounts deleted at once told the owner twice and then left nothing behind.'

db -f supabase/tests/people-gone.sql 2>"$dir/gone" || { cat "$dir/gone"; exit 1; }
echo 'Deleted and blocked accounts: notices, kept text and permissions passed.'

# Someone is blocked while an invitation to them is still being sent.
one "select add_people('hal')" >/dev/null
db -c "begin; set role authenticated; set test.uid='$(user ada)';" \
  -c "select public.contribution('invite','{\"recipient\":\"$(user hal)\",\"email\":\"hal@example.com\",\"title\":\"Race\",\"lines\":[\"x\"],\"access\":\"read\"}')" \
  -c "select pg_sleep(0.4)" -c 'commit' >/dev/null &
p=$!; sleep 0.15
one "update auth.users set banned_until='infinity' where email='hal@example.com'"
wait "$p"
test "$(one "select count(*) from contributions.shares where guest_id='$(user hal)'")" = 0
test "$(one "select count(*) from contributions.notices where name='hal'")" = 1
echo 'A block during an invitation left nobody behind.'

# The other way round: the invitation waits behind the block and is refused.
one "delete from contributions.notices; select add_people('ivy')" >/dev/null
db -c "begin; update auth.users set banned_until='infinity' where email='ivy@example.com';" -c "select pg_sleep(0.4)" -c 'commit' >/dev/null &
p=$!; sleep 0.15
if as "$(user ada)" invite "{\"recipient\":\"$(user ivy)\",\"email\":\"ivy@example.com\",\"title\":\"Late\",\"lines\":[\"x\"],\"access\":\"read\"}" >"$dir/late-invite" 2>&1; then exit 1; fi
wait "$p"; grep -q invalid_invite "$dir/late-invite"
echo 'An invitation during a block was refused.'
