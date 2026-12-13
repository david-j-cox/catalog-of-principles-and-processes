#!/usr/bin/env bash
# Load prepared pool-import batches into the HOSTED database, one transaction per batch,
# in order. Requires David's explicit approval before each use. Stops at the first error;
# finished batches are recorded in DONE_FILE so a rerun resumes after the last success.
# Usage: run_pool_import.sh BATCH_DIR [FIRST LAST]
set -euo pipefail
DIR=$(cd "$1" && pwd); FIRST=${2:-1}; LAST=${3:-99999}
CLI=${SUPABASE_CLI:-/private/tmp/catalog-hosted-20261204/supabase-cli/supabase}
REF=xwnyfpzepbwqnghsjqwm
DONE_FILE="$DIR/done.txt"; touch "$DONE_FILE"
WORK=$(mktemp -d "$DIR/.run.XXXXXX")
for f in "$DIR"/batch-*.sql; do
  name=$(basename "$f" .sql); i=$((10#${name#batch-}))
  (( i < FIRST || i > LAST )) && continue
  grep -qx "$name" "$DONE_FILE" && continue
  sed -E '$ s/^(rollback|commit);$/commit;/' "$f" > "$WORK/$name.sql"
  out=$("$CLI" db query --linked --project-ref "$REF" --file "$WORK/$name.sql" 2>&1) || { echo "FAIL $name"; echo "$out" | tail -5; exit 1; }
  if ! grep -q '"items_inserted"' <<<"$out"; then echo "FAIL $name (no import result)"; echo "$out" | tail -5; exit 1; fi
  echo "$name" >> "$DONE_FILE"
  echo "OK $name $(grep -o '"items_inserted": *[0-9]*' <<<"$out" | head -1)"
  rm -f "$WORK/$name.sql"
done
rmdir "$WORK" 2>/dev/null || true
echo "DONE $(wc -l < "$DONE_FILE") batches recorded in $DONE_FILE"
