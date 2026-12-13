#!/usr/bin/env python3
"""Local-only fixture for run-pool-import-local.sh: seed the catalog articles named in
prepared batches, make commit-mode copies of the batches, and write the verify script."""
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'dual-review'))
from prepare_online import canonical  # noqa: E402


def main(batch_dir, tmp):
    batch_dir, tmp = pathlib.Path(batch_dir), pathlib.Path(tmp)
    records, total = [], 0
    for path in sorted(batch_dir.glob('batch-*.sql')):
        text = path.read_text()
        tag = re.search(r'import_coding\((\$coding_[0-9a-f]+\$)', text).group(1)
        manifest = json.loads(text.split(tag)[1])
        for item in manifest['items']:
            records.append({k: v for k, v in item['citation'].items() if v is not None})
        total += len(manifest['items'])
        assert text.rstrip().endswith(('rollback;', 'commit;'))
        (tmp / f'commit-{path.name}').write_text(re.sub(r'(rollback|commit);\s*$', 'commit;\n', text))
    (tmp / 'seed.sql').write_text("select catalog_private.seed_catalog(convert_from(decode('" + canonical(records).encode().hex() + "','hex'),'UTF8')::jsonb);\n")
    (tmp / 'verify.sql').write_text(f"""\\set ON_ERROR_STOP on
do $$ begin
 if (select count(*) from catalog_private.coding_items where current)<>{total}
 or (select count(*) from catalog_private.coding_ai)<>{2 * total}
 or (select count(*) from catalog_private.validation_pool where enabled)<>{total}
 or exists(select 1 from catalog_private.coding_items where payload->'source' ? 'text')
 then raise exception 'Pool import totals differ'; end if;
end $$;
begin;
insert into auth.users(id,email) values('10000000-0000-0000-0000-0000000000f1','pool-reviewer@example.test');
set role authenticated;
select set_config('request.jwt.claims','{{"sub":"10000000-0000-0000-0000-0000000000f1"}}',true);
do $$ declare t jsonb:=public.claim_validation_task(); begin
 if t is null or jsonb_array_length(t->'ai_assessments')<>2 or not (t->'method'->'vocabulary' ? 'Shaping') then raise exception 'Reviewer could not claim an imported article'; end if;
 raise notice 'POOL_OK {total} articles, {2 * total} AI reviews, pool enabled; reviewer claimed % with % AI reviews', t->>'article_id', jsonb_array_length(t->'ai_assessments');
end $$;
rollback;
""")
    print(json.dumps({'local_fixture_articles': total, 'hosted_connection': False}))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: pool_import_fixture.py BATCH_DIR TMP_DIR')
    main(sys.argv[1], sys.argv[2])
