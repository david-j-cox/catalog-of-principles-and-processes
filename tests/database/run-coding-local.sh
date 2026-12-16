#!/usr/bin/env bash
# Disposable PostgreSQL with Unix socket only. Never reads linked/project state.
set -euo pipefail
CODING_ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CODING_TMP=$(mktemp -d /tmp/catalog-coding-db.XXXXXX)
CODING_BIN=${PG_BINDIR:-$(pg_config --bindir)}
export PGHOST="$CODING_TMP" PGPORT=55449 PGUSER=coding_test_owner PGDATABASE=postgres
unset CATALOG_SOURCE_INTEGRITY CATALOG_LEGACY_SOURCE_BASELINE PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSWORD PGSSLMODE PGOPTIONS
cleanup(){ "$CODING_BIN/pg_ctl" -D "$CODING_TMP/data" -m immediate -w stop >/dev/null 2>&1 || true; }
trap cleanup EXIT
if [[ ${1:-} == --pilot-only && $# == 2 ]]; then
 python3 "$CODING_ROOT/tools/coding-review/pilot_fixture.py" "$2" "$CODING_TMP"
elif [[ $# == 0 ]]; then
 python3 "$CODING_ROOT/tools/dual-review/test_online_import.py" --database-fixture "$CODING_TMP"
else
 printf 'Usage: run-coding-local.sh [--pilot-only PRIVATE_MANIFEST]\n' >&2
 exit 2
fi
"$CODING_BIN/initdb" -D "$CODING_TMP/data" -U "$PGUSER" -A trust --no-locale --encoding=UTF8 >"$CODING_TMP/init.log"
"$CODING_BIN/pg_ctl" -D "$CODING_TMP/data" -l "$CODING_TMP/server.log" -o "-k $CODING_TMP -p $PGPORT -c listen_addresses=''" -w start >"$CODING_TMP/start.log"
run(){ if ! "$CODING_BIN/psql" -X -v ON_ERROR_STOP=1 -f "$1" >"$CODING_TMP/$2.log" 2>&1; then tail -n 55 "$CODING_TMP/$2.log"; exit 1; fi; }
run "$CODING_ROOT/tests/database/bootstrap.sql" bootstrap
run "$CODING_ROOT/supabase/migrations/202609120001_catalog.sql" catalog
run "$CODING_ROOT/supabase/coding-review.sql" coding
run "$CODING_ROOT/supabase/validation-review.sql" validation
run "$CODING_ROOT/supabase/moderator-applications.sql" moderator-schema
run "$CODING_ROOT/supabase/validation-decisions.sql" validation-decisions-schema
run "$CODING_ROOT/supabase/term-proposals.sql" term-proposals-schema
run "$CODING_ROOT/supabase/validation-kind-overrides.sql" kind-overrides-schema
run "$CODING_ROOT/supabase/definition-disputes.sql" definition-disputes-schema
run "$CODING_ROOT/supabase/validation-held-terms.sql" held-terms-schema
run "$CODING_ROOT/supabase/ai-label-summaries.sql" ai-labels-schema
run "$CODING_ROOT/supabase/class-review-counts.sql" class-reviews-schema
run "$CODING_ROOT/supabase/research-grade.sql" research-grade-schema
run "$CODING_ROOT/supabase/vocabulary-updates.sql" vocabulary-updates-schema
run "$CODING_ROOT/supabase/definition-changes-without-article.sql" definition-changes-schema
run "$CODING_ROOT/supabase/contributed-definitions.sql" contributed-definitions-schema
run "$CODING_ROOT/supabase/human-labels-any-source-tier.sql" human-labels-schema
run "$CODING_ROOT/supabase/moderators-review-term-proposals.sql" moderators-terms-schema
run "$CODING_ROOT/supabase/contributor-profiles.sql" contributor-profiles-schema
run "$CODING_ROOT/supabase/article-human-reviews.sql" article-human-reviews-schema
run "$CODING_ROOT/supabase/profile-current-label-types.sql" profile-kinds-schema
run "$CODING_TMP/seed.sql" seed
if [[ ${1:-} == --pilot-only ]]; then
 run "$CODING_TMP/pilot-rollback.sql" pilot-rollback
 printf 'PASS actual pilot originals import, disabled pool and rollback; zero accounts/source text\n'
 printf 'Disposable local logs: %s\n' "$CODING_TMP"
 exit 0
fi
run "$CODING_TMP/import.sql" import
python3 "$CODING_ROOT/tools/coding-review/test_reconcile_catalog.py" --database-fixture "$CODING_TMP"
"$CODING_BIN/psql" -X -A -t -v ON_ERROR_STOP=1 -f "$CODING_TMP/catalog-comparison.sql" >"$CODING_TMP/catalog-comparison.log" 2>&1
python3 "$CODING_ROOT/tools/coding-review/test_reconcile_catalog.py" --check-result "$CODING_TMP/catalog-comparison.log"
run "$CODING_TMP/atomic.sql" atomic
printf 'PASS coding import mid-batch failure atomicity\n'
run "$CODING_ROOT/tests/database/validation-review.sql" validation-regression
run "$CODING_ROOT/tests/database/validation-decisions.sql" validation-decisions-regression
printf 'PASS quick validation decisions/security (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/validation-decisions-regression.log")"
run "$CODING_ROOT/tests/database/moderator-applications.sql" moderator-regression
printf 'PASS moderator applications/operator security (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/moderator-regression.log")"
run "$CODING_ROOT/tests/database/term-proposals.sql" term-proposals-regression
printf 'PASS term proposals/operator review (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/term-proposals-regression.log")"
run "$CODING_ROOT/tests/database/validation-kind-overrides.sql" kind-overrides-regression
printf 'PASS reviewer type changes (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/kind-overrides-regression.log")"
run "$CODING_ROOT/tests/database/definition-disputes.sql" definition-disputes-regression
printf 'PASS definition disputes (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/definition-disputes-regression.log")"
run "$CODING_ROOT/tests/database/validation-held-terms.sql" held-terms-regression
printf 'PASS held terms for reviewers (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/held-terms-regression.log")"
run "$CODING_ROOT/tests/database/ai-label-summaries.sql" ai-labels-regression
printf 'PASS AI label summaries and review map (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/ai-labels-regression.log")"
run "$CODING_ROOT/tests/database/class-review-counts.sql" class-reviews-regression
printf 'PASS class review counts (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/class-reviews-regression.log")"
run "$CODING_ROOT/tests/database/research-grade.sql" research-grade-regression
printf 'PASS research grade (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/research-grade-regression.log")"
run "$CODING_ROOT/tests/database/vocabulary-updates.sql" vocabulary-updates-regression
printf 'PASS vocabulary updates (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/vocabulary-updates-regression.log")"
run "$CODING_ROOT/tests/database/definition-changes-without-article.sql" definition-changes-regression
printf 'PASS definition changes from the Terms page (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/definition-changes-regression.log")"
run "$CODING_ROOT/tests/database/contributed-definitions.sql" contributed-definitions-regression
printf 'PASS contributed definitions (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/contributed-definitions-regression.log")"
run "$CODING_ROOT/tests/database/human-labels-any-source-tier.sql" human-labels-regression
printf 'PASS human labels on any source tier (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/human-labels-regression.log")"
run "$CODING_ROOT/tests/database/moderators-review-term-proposals.sql" moderators-terms-regression
printf 'PASS moderators review term proposals (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/moderators-terms-regression.log")"
run "$CODING_ROOT/tests/database/contributor-profiles.sql" contributor-profiles-regression
printf 'PASS contributor profiles (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/contributor-profiles-regression.log")"
run "$CODING_ROOT/tests/database/article-human-reviews.sql" article-human-reviews-regression
printf 'PASS article human reviews (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/article-human-reviews-regression.log")"
printf 'PASS validation SQL/security regression (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/validation-regression.log")"
run "$CODING_ROOT/tests/database/coding-review.sql" regression
printf 'PASS coding SQL/security regression (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/regression.log")"
CODING_CHANGED_MANIFEST="$CODING_TMP/changed-manifest.json" PG_BINDIR="$CODING_BIN" bash "$CODING_ROOT/tests/database/coding-concurrency.sh"
run "$CODING_TMP/unlinked-seed.sql" unlinked-seed
run "$CODING_TMP/unlinked-import.sql" unlinked-import
run "$CODING_ROOT/tests/database/coding-no-url.sql" no-url
printf 'PASS coding missing-URL SQL contract (%s assertions)\n' "$(awk '/PASS:/{n++} END{print n+0}' "$CODING_TMP/no-url.log")"
# Separate database: concurrency fixtures must not affect the older harness's
# exact global-history counts or its article-version supersession exercises.
"$CODING_BIN/createdb" validation_concurrency
(
 export PGDATABASE=validation_concurrency
 sed '/^create role /d' "$CODING_ROOT/tests/database/bootstrap.sql" > "$CODING_TMP/validation-bootstrap.sql"
 run "$CODING_TMP/validation-bootstrap.sql" validation-concurrency-bootstrap
 run "$CODING_ROOT/supabase/migrations/202609120001_catalog.sql" validation-concurrency-catalog
 run "$CODING_ROOT/supabase/coding-review.sql" validation-concurrency-coding
 run "$CODING_ROOT/supabase/validation-review.sql" validation-concurrency-schema
 run "$CODING_TMP/seed.sql" validation-concurrency-seed
 run "$CODING_TMP/import.sql" validation-concurrency-import
 PG_BINDIR="$CODING_BIN" bash "$CODING_ROOT/tests/database/validation-concurrency.sh"
)
printf 'Disposable local logs: %s\n' "$CODING_TMP"
