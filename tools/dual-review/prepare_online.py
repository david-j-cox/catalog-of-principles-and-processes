#!/usr/bin/env python3
"""Prepare private owner SQL without contacting services. Rollback by default."""
import argparse
import datetime
import ipaddress
import json
import os
import pathlib
import re
import urllib.parse
import uuid
from review import Review, BINDINGS, CITATION, ROOT, digest, load, require


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def public_link(value):
    if not value:
        return None
    require(isinstance(value, str) and not any(c.isspace() or ord(c)<32 for c in value), 'Invalid primary source URL')
    parsed = urllib.parse.urlsplit(value)
    require(parsed.scheme in ('https', 'http') and parsed.hostname and not parsed.username and not parsed.password, 'Invalid primary source URL')
    host = parsed.hostname.lower()
    require(host not in ('localhost',) and not host.endswith(('.localhost', '.local', '.internal')), 'Private source URL')
    try:
        require(ipaddress.ip_address(host).is_global, 'Private source URL')
    except ValueError as error:
        # require also raises ValueError; distinguish DNS hostnames from IPs.
        if host.replace('.', '').isdigit() or ':' in host:
            raise error
    return value


def reject_local_pointers(value):
    """Reject, never redact, an original review that could expose local files."""
    if isinstance(value, str):
        require(not re.search(r"file://|(?:^|[\s\"'(])/(?:Users|private|home|tmp|var|Volumes|mnt|opt|etc)/|(?:^|[^\w])[A-Za-z]:[\\/]|\\\\[A-Za-z0-9_.-]+[\\/]", value, re.IGNORECASE), 'Original AI review contains a local filesystem pointer; hold unchanged')
    elif isinstance(value, dict):
        for item in value.values():
            reject_local_pointers(item)
    elif isinstance(value, list):
        for item in value:
            reject_local_pointers(item)


def _invalid(review, answer, assignment):
    try:
        review.validate(answer, assignment)
        return False
    except (ValueError, KeyError, TypeError):
        return True


def build_item(review, rows, entry, seen):
    """Build one exact import item from the original sealed A/B artifacts; raises on any mismatch."""
    require(set(entry) <= {'uuid', 'article_version', 'user_ids', 'expected_current', 'redistribution'} and {'uuid', 'article_version', 'user_ids'} <= set(entry), 'Invalid import plan fields')
    aid = entry['uuid']
    require(str(uuid.UUID(aid)) == aid and aid not in seen and aid in review.records, 'Unknown/duplicate canonical UUID')
    seen.add(aid)
    require(type(entry['article_version']) is int and 0 < entry['article_version'] < 2147483648, 'Explicit current catalog version required')
    users = entry['user_ids']
    require(isinstance(users, list) and len(users) == len(set(users)) and all(str(uuid.UUID(user)) == user for user in users), 'Explicit distinct Auth UUIDs required')
    previous = entry.get('expected_current')
    require(previous is None or (isinstance(previous, str) and len(previous) == 64 and all(c in '0123456789abcdef' for c in previous)), 'Invalid expected current binding')
    source = review.source(aid)
    bound = {key: source[key] for key in BINDINGS}
    bound['article_version'] = entry['article_version']
    key = digest(bound)
    assessments = []
    for stage in ('A', 'B'):
        require(aid in rows[stage], f'Missing current independent {stage} assessment: {aid}')
        row = rows[stage][aid]
        reject_local_pointers(row)
        artifact = load(review.runtime / 'reviews' / stage / f'{aid}-{digest(row)[:16]}.json')
        assignment = artifact['assignment']
        packet_dir = review.runtime / 'packets' / assignment['assignment_id']
        require(load(packet_dir / 'assignment.json') == assignment, 'Original assignment receipt mismatch')
        packet = load(packet_dir / 'packet.json')
        require(packet and load(packet_dir / 'packet-seal.json')['sha256'] == digest(packet), 'Original packet seal mismatch')
        require(packet['assignment'] == assignment, 'Original packet assignment mismatch')
        for payload, hash_key in [('protocol', 'protocol_hash'), ('codebook', 'codebook_hash'), ('vocabulary', 'vocabulary_hash')]:
            require(digest(packet[payload]) == review.hashes[hash_key] == assignment[hash_key], 'Stale original scientific method')
        matching = [record for record in packet['records'] if record['uuid'] == aid]
        require(len(matching) == 1 and matching[0] == source, 'Original packet evidence differs from current source')
        receipt = load(review.runtime / 'executions' / assignment['assignment_id'] / 'receipt.json')
        require(receipt and receipt['reviewer_id'] == row['reviewer_id'] and receipt['status'] in ('complete', 'partial_rejected', 'failed'), 'Actual successful reviewer receipt required')
        recovered = receipt['status'] == 'failed'
        if recovered:
            # David, 2026-12-14: a run marked failed only because other articles' answers broke a
            # coding rule at ingest. Accept this article's answer only if it is present unchanged in
            # the run's own output and passes full validation; the original receipt is untouched.
            require('ingest' in str(receipt.get('error', '')) and 'ValueError' in str(receipt.get('error', '')), 'Actual successful reviewer receipt required')
            output = packet_dir / 'output.jsonl'
            answers = [json.loads(line) for line in output.read_text().splitlines() if line.strip()] if output.is_file() else []
            require(sum(1 for answer in answers if answer.get('uuid') == aid) == 1 and row in answers, 'Actual successful reviewer receipt required')
            review.validate(row, assignment)
            require(any(answer != row and _invalid(review, answer, assignment) for answer in answers), 'Actual successful reviewer receipt required')
        threads = receipt.get('thread_ids', [])
        require(len(threads) == 1 and isinstance(threads[0], str) and threads[0], 'Actual reviewer thread identity required')
        assessments.append({'review_bytes': canonical(row), 'review_hash': digest(row), 'assignment': assignment,
                            'reviewer_id': row['reviewer_id'], 'thread_id': threads[0]})
        if recovered:
            assessments[-1]['recovered_from_failed_run'] = True
    require(assessments[0]['reviewer_id'] != assessments[1]['reviewer_id'] and assessments[0]['thread_id'] != assessments[1]['thread_id'] and assessments[0]['assignment']['assignment_id'] != assessments[1]['assignment']['assignment_id'], 'Independent reviewer identities required')
    index = review.index.get(aid, {})
    link = public_link(index.get('source_url') or source['citation'].get('url'))
    access = entry.get('redistribution', {'allowed': False, 'license': None})
    require(isinstance(access, dict) and set(access) <= {'allowed', 'license', 'evidence_hash'} and type(access.get('allowed')) is bool, 'Explicit redistribution decision required')
    display = {'url': link, 'tier': source['evidence_tier'],
               'coverage': f"AI packet contained {len(source['evidence'])} characters at tier {source['evidence_tier']}; human source access must be recorded separately.",
               'redistribution': {'allowed': False, 'license': None}}
    if access['allowed']:
        require(access.get('evidence_hash') == source['evidence_hash'] and isinstance(access.get('license'), str) and access['license'].strip(), 'Redistribution requires exact evidence hash and explicit license/permission')
        display.update(text=source['evidence'], redistribution=access)
    else:
        require(not access.get('license') and not access.get('evidence_hash'), 'Conflicting redistribution declaration')
    item = {'binding_key': key, 'binding_bytes': canonical(bound), 'article_id': aid,
                  'article_version': entry['article_version'], 'citation': source['citation'],
                  'source': display, 'method_bytes': {'protocol': canonical(review.protocol), 'codebook': canonical(review.codebook), 'vocabulary': canonical(review.vocab)},
                  'assessments': assessments, 'user_ids': users, 'expected_current': previous}
    if access['allowed']:
        item['source_evidence_bytes'] = canonical({'text': source['evidence'], 'tier': source['evidence_tier'], 'source': source['source']})
    return item


