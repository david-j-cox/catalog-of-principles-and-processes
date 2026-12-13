#!/usr/bin/env bash
# Disposable local rehearsal of prepared pool-import batches (tools/coding-review/prepare_pool_import.py).
# Unix socket only; never reads linked/project state or contacts a hosted database.
# Usage: run-pool-import-local.sh BATCH_DIRECTORY
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BATCHES=$(cd "$1" && pwd)
TMP=$(mktemp -d /tmp/catalog-pool-db.XXXXXX)
BIN=${PG_BINDIR:-$(pg_config --bindir)}
export PGHOST="$TMP" PGPORT=55451 PGUSER=pool_test_owner PGDATABASE=postgres
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSWORD PGSSLMODE PGOPTIONS
cleanup(){ "$BIN/pg_ctl" -D "$TMP/data" -m immediate -w stop >/dev/null 2>&1 || true; }
trap cleanup EXIT
python3 -I "$ROOT/tools/coding-review/pool_import_fixture.py" "$BATCHES" "$TMP"
"$BIN/initdb" -D "$TMP/data" -U "$PGUSER" -A trust --no-locale --encoding=UTF8 >"$TMP/init.log"
"$BIN/pg_ctl" -D "$TMP/data" -l "$TMP/server.log" -o "-k $TMP -p $PGPORT -c listen_addresses=''" -w start >"$TMP/start.log"
run(){ if ! "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -f "$1" >"$TMP/$2.log" 2>&1; then tail -n 30 "$TMP/$2.log"; exit 1; fi; }
run "$ROOT/tests/database/bootstrap.sql" bootstrap
run "$ROOT/supabase/migrations/202609120001_catalog.sql" catalog
for f in coding-review validation-review moderator-applications validation-decisions term-proposals validation-kind-overrides definition-disputes validation-held-terms ai-label-summaries class-review-counts research-grade vocabulary-updates definition-changes-without-article contributed-definitions human-labels-any-source-tier; do
  run "$ROOT/supabase/$f.sql" "schema-$f"
done
run "$TMP/seed.sql" seed
n=0
for f in "$TMP"/commit-batch-*.sql; do run "$f" "$(basename "$f" .sql)"; n=$((n+1)); done
run "$TMP/verify.sql" verify
printf 'PASS local pool import: %s batches committed; %s\n' "$n" "$(grep -o 'POOL_OK.*' "$TMP/verify.log" | head -1)"
printf 'Disposable logs: %s\n' "$TMP"
