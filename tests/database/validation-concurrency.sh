#!/usr/bin/env bash
# Only for the parent's disposable, socket-only coding DB. All records are synthetic.
set -euo pipefail
VALIDATION_FIXTURES=$(cd "$(dirname "$0")" && pwd)
VALIDATION_PSQL=${PG_BINDIR:-$(pg_config --bindir)}/psql
case "${PGHOST:-}" in /tmp/catalog-coding-db.*|/private/tmp/catalog-coding-db.*) ;; *) echo 'Refusing nonfixture database host' >&2; exit 1;; esac
test "${PGDATABASE:-}" = validation_concurrency
test "${PGUSER:-}" = coding_test_owner
test "$("$VALIDATION_PSQL" -X -At -c 'show listen_addresses')" = ''
VALIDATION_LOG=$(mktemp -d "$PGHOST/validation-concurrency.XXXXXX")
"$VALIDATION_PSQL" -X -At -f "$VALIDATION_FIXTURES/validation-concurrency-setup.sql" > "$VALIDATION_LOG/setup.log"
VALIDATION_HUMAN=$(tail -n 1 "$VALIDATION_LOG/setup.log")
VALIDATION_BINDING=$("$VALIDATION_PSQL" -X -At -c 'select binding_key from catalog_private.coding_items where current')
wait_sleep(){
 local app=$1
 for attempt in {1..100}; do
  if test "$("$VALIDATION_PSQL" -X -At -v app="$app" -c "select count(*) from pg_stat_activity where application_name='$app' and wait_event='PgSleep'")" = 1; then return; fi
  sleep 0.05
 done
 echo "Fixture did not reach committed-work barrier: $app" >&2;exit 1
}
count_is(){ test "$("$VALIDATION_PSQL" -X -At -c "$1")" = "$2" || { echo "FAIL $3" >&2;exit 1; };echo "PASS $3"; }
VALIDATION_U86=10000000-0000-0000-0000-000000000086
VALIDATION_U87=10000000-0000-0000-0000-000000000087
VALIDATION_U88=10000000-0000-0000-0000-000000000088
PGAPPNAME=validation-claim-first "$VALIDATION_PSQL" -X -v user="$VALIDATION_U86" -v hold=1.5 -f "$VALIDATION_FIXTURES/validation-concurrency-claim.sql" > "$VALIDATION_LOG/claim1.log" 2>&1 & VALIDATION_PID=$!
wait_sleep validation-claim-first
PGAPPNAME=validation-claim-second "$VALIDATION_PSQL" -X -v user="$VALIDATION_U86" -v hold=0 -f "$VALIDATION_FIXTURES/validation-concurrency-claim.sql" > "$VALIDATION_LOG/claim2.log" 2>&1
wait "$VALIDATION_PID"
count_is "select count(*) from catalog_private.validation_tasks where user_id='$VALIDATION_U86'" 1 'concurrent same-user claims create one resumable task'
VALIDATION_TASK=$("$VALIDATION_PSQL" -X -At -c "select id from catalog_private.validation_tasks where user_id='$VALIDATION_U86'")
PGAPPNAME=validation-save-first "$VALIDATION_PSQL" -X -v user="$VALIDATION_U86" -v task="$VALIDATION_TASK" -v binding="$VALIDATION_BINDING" -v human="$VALIDATION_HUMAN" -v hold=1.5 -f "$VALIDATION_FIXTURES/validation-concurrency-save.sql" > "$VALIDATION_LOG/save1.log" 2>&1 & VALIDATION_PID=$!
wait_sleep validation-save-first
PGAPPNAME=validation-save-second "$VALIDATION_PSQL" -X -v user="$VALIDATION_U86" -v task="$VALIDATION_TASK" -v binding="$VALIDATION_BINDING" -v human="$VALIDATION_HUMAN" -v hold=0 -f "$VALIDATION_FIXTURES/validation-concurrency-save.sql" > "$VALIDATION_LOG/save2.log" 2>&1
wait "$VALIDATION_PID"
count_is "select count(*) from catalog_private.validation_assessments where user_id='$VALIDATION_U86'" 1 'concurrent duplicate save yields one judgment and credit'
VALIDATION_BASELINE87=$("$VALIDATION_PSQL" -X -At -c "select id from catalog_private.coding_tasks where user_id='$VALIDATION_U87'")
PGAPPNAME=validation-baseline-first "$VALIDATION_PSQL" -X -v user="$VALIDATION_U87" -v task="$VALIDATION_BASELINE87" -v binding="$VALIDATION_BINDING" -v human="$VALIDATION_HUMAN" -v hold=1.5 -f "$VALIDATION_FIXTURES/validation-concurrency-baseline.sql" > "$VALIDATION_LOG/baseline-first.log" 2>&1 & VALIDATION_PID=$!
wait_sleep validation-baseline-first
PGAPPNAME=validation-exposure-second "$VALIDATION_PSQL" -X -v user="$VALIDATION_U87" -v hold=0 -f "$VALIDATION_FIXTURES/validation-concurrency-claim.sql" > "$VALIDATION_LOG/exposure-second.log" 2>&1
wait "$VALIDATION_PID"
count_is "select count(*) from catalog_private.coding_human h where h.user_id='$VALIDATION_U87' and h.phase='baseline' and h.assessment->'prior_exposure'->>'ai'='false'" 1 'baseline committed before first validation exposure remains independent in workflow'
count_is "select count(*) from catalog_private.validation_exposures where user_id='$VALIDATION_U87'" 1 'later exposure is separately recorded'
VALIDATION_BASELINE88=$("$VALIDATION_PSQL" -X -At -c "select id from catalog_private.coding_tasks where user_id='$VALIDATION_U88'")
PGAPPNAME=validation-exposure-first "$VALIDATION_PSQL" -X -v user="$VALIDATION_U88" -v hold=1.5 -f "$VALIDATION_FIXTURES/validation-concurrency-claim.sql" > "$VALIDATION_LOG/exposure-first.log" 2>&1 & VALIDATION_PID=$!
wait_sleep validation-exposure-first
if PGAPPNAME=validation-baseline-second "$VALIDATION_PSQL" -X -v user="$VALIDATION_U88" -v task="$VALIDATION_BASELINE88" -v binding="$VALIDATION_BINDING" -v human="$VALIDATION_HUMAN" -v hold=0 -f "$VALIDATION_FIXTURES/validation-concurrency-baseline.sql" > "$VALIDATION_LOG/baseline-second.log" 2>&1; then echo 'FAIL false blind baseline after exposure unexpectedly saved' >&2;exit 1;fi
wait "$VALIDATION_PID"
grep -q PT409 "$VALIDATION_LOG/baseline-second.log"
count_is "select count(*) from catalog_private.coding_human where user_id='$VALIDATION_U88'" 0 'concurrent exposure wins; false independent baseline rejected with PT409'
echo "Validation concurrency fixture logs: $VALIDATION_LOG"
