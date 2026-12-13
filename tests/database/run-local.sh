#!/usr/bin/env bash
set -euo pipefail
DB_TEST_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
DB_TEST_TMP=$(mktemp -d /tmp/catalog-db-test.XXXXXX)
DB_TEST_BIN=${PG_BINDIR:-$(pg_config --bindir)}
export PGHOST="$DB_TEST_TMP" PGPORT=55439 PGUSER=catalog_test_owner PGDATABASE=postgres
unset PGSERVICE PGSERVICEFILE PGPASSWORD PGSSLMODE PGOPTIONS
cleanup() {
  "$DB_TEST_BIN/pg_ctl" -D "$DB_TEST_TMP/data" -m immediate -w stop >/dev/null 2>&1 || true
  printf 'Local database stopped. Disposable logs and data: %s\n' "$DB_TEST_TMP"
}
trap cleanup EXIT
"$DB_TEST_BIN/initdb" -D "$DB_TEST_TMP/data" -U "$PGUSER" -A trust --no-locale --encoding=UTF8 >/dev/null
"$DB_TEST_BIN/pg_ctl" -D "$DB_TEST_TMP/data" -l "$DB_TEST_TMP/server.log" \
  -o "-k $DB_TEST_TMP -p $PGPORT -c listen_addresses=''" -w start >/dev/null
run_sql() {
  local source="$1" label="$2"
  if ! "$DB_TEST_BIN/psql" -X -v ON_ERROR_STOP=1 -f "$source" >"$DB_TEST_TMP/$label.log" 2>&1; then
    tail -n 60 "$DB_TEST_TMP/$label.log"
    exit 1
  fi
  printf 'PASS: %s (%s assertions)\n' "$label" "$(awk '/PASS:/{n++} END{print n+0}' "$DB_TEST_TMP/$label.log")"
}
run_sql "$DB_TEST_ROOT/tests/database/bootstrap.sql" bootstrap
run_sql "$DB_TEST_ROOT/supabase/migrations/202609120001_catalog.sql" migration
run_sql "$DB_TEST_ROOT/tests/database/rls-helper.sql" rls-helper
run_sql "$DB_TEST_ROOT/supabase/migrations/20260913000421_set_based_catalog_index.sql" index-migration
run_sql "$DB_TEST_ROOT/supabase/migrations/20261213150000_import_evidence_tier.sql" evidence-tier-migration
run_sql "$DB_TEST_ROOT/tests/database/import-evidence-tier.sql" evidence-tier-import
run_sql "$DB_TEST_ROOT/tests/database/regression.sql" regression
PG_BINDIR="$DB_TEST_BIN" bash "$DB_TEST_ROOT/tests/database/concurrency.sh"
PG_BINDIR="$DB_TEST_BIN" node "$DB_TEST_ROOT/tests/database/catalog-data-check.cjs"
if [[ $# -gt 0 ]]; then
  DB_TEST_COUNTS="select jsonb_build_object('articles',(select count(*) from catalog_private.articles),
    'revisions',(select count(*) from catalog_private.revisions),'reviews',(select count(*) from catalog_private.reviews),
    'proposals',(select count(*) from catalog_private.proposals),'profiles',(select count(*) from catalog_private.profiles),
    'moderators',(select count(*) from catalog_private.moderators))"
  DB_TEST_BEFORE=$("$DB_TEST_BIN/psql" -XAtq -c "$DB_TEST_COUNTS")
  run_sql "$1" generated-import-rehearsal
  DB_TEST_AFTER=$("$DB_TEST_BIN/psql" -XAtq -c "$DB_TEST_COUNTS")
  if [[ "$DB_TEST_BEFORE" != "$DB_TEST_AFTER" ]]; then
    printf 'FAIL: supplied import rehearsal changed committed fixture counts\n'
    exit 1
  fi
  cat "$DB_TEST_TMP/generated-import-rehearsal.log"
  printf 'PASS: generated import SQL rolled back; before/after counts: %s\n' "$DB_TEST_AFTER"
fi
PG_BINDIR="$DB_TEST_BIN" bash "$DB_TEST_ROOT/tests/database/restore.sh"
