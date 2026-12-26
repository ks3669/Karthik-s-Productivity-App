#!/bin/bash
# Called by run-contributions.sh with the folder of its disposable PostgreSQL cluster.
set -eu
dir=$1
psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d postgres -c 'create database every_table'
psql -X -qAt -h "$dir" -v ON_ERROR_STOP=1 -d every_table -f supabase/tests/every-table.sql >"$dir/every" 2>&1 || { cat "$dir/every"; exit 1; }
echo 'Every table and function: closed unless it is on the list, and nobody reaches the rows of somebody else.'
