#!/usr/bin/env bash
set -euo pipefail
DB_RACE_DIR=$(cd "$(dirname "$0")" && pwd)
DB_RACE_PSQL="${PG_BINDIR:-$(pg_config --bindir)}/psql"
DB_RACE_LOG=$(mktemp -d /tmp/catalog-races.XXXXXX)
"$DB_RACE_PSQL" -Xq -v ON_ERROR_STOP=1 -f "$DB_RACE_DIR/concurrency.sql" >"$DB_RACE_LOG/setup.log" 2>&1
declare DB_RACE_PID=''
trap 'if [[ -n "$DB_RACE_PID" ]]; then wait "$DB_RACE_PID" || true; fi' EXIT

sql() { "$DB_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 -c "$1"; }
proposal() {
  sql "select id from catalog_private.proposals where request_id = '60000000-0000-0000-0000-$(printf '%012d' "$1")'"
}
# The first transaction holds its locks until we observe the second actually waiting.
# An advisory lock owned by the controller avoids timing-based success assumptions.
race() {
  local label="$1" first="$2" second="$3" expected="$4"
  local gate=739123 ready=false blocked=false status=0
  PGAPPNAME=catalog-race-gate "$DB_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 \
    -c "select pg_advisory_lock($gate); select pg_sleep(30);" >"$DB_RACE_LOG/$label.gate.log" 2>&1 &
  local gate_pid=$! gate_ready=false
  for _ in {1..100}; do
    if [[ $(sql "select exists(select 1 from pg_stat_activity where application_name='catalog-race-gate' and wait_event='PgSleep')") == t ]]; then gate_ready=true; break; fi
    sleep 0.05
  done
  if [[ $gate_ready != true ]]; then cat "$DB_RACE_LOG/$label.gate.log"; exit 1; fi
  PGAPPNAME=catalog-race-first "$DB_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 \
    -c "begin; set local role authenticated; $first; select pg_advisory_xact_lock($gate); commit;" \
    >"$DB_RACE_LOG/$label.first.log" 2>&1 &
  DB_RACE_PID=$!
  for _ in {1..100}; do
    if [[ $(sql "select exists(select 1 from pg_stat_activity where application_name='catalog-race-first' and wait_event_type='Lock' and wait_event='advisory')") == t ]]; then ready=true; break; fi
    sleep 0.05
  done
  if [[ $ready != true ]]; then
    sql "select pg_terminate_backend(pid) from pg_stat_activity where application_name='catalog-race-gate'" >/dev/null
    wait "$gate_pid" || true
    cat "$DB_RACE_LOG/$label.first.log"
    printf 'FAIL: first session never reached gate: %s\n' "$label"
    exit 1
  fi
  PGAPPNAME=catalog-race-second "$DB_RACE_PSQL" -XAtq -v ON_ERROR_STOP=1 -v VERBOSITY=verbose \
    -c "begin; set local role authenticated; $second; commit;" >"$DB_RACE_LOG/$label.second.log" 2>&1 &
  local second_pid=$!
  for _ in {1..100}; do
    if [[ $(sql "select exists(select 1 from pg_stat_activity where application_name='catalog-race-second' and wait_event_type='Lock')") == t ]]; then blocked=true; break; fi
    sleep 0.05
  done
  sql "select pg_terminate_backend(pid) from pg_stat_activity where application_name='catalog-race-gate'" >/dev/null
  wait "$gate_pid" || true
  wait "$DB_RACE_PID" || { cat "$DB_RACE_LOG/$label.first.log"; exit 1; }
  DB_RACE_PID=''
  wait "$second_pid" || status=$?
  if [[ $blocked != true ]]; then
    cat "$DB_RACE_LOG/$label.second.log"
    printf 'FAIL: second session did not wait on first: %s\n' "$label"
    exit 1
  fi
  if [[ $expected == success ]]; then
    [[ $status == 0 ]] || { cat "$DB_RACE_LOG/$label.second.log"; exit 1; }
  else
    [[ $status != 0 ]] && grep -q "ERROR:  $expected:" "$DB_RACE_LOG/$label.second.log" || {
      cat "$DB_RACE_LOG/$label.second.log"; printf 'FAIL: expected SQLSTATE %s\n' "$expected"; exit 1;
    }
  fi
  printf 'PASS: real concurrent %s (%s)\n' "$label" "$expected"
}

race duplicate-review 'select catalog_test.submit(1,1,10)' 'select catalog_test.submit(1,1,11)' 23505
sql "select catalog_test.assert((select count(*)=1 from catalog_private.proposals where article_id='50000000-0000-0000-0000-000000000001'),'concurrent duplicate creates exactly one proposal')"
race identical-idempotent-request 'select catalog_test.submit(1,2,20)' 'select catalog_test.submit(1,2,20)' success
sql "select catalog_test.assert((select count(*)=1 from catalog_private.proposals where article_id='50000000-0000-0000-0000-000000000002'),'concurrent exact retry creates one proposal')"
race conflicting-idempotent-request 'select catalog_test.submit(1,3,30)' "select catalog_test.submit(1,3,30,'review','disagree')" 22023

DB_RACE_EDIT4=$(proposal 40)
race stale-review-submission "select catalog_test.login(10); select public.decide_proposal('$DB_RACE_EDIT4','accept','Checked full text.')" \
  'select catalog_test.submit(1,4,41)' 40001
sql "select catalog_test.assert(not exists(select 1 from catalog_private.proposals where request_id='60000000-0000-0000-0000-000000000041'),'stale concurrent submission leaves no proposal')"

DB_RACE_EDIT5=$(proposal 50)
DB_RACE_REVIEW5=$(proposal 51)
race stale-review-acceptance "select catalog_test.login(10); select public.decide_proposal('$DB_RACE_EDIT5','accept','Checked full text.')" \
  "select catalog_test.login(11); select public.decide_proposal('$DB_RACE_REVIEW5','accept','Checked full text.')" 40001
sql "select catalog_test.assert((select status='pending' from catalog_private.proposals where id='$DB_RACE_REVIEW5') and not exists(select 1 from catalog_private.reviews where article_id='50000000-0000-0000-0000-000000000005'),'stale acceptance rolls back all review and decision effects')"

DB_RACE_REVIEW6=$(proposal 60)
race same-review-double-acceptance "select catalog_test.login(10); select public.decide_proposal('$DB_RACE_REVIEW6','accept','Checked full text.')" \
  "select catalog_test.login(11); select public.decide_proposal('$DB_RACE_REVIEW6','accept','Checked full text.')" success
sql "select catalog_test.assert((select count(*)=1 from catalog_private.reviews where article_id='50000000-0000-0000-0000-000000000006'),'double moderator acceptance stores one review')"

DB_RACE_EDIT7=$(proposal 70)
DB_RACE_OTHER_EDIT7=$(proposal 71)
race competing-edit-acceptance "select catalog_test.login(10); select public.decide_proposal('$DB_RACE_EDIT7','accept','Checked full text.')" \
  "select catalog_test.login(11); select public.decide_proposal('$DB_RACE_OTHER_EDIT7','accept','Checked full text.')" 40001
sql "select catalog_test.assert((select version=2 from catalog_private.articles where id='50000000-0000-0000-0000-000000000007'),'competing edits increment version once')"
DB_RACE_NEW1=$(proposal 80)
DB_RACE_NEW2=$(proposal 81)
race duplicate-new-acceptance "select catalog_test.login(10); select public.decide_proposal('$DB_RACE_NEW1','accept','Checked metadata.')" \
  "select catalog_test.login(11); select public.decide_proposal('$DB_RACE_NEW2','accept','Checked metadata.')" 23505
sql "select catalog_test.assert((select count(*)=1 from catalog_private.articles where catalog_private.doi_identity(data)='10.9999/shared-new'),'concurrent new DOI duplicate creates one article')"
race last-hourly-quota-slot "select catalog_test.submit(12,8,120,'edit')" \
  "select catalog_test.submit(12,8,121,'edit')" P0429
sql "select catalog_test.assert((select count(*)=30 from catalog_private.proposals where user_id='40000000-0000-0000-0000-000000000012'),'concurrent submissions cannot overrun hourly quota')"
printf 'All concurrency tests passed. Logs: %s\n' "$DB_RACE_LOG"
