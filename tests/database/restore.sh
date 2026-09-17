#!/usr/bin/env bash
set -euo pipefail
DB_RESTORE_BIN=${PG_BINDIR:-$(pg_config --bindir)}
DB_RESTORE_TMP=$(mktemp -d /tmp/catalog-restore.XXXXXX)
DB_RESTORE_FINGERPRINT="select md5(jsonb_build_object(
  'index',public.catalog_index(),'contributors',public.catalog_contributors(),
  'articles',(select jsonb_agg(to_jsonb(a) order by a.id) from catalog_private.articles a),
  'proposals',(select jsonb_agg(to_jsonb(p) order by p.id) from catalog_private.proposals p),
  'profiles',(select jsonb_agg(to_jsonb(p) order by p.user_id) from catalog_private.profiles p),
  'reviews',(select jsonb_agg(to_jsonb(r) order by r.id) from catalog_private.reviews r),
  'revisions',(select jsonb_agg(to_jsonb(r) order by r.article_id,r.version) from catalog_private.revisions r),
  'moderators',(select jsonb_agg(to_jsonb(m) order by m.user_id) from catalog_private.moderators m))::text)"
DB_RESTORE_BEFORE=$("$DB_RESTORE_BIN/psql" -XAtq -v ON_ERROR_STOP=1 -c "$DB_RESTORE_FINGERPRINT")
# Auth here contains only disposable stubs; hosted Supabase Auth needs its own supported backup procedure.
"$DB_RESTORE_BIN/pg_dump" --format=custom --schema=auth --schema=public --schema=catalog_private \
  --file="$DB_RESTORE_TMP/catalog.dump"
"$DB_RESTORE_BIN/createdb" catalog_restore
"$DB_RESTORE_BIN/pg_restore" --clean --if-exists --exit-on-error --no-owner --dbname=catalog_restore \
  "$DB_RESTORE_TMP/catalog.dump" >"$DB_RESTORE_TMP/restore.log" 2>&1 || {
  cat "$DB_RESTORE_TMP/restore.log"; exit 1;
}
DB_RESTORE_AFTER=$("$DB_RESTORE_BIN/psql" -XAtq -v ON_ERROR_STOP=1 --dbname=catalog_restore -c "$DB_RESTORE_FINGERPRINT")
[[ "$DB_RESTORE_BEFORE" == "$DB_RESTORE_AFTER" ]] || { printf 'FAIL: restored catalog differs\n'; exit 1; }
"$DB_RESTORE_BIN/psql" -Xq -v ON_ERROR_STOP=1 --dbname=catalog_restore <<'SQL'
begin;
set local role anon;
select jsonb_array_length(public.catalog_index()) as restored_public_articles;
do $$ begin
  begin
    perform 1 from catalog_private.profiles;
    raise exception 'Restored anonymous profile access unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
SQL
printf 'PASS: full schema/data restore preserves all catalog state and anonymous permissions; fingerprint %s; artifacts %s\n' "$DB_RESTORE_AFTER" "$DB_RESTORE_TMP"
