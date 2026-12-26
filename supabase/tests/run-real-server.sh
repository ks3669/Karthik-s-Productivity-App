#!/bin/bash
# Run from the repository root. The app's own saving code against the real server program: PostgREST,
# with a disposable PostgreSQL behind it. POSTGREST is where that program is. Nothing remote is used.
set -eu
: "${POSTGREST:?is the path of the PostgREST program}"
dir=$(mktemp -d "${TMPDIR:-/tmp}/real.XXXXXX")
chmod 700 "$dir"
initdb -A trust -D "$dir/db" --no-locale -E UTF8 >/dev/null
pg_ctl -D "$dir/db" -o "-k $dir -h ''" -l "$dir/log" -w start >/dev/null
server=
trap '[ -z "$server" ] || kill "$server"; pg_ctl -D "$dir/db" -m immediate stop >/dev/null' EXIT
db() { psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres "$@"; }
export ANN=aaaaaaaa-0000-4000-8000-000000000001 BEN=bbbbbbbb-0000-4000-8000-000000000002
db <<SQL
create role anon nologin;
create role authenticated nologin;
create role authenticator login noinherit;
grant anon, authenticated to authenticator;
create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values ('$ANN'), ('$BEN');
create function auth.uid() returns uuid language sql stable as
  \$\$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid \$\$;
grant usage on schema auth to anon, authenticated;
SQL
db -f supabase/schema.sql

export REAL_SERVER=http://127.0.0.1:${PORT:-3999} JWT_SECRET=made-up-secret-that-only-this-test-knows
PGRST_DB_URI="postgres://authenticator@/postgres?host=$dir" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon \
  PGRST_JWT_SECRET=$JWT_SECRET PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=${PORT:-3999} PGRST_LOG_LEVEL=error \
  "$POSTGREST" >"$dir/server" 2>&1 &
server=$!
for _ in $(seq 60); do
  curl -sf -o /dev/null "$REAL_SERVER/playground_kv?limit=0" -H "Prefer: count=none" && break
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$REAL_SERVER/playground_kv?limit=0")" = 401 ] && break
  kill -0 "$server" || { cat "$dir/server"; exit 1; }
  sleep 0.25
done
npx vitest run --config supabase/tests/realServer.config.ts || { tail -20 "$dir/server" "$dir/log"; exit 1; }
