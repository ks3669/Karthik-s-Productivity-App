#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres -c 'create database instant_devices'
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d instant_devices "$@"; }
db -f supabase/tests/instant-devices.sql >"$dir/instant" 2>&1 || { cat "$dir/instant"; exit 1; }
echo 'A save tells the open devices of the same person, nobody else, and never what is in it.'

left() { db -c "select (select count(*) from pg_trigger where tgname='tell_devices')+(select count(*) from pg_proc where proname='tell_devices')
  +(select count(*) from pg_policies where schemaname='realtime')"; }
test "$(left)" = 3
db -f supabase/rollback/undo-instant-devices.sql
test "$(left)" = 0
db -c "delete from realtime.messages" -c "update public.playground_kv set value='1'"
test "$(db -c 'select count(*) from realtime.messages')" = 0
db -f supabase/instant-devices.sql
test "$(left)" = 3
echo 'The undo script removes instant updates cleanly, and they can be added again.'
