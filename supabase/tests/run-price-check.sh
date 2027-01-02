#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres "$@"; }
db -f supabase/tests/price-check.sql

# Takes one look as the website does, and holds the transaction open so that the others really have to wait.
take() { db -c 'begin; set local role anon;' -c 'select public.price_check_take()' -c 'select pg_sleep(0.05)' -c commit; }
count() { db -c "select coalesce(sum(looks),0) from account_private.price_check_days where day=(now() at time zone 'utc')::date"; }
# 30 at the same moment, first on a day without a row and then with room for 7 more.
db -c 'update account_private.price_check_rules set a_day=10' -c 'delete from account_private.price_check_days'
together() {
  rm -f "$dir"/take-*
  for i in {1..30}; do take >"$dir/take-$i" & done
  wait
  test "$(cat "$dir"/take-* | grep -cx on)" = "$1"
  test "$(cat "$dir"/take-* | grep -cx resting)" = $((30 - $1))
  test "$(count)" = "$2"
}
together 10 10
db -c 'update account_private.price_check_rules set a_day=17'
together 7 17
echo 'Looks that begin together cannot pass the number for the day together.'

# A full day is only read. Otherwise whoever calls this all day long would keep the database writing.
row() { db -c 'select xmin,xmax,ctid from account_private.price_check_days'; }
before=$(row)
test "$(take | head -1)" = resting
test "$(row)" = "$before"

left() { db -c "select (select count(*) from pg_proc where proname like 'price\_check\_%')+(select count(*) from pg_class where relkind='r' and relname like 'price\_check\_%')"; }
others() { db -c "select string_agg(oid::regclass::text,' ' order by oid) from pg_class where relkind='r' and relname not like 'price\_check\_%' and relnamespace::regnamespace::text !~ '^pg_|information_schema'"; }
before=$(others)
test "$(left)" = 3
db -f supabase/rollback/undo-price-check.sql
db -f supabase/rollback/undo-price-check.sql 2>/dev/null
test "$(left)" = 0
test "$(others)" = "$before"
db -f supabase/price-check.sql
test "$(left)" = 3
test "$(take | head -1)" = on
test "$(db -c 'select a_day from account_private.price_check_rules')" = 30
echo 'The undo script removes the count cleanly, and it can be added again.'
