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
  # Network errors (no database answer) are retried; before each retry, check whether the
  # batch already committed so a batch is never loaded twice. Database errors stop the run.
  attempt=0
  while :; do
    attempt=$((attempt+1))
    out=$("$CLI" db query --linked --project-ref "$REF" --file "$WORK/$name.sql" 2>&1) && grep -q '"items_inserted"' <<<"$out" && break
    if grep -q 'Transport error\|timed out\|connection reset\|50[234]' <<<"$out" && (( attempt < 4 )); then
      ids=$(python3 -I -c "import json,sys;b=json.load(open(sys.argv[1]))['batches'][int(sys.argv[2])-1];print(','.join(\"'\"+x+\"'\" for x in b))" "$DIR/articles.json" "$i")
      landed=$("$CLI" db query --linked --project-ref "$REF" "select count(*) as landed from catalog_private.coding_items where current and article_id::text in ($ids)" 2>&1 | grep -o '"landed": *[0-9]*' | grep -o '[0-9]*$' || true)
      if [[ -n "$landed" && "$landed" -gt 0 ]]; then out='"items_inserted": (already committed)'; break; fi
      echo "RETRY $name after network error (attempt $attempt)"; sleep $((attempt * 15)); continue
    fi
    echo "FAIL $name"; echo "$out" | tail -5; exit 1
  done
  echo "$name" >> "$DONE_FILE"
  echo "OK $name $(grep -o '"items_inserted": *[0-9]*' <<<"$out" | head -1)"
  rm -f "$WORK/$name.sql"
done
rmdir "$WORK" 2>/dev/null || true
echo "DONE $(wc -l < "$DONE_FILE") batches recorded in $DONE_FILE"
