'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const records = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data.json'), 'utf8'));
const prepared = records;
const payload = JSON.stringify(prepared);
const delimiter = '$catalog_fixture_payload$';
if (payload.includes(delimiter)) throw new Error('Test SQL delimiter occurs in catalog content');
const expectedVisible = prepared.filter(record => !record.excluded).length;
const sql = `
\\timing on
begin;
create temp table catalog_fixture_input as select ${delimiter}${payload}${delimiter}::jsonb payload;
create temp table catalog_fixture_ids as select (rec->>'id')::uuid id
  from catalog_fixture_input, jsonb_array_elements(payload) rec;
select catalog_private.seed_catalog(payload) from catalog_fixture_input;
do $$ begin
  if (select count(*) from catalog_private.articles a join catalog_fixture_ids f using(id)) <> ${prepared.length}
     then raise exception 'Full catalog import count mismatch'; end if;
  if (select count(*) from jsonb_array_elements(public.catalog_index()) a join catalog_fixture_ids f on f.id=(a->>'id')::uuid) <> ${expectedVisible}
     then raise exception 'Full catalog public index count mismatch'; end if;
  if exists(select 1 from catalog_private.reviews r join catalog_fixture_ids f on r.article_id=f.id)
     then raise exception 'Import created authenticated reviews'; end if;
  if (select count(*) from catalog_private.revisions r join catalog_fixture_ids f on r.article_id=f.id) <> ${prepared.length}
     then raise exception 'Import revision count mismatch'; end if;
  if (select sum(a.legacy_review_count) from catalog_private.articles a join catalog_fixture_ids f using(id)) <> ${prepared.reduce((n,r) => n + (r.signoffs || []).length, 0)}
     then raise exception 'Legacy count mismatch'; end if;
  if exists(select 1 from catalog_fixture_input, jsonb_array_elements(payload) rec
    left join catalog_private.articles a on a.id=(rec->>'id')::uuid
    where rec is distinct from (jsonb_build_object('id',a.id)||a.data||a.legacy_provenance))
     then raise exception 'Imported content differs from source'; end if;
  if public.catalog_index() is distinct from (select coalesce(jsonb_agg(catalog_private.public_article(a,true)
    order by a.created_at,a.id),'[]'::jsonb) from catalog_private.articles a where not a.excluded)
     then raise exception 'Set-based index differs from canonical article projection'; end if;
end $$;
select encode(sha256(convert_to(string_agg(encode(sha256(convert_to(rec::text,'UTF8')),'hex'),''
  order by rec->>'id'),'UTF8')),'hex') as source_records_sha256
  from catalog_fixture_input, jsonb_array_elements(payload) rec;
select catalog_private.seed_catalog(payload) as exact_repeat from catalog_fixture_input;
select jsonb_array_length(public.catalog_search('reinforcement')) as search_matches;
rollback;
`;
const result = spawnSync(process.env.PG_BINDIR ? path.join(process.env.PG_BINDIR, 'psql') : 'psql',
  ['-X', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', maxBuffer: 1024 * 1024 });
process.stdout.write(result.stdout || '');
process.stderr.write(result.stderr || '');
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
console.log(`PASS: actual UUID catalog import (${prepared.length} records, ${expectedVisible} public), exact repeat, search, and rollback`);
