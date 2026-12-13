#!/usr/bin/env python3
"""Prepare size-bounded import batches that load every reviewable article into the
validation pool (David, 2026-12-13). Never connects to a database.

Eligible: both independent AI passes present and current, evidence tier in --tiers,
article present in the hosted snapshot, not excluded, no current coding item, and the
ten catalog citation fields equal to the hosted values (import_coding re-checks all
of this and rolls back the whole batch on any difference). Each item is built by
prepare_online.build_item, the same sealed-artifact checks used for the 20-article
pilot. No AI judgment, identity, source or method byte is changed. Links only: no
source text is copied and no users are assigned.

Each batch file runs one transaction: import_coding, then release exactly the
imported bindings into the pool, then a count check, then COMMIT or ROLLBACK.
"""
import argparse
import json
import os
import pathlib
import secrets
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'dual-review'))
from prepare_online import build_item, canonical  # noqa: E402
from review import Review, require  # noqa: E402

CITATION_FIELDS = ['title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'url', 'doi']


def eligible(review, rows, snapshot, tiers):
    """Yield (article_id, reason) for every candidate; reason None means eligible."""
    for aid in sorted(set(rows['A']) & set(rows['B'])):
        hosted = snapshot.get(aid)
        if hosted is None:
            yield aid, 'not in hosted catalog'
            continue
        if hosted['excluded']:
            yield aid, 'excluded in hosted catalog'
            continue
        if hosted['has_item']:
            yield aid, 'already loaded'
            continue
        try:
            source = review.source(aid)
        except Exception as error:  # integrity or tier problems hold the article
            yield aid, f'source check failed: {error}'
            continue
        if source['evidence_tier'] not in tiers:
            yield aid, f'tier {source["evidence_tier"]}'
            continue
        cite = hosted['cite'] or {}
        if source['citation'].get('id') != aid or any(source['citation'].get(f) != cite.get(f) for f in CITATION_FIELDS):
            yield aid, 'citation differs from hosted catalog'
            continue
        yield aid, None


def batch_sql(items, mode):
    require(mode in ('rollback', 'commit'), 'Invalid transaction mode')
    manifest = canonical({'schema_version': 1, 'items': items})
    tag = '$coding_' + secrets.token_hex(8) + '$'
    require(tag not in manifest, 'Quote tag collision')
    n = len(items)
    return f"""-- PRIVATE coding import + pool release; owner connection only. {n} articles. Mode: {mode}.
begin;
create temp table pool_import_result on commit drop as select catalog_private.import_coding({tag}{manifest}{tag}) as result;
insert into catalog_private.validation_pool(binding_key,enabled)
 select ci.binding_key,true from catalog_private.coding_items ci join pool_import_result r on ci.manifest_hash=r.result->>'manifest_hash'
 on conflict (binding_key) do nothing;
do $check$ declare h text:=(select result->>'manifest_hash' from pool_import_result); begin
 if (select (result->>'items_inserted')::int from pool_import_result)<>{n}
 or (select count(*) from catalog_private.coding_items where manifest_hash=h and current)<>{n}
 or (select count(*) from catalog_private.coding_ai a join catalog_private.coding_items ci using(binding_key) where ci.manifest_hash=h)<>{2 * n}
 or (select count(*) from catalog_private.validation_pool p join catalog_private.coding_items ci using(binding_key) where ci.manifest_hash=h and p.enabled)<>{n}
 or exists(select 1 from catalog_private.coding_items where manifest_hash=h and payload->'source' ? 'text')
 or exists(select 1 from catalog_private.coding_tasks t join catalog_private.coding_items ci using(binding_key) where ci.manifest_hash=h)
 then raise exception 'Pool import batch counts differ'; end if;
end $check$;
select result from pool_import_result;
{mode};
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, required=True, help='Checkout holding data.json and evidence/ (read only)')
    parser.add_argument('--snapshot', type=pathlib.Path, required=True, help='Read-only hosted snapshot JSON')
    parser.add_argument('--out', type=pathlib.Path, required=True, help='New private output directory')
    parser.add_argument('--tiers', default='full_text,ocr_text,verified_abstract')
    parser.add_argument('--max-bytes', type=int, default=3_000_000)
    parser.add_argument('--mode', choices=['rollback', 'commit'], default='rollback')
    parser.add_argument('--limit', type=int, default=0, help='Stop after this many eligible articles (0 = all)')
    args = parser.parse_args()
    tiers = set(args.tiers.split(','))
    snapshot = json.loads(args.snapshot.read_text())
    review = Review(args.root, None, integrity=True)
    rows, invalid = review.assessments()
    args.out.mkdir(mode=0o700)
    reasons, items, seen = {}, [], set()
    for aid, reason in eligible(review, rows, snapshot, tiers):
        if reason is None:
            try:
                items.append(build_item(review, rows, {'uuid': aid, 'article_version': snapshot[aid]['version'], 'user_ids': []}, seen))
            except Exception as error:
                reason = f'artifact check failed: {error}'
        if reason:
            key = reason.split(':')[0]
            reasons.setdefault(key, []).append(aid)
        if args.limit and len(items) >= args.limit:
            break
    # Same guard as prepare(): reject if the method or sources changed during preparation.
    latest = Review(args.root, None, integrity=True)
    require(latest.hashes == review.hashes, 'Scientific method changed during preparation')
    batches, current, size = [], [], 0
    for item in items:
        n = len(canonical(item).encode())
        require(n < args.max_bytes, f'Single item exceeds batch limit: {item["article_id"]}')
        if current and size + n > args.max_bytes:
            batches.append(current); current, size = [], 0
        current.append(item); size += n
    if current:
        batches.append(current)
    for i, batch in enumerate(batches, 1):
        path = args.out / f'batch-{i:04d}.sql'
        with open(path, 'x', encoding='utf8', opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
            stream.write(batch_sql(batch, args.mode))
    (args.out / 'articles.json').write_text(json.dumps({'batches': [[it['article_id'] for it in b] for b in batches]}))
    (args.out / 'held.json').write_text(json.dumps(reasons, indent=1))
    summary = {'eligible_prepared': len(items), 'batches': len(batches), 'mode': args.mode, 'max_bytes': args.max_bytes,
               'held': {k: len(v) for k, v in sorted(reasons.items())}, 'invalid_or_stale_artifacts': len(invalid),
               'source_text_items': sum('text' in it['source'] for it in items), 'tasks': 0, 'executed': False}
    (args.out / 'summary.json').write_text(json.dumps(summary, indent=1))
    print(json.dumps(summary, indent=1))


if __name__ == '__main__':
    main()
