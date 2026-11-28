#!/bin/sh
# Runs the journals migration checks on a throwaway local Postgres (never the Supabase project).
# Needs a local server: PGHOST/PGPORT/PGUSER as usual (e.g. PGHOST=/tmp/pgsock PGPORT=5499 PGUSER=postgres).
# Some unrelated older migrations fail on the stub (pg_cron, auth columns); the documents ones run.
set -e
cd "$(dirname "$0")/../.."
psql -q -c "drop database if exists journals_check" -c "create database journals_check"
psql -q -d journals_check -f scripts/journal-lab/db-stub.sql
for f in supabase/migrations/*.sql; do psql -q -d journals_check -f "$f" >/dev/null 2>&1 || true; done
psql -q -d journals_check -f scripts/journal-lab/db-check.sql 2>&1 | grep -E "^(PASS|FAIL|SKIP)"