def prepare(plan, root=ROOT, runtime=None):
    require(set(plan) == {'schema_version', 'articles'} and plan['schema_version'] == 1, 'Unsupported coding import plan')
    require(isinstance(plan['articles'], list) and 0 < len(plan['articles']) <= 1000, 'Plan must contain 1..1000 articles')
    review = Review(root, runtime, integrity=True)
    rows, invalid = review.assessments()
    items, seen = [], set()
    for entry in plan['articles']:
        items.append(build_item(review, rows, entry, seen))
    # Concurrent source/method updates are expected; reject instead of preparing stale bindings.
    latest = Review(root, runtime, integrity=True)
    require(latest.hashes == review.hashes, 'Scientific method changed during preparation')
    for item in items:
        current = latest.source(item['article_id'])
        require(all(current[k] == json.loads(item['binding_bytes'])[k] for k in BINDINGS), 'Source/citation changed during preparation')
    manifest = {'schema_version': 1, 'prepared_at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'items': items, 'invalid_or_stale_artifacts_not_imported': len(invalid)}
    require(len(canonical(manifest).encode()) <= 67108864, 'Private import exceeds 64 MiB; use smaller explicit batches')
    return manifest


def sql(manifest, mode='rollback'):
    require(mode in ('rollback', 'commit'), 'Invalid transaction mode')
    # A hex byte literal prevents any user source text from becoming SQL syntax.
    encoded = canonical(manifest).encode().hex()
    return f"-- PRIVATE coding import; owner connection only. Prepared, never executed.\nbegin;\nselect catalog_private.import_coding(convert_from(decode('{encoded}','hex'),'UTF8'));\n{mode};\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', required=True)
    parser.add_argument('--root', type=pathlib.Path, default=ROOT)
    parser.add_argument('--runtime', type=pathlib.Path)
    parser.add_argument('--out', type=pathlib.Path, help='Private SQL output; omitted means validation-only dry-run')
    parser.add_argument('--mode', choices=['rollback', 'commit'], default='rollback')
    args = parser.parse_args()
    manifest = prepare(load(pathlib.Path(args.plan)), args.root, args.runtime)
    if args.out:
        output = args.out.resolve()
        require(not output.is_relative_to((args.root / 'dist').resolve()), 'Never write private coding material into release assets')
        with open(output, 'x', encoding='utf8', opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
            stream.write(sql(manifest, args.mode))
    print(json.dumps({'prepared': len(manifest['items']), 'tasks': sum(len(i['user_ids']) for i in manifest['items']),
                      'mode': args.mode, 'executed': False, 'invalid_or_stale_artifacts_not_imported': manifest['invalid_or_stale_artifacts_not_imported'], 'source_text_items': sum('text' in i['source'] for i in manifest['items'])}))


if __name__ == '__main__':
    main()
