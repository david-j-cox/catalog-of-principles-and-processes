"""Offline authoritative preparation of one narrowly scoped blind partial retry.

No model/network calls or scientific staging. Node must additionally enforce its
single executor, shared durable retry budget, cancellation and live group checks.
"""
import copy
import datetime
import json
import os
import pathlib
import re
import stat
import uuid

from review import BINDINGS, digest, require

FAMILY = 'single_duplicate_affirmative_term'
MAX_BYTES = 16 * 1024 * 1024
BENIGN = re.compile(r"^(Reading additional input from stdin\.\.\.|\S+\s+WARN codex_skills::interface: ignoring interface\.icon_(small|large): icon path with '\.\.' must resolve under plugin assets\/\s*)$")


def _pairs(items):
    out = {}
    for key, value in items:
        require(key not in out, 'Duplicate JSON object key')
        out[key] = value
    return out


def _json(raw):
    try:
        return json.loads(raw.decode('utf8'), object_pairs_hook=_pairs,
                          parse_constant=lambda _: (_ for _ in ()).throw(ValueError('Nonfinite JSON number')))
    except (UnicodeError, RecursionError, json.JSONDecodeError) as error:
        raise ValueError('Invalid complete UTF8 JSON artifact') from error


def _root(review):
    return pathlib.Path(review.root).resolve()


def _relative(review, path):
    root = _root(review)
    lexical = pathlib.Path(path).absolute()
    original_root = pathlib.Path(review.root).absolute()
    if lexical.is_relative_to(original_root):
        lexical = root / lexical.relative_to(original_root)
    require(lexical.is_relative_to(root) and '..' not in lexical.parts, 'Artifact path outside repository')
    return lexical.relative_to(root)


def _dir(review, path):
    """Walk using openat/O_NOFOLLOW, including parents; never resolve links."""
    relative = _relative(review, path)
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(_root(review), flags)
    try:
        for part in relative.parts:
            following = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = following
        return fd
    except BaseException:
        os.close(fd)
        raise


def _read(review, path, hashes, max_bytes=MAX_BYTES):
    relative = _relative(review, path)
    parent = _dir(review, _root(review) / relative.parent)
    try:
        fd = os.open(relative.name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
    except BaseException:
        os.close(parent)
        raise
    try:
        before = os.fstat(fd)
        require(stat.S_ISREG(before.st_mode) and before.st_size <= max_bytes, 'Nonregular or oversized partial artifact')
        with os.fdopen(fd, 'rb', closefd=False) as stream:
            raw = stream.read(max_bytes + 1)
        after = os.fstat(fd)
        leaf = os.stat(relative.name, dir_fd=parent, follow_symlinks=False)
        reopened = _dir(review, _root(review) / relative.parent)
        try:
            require((os.fstat(parent).st_dev, os.fstat(parent).st_ino) == (os.fstat(reopened).st_dev, os.fstat(reopened).st_ino), 'Artifact ancestor changed during read')
        finally:
            os.close(reopened)
        require(len(raw) <= max_bytes and (before.st_ino, before.st_size, before.st_mtime_ns) == (after.st_ino, after.st_size, after.st_mtime_ns), 'Partial artifact changed while reading')
        require(stat.S_ISREG(leaf.st_mode) and (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) == (leaf.st_dev, leaf.st_ino, leaf.st_size, leaf.st_mtime_ns), 'Artifact path changed during read')
    finally:
        os.close(fd)
        os.close(parent)
    key = str(relative)
    require(key not in hashes or hashes[key] == digest(raw), 'Partial artifact changed during inspection')
    hashes[key] = digest(raw)
    return raw


def _lines(raw):
    return [_json(line) for line in raw.splitlines() if line.strip()]


def _schema(answer, schema):
    # jsonschema is optional for the normal runner, mandatory/fail-closed only
    # for this unactivated preparation command. Never install or retrieve it.
    try:
        from jsonschema import Draft202012Validator
    except ImportError as error:
        raise ValueError('Partial retry requires installed local jsonschema') from error
    def local(value):
        if isinstance(value, dict):
            for key, child in value.items():
                require(key not in ('$id', '$dynamicRef', '$recursiveRef', '$anchor', '$dynamicAnchor'), 'Unsupported schema reference feature')
                if key == '$ref':
                    require(isinstance(child, str) and re.fullmatch(r'#/[\$]defs/[A-Za-z_][A-Za-z0-9_]*', child), 'Nonlocal schema reference denied')
                local(child)
        elif isinstance(value, list):
            for child in value:
                local(child)
    local(schema)
    try:
        Draft202012Validator.check_schema(schema)
        require(Draft202012Validator(schema).is_valid(answer), 'Complete answer does not satisfy captured output schema')
    except ValueError:
        raise
    except Exception as error:
        raise ValueError('Captured output schema invalid or unresolved') from error


def _clean_trace(events, answer):
    require(len(events) >= 4 and set(events[0]) == {'type', 'thread_id'}
            and events[1] == {'type': 'turn.started'}, 'Unknown trace prefix')
    pending, seen, final, final_position = {}, set(), None, None
    for index, event in enumerate(events[2:], 2):
        if event.get('type') == 'turn.completed':
            usage = event.get('usage')
            require(index == len(events)-1 and set(event) == {'type', 'usage'} and isinstance(usage, dict)
                    and set(usage) == {'input_tokens', 'cached_input_tokens', 'output_tokens'}
                    and all(type(n) is int and n >= 0 for n in usage.values()) and not pending, 'Unknown/incomplete completed turn')
            continue
        require(event.get('type') in ('item.started', 'item.completed') and set(event) == {'type', 'item'}, 'Unknown item event')
        item = event['item']
        require(isinstance(item, dict) and isinstance(item.get('id'), str) and item['id'], 'Unknown item identity')
        if item.get('type') == 'agent_message':
            require(event['type'] == 'item.completed' and set(item) == {'id', 'type', 'text'} and isinstance(item['text'], str)
                    and item['id'] not in seen, 'Unknown/reused agent message')
            seen.add(item['id'])
            final = item['text']
            final_position = index
            continue
        require(item.get('type') == 'command_execution' and set(item) == {'id', 'type', 'command', 'aggregated_output', 'exit_code', 'status'}
                and isinstance(item['command'], str) and item['command'] and isinstance(item['aggregated_output'], str), 'Unknown command payload')
        if event['type'] == 'item.started':
            require(item['status'] == 'in_progress' and item['exit_code'] is None and item['id'] not in seen, 'Unknown/reused command start')
            seen.add(item['id'])
            pending[item['id']] = item['command']
        else:
            require(item['status'] == 'completed' and type(item['exit_code']) is int and item['exit_code'] == 0
                    and pending.get(item['id']) == item['command'], 'Failed/unmatched command')
            del pending[item['id']]
    require(events[-1].get('type') == 'turn.completed' and final_position == len(events)-2 and isinstance(final, str)
            and _json(final.encode()) == answer, 'Final context answer differs from original answer')


def _baseline(review, hashes):
    configured = os.environ.get('CATALOG_LEGACY_SOURCE_BASELINE')
    expected_sha = os.environ.get('CATALOG_LEGACY_SOURCE_BASELINE_SHA256')
    if configured:
        require(isinstance(expected_sha, str) and re.fullmatch('[a-f0-9]{64}', expected_sha), 'Configured partial baseline requires pinned expected SHA256')
        path = pathlib.Path(configured)
        if not path.is_absolute():
            path = _root(review) / path
        raw = _read(review, path, hashes)
        require(digest(raw) == expected_sha, 'Configured baseline raw bytes differ from launch SHA256')
        baseline = _json(raw)
        require(baseline == review.legacy_baseline, 'Configured baseline differs from cached object')
        proof = {'mode': 'configured_file', 'configured_path': configured,
                 'path': str(_relative(review, path)), 'file_sha256': digest(raw), 'expected_file_sha256': expected_sha, 'object_sha256': digest(baseline)}
    else:
        require(not expected_sha, 'Partial baseline SHA256 supplied without configured path')
        baseline = review.legacy_baseline
        proof = {'mode': 'explicit_programmatic_object_only', 'object_sha256': digest(baseline),
                 'file_provenance_verified': False}
    require(isinstance(baseline, dict) and baseline.get('schema_version') == 1
            and baseline.get('purpose') == 'legacy_continuity_not_primary_verification', 'Missing/invalid continuity baseline')
    return baseline, proof


def _fresh(review):
    for relative in ('data.json', 'evidence/index.json', '.validation/label_kinds.json', 'docs/corpus-review/codebook.json'):
        _read(review, _root(review) / relative, {}, max_bytes=128 * 1024 * 1024)
    if (_root(review) / 'evidence/ids.json').exists():
        _read(review, _root(review) / 'evidence/ids.json', {})
    baseline, _ = _baseline(review, {})
    return type(review)(root=review.root, runtime=review.runtime, integrity=review.integrity,
                        legacy_baseline=baseline)


def _review_paths(review, runtime):
    """Authoritative identity comes from wrapper contents, never filename only.

    Other UUIDs are read for structural indexing, not source/label judgments or
    whole-corpus immutability. Their additions do not enter the partial proof.
    """
    found = {'A': {}, 'B': {}}
    base = runtime / 'reviews'
    require(not base.is_symlink(), 'Unknown review directory')
    for stage in ('A', 'B'):
        directory = base / stage
        require(not directory.is_symlink(), 'Unknown review stage directory')
        if not directory.exists():
            continue
        for path in directory.iterdir():
            match = re.fullmatch(r'([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})-([a-f0-9]{16})\.json', path.name)
            require(match is not None, 'Unknown review filename/state')
            artifact = _json(_read(review, path, {}))
            row = artifact['review']
            require(row['uuid'] == match[1] and row['pass'] == stage and digest(row) == artifact['review_hash']
                    and artifact['review_hash'][:16] == match[2], 'Review filename/identity/hash conflict')
            found[stage].setdefault(row['uuid'], []).append(path)
    return found


def _inspect_partial(review, execution, ignore_reservation=None):
    require(review.integrity is True, 'Partial retry requires source integrity enabled')
    hashes = {}
    _, baseline_proof = _baseline(review, hashes)
    runtime = _root(review) / _relative(review, review.runtime)
    directory = _root(review) / _relative(review, execution)
    aid = directory.name
    require(str(uuid.UUID(aid)) == aid and directory == runtime / 'executions' / aid, 'Execution must be exact runtime/executions/assignment UUID')
    receipt = _json(_read(review, directory / 'receipt.json', hashes))
    require(isinstance(receipt, dict) and receipt.get('assignment_id') == aid and receipt.get('status') == 'partial_rejected', 'Not an original partial execution')
    require(receipt.get('ingested') == 19 and receipt.get('missing_uuids') == [] and receipt.get('finished_at'), 'Partial execution is not complete19-of20')
    require(receipt.get('error') == 'Reviewer has 1 rejected and 0 missing rows; 19 valid originals preserved', 'Unknown partial execution failure')
    supervisor = receipt.get('supervisor', {})
    require(supervisor.get('reason') == 'complete' and supervisor.get('child_closed') is True and supervisor.get('process_group_exited') is True
            and supervisor.get('exit_code') == 0 and supervisor.get('exit_signal') is None and supervisor.get('timeout_kind') is None
            and supervisor.get('signal_errors') == [] and type(supervisor.get('process_group_pid')) is int
            and supervisor['process_group_pid'] > 0 and supervisor['process_group_pid'] == receipt.get('process_group_pid'), 'Original supervisor must prove closed successful group')
    reviewer = receipt.get('reviewer_id')
    threads = receipt.get('thread_ids')
    require(isinstance(reviewer, str) and reviewer.strip() and isinstance(threads, list) and len(threads) == 1 and isinstance(threads[0], str) and threads[0], 'Exactly one actual reviewer/thread required')
    stderr = _read(review, directory / 'stderr.log', hashes).decode('utf8')
    require(all(BENIGN.fullmatch(line) for line in stderr.splitlines() if line.strip()), 'Unknown execution diagnostic')
    event_raw = _read(review, directory / 'events.jsonl', hashes)
    require(event_raw.endswith(b'\n'), 'Incomplete original event stream')
    events = _lines(event_raw)
    require(events and events[0] == {'type': 'thread.started', 'thread_id': threads[0]} and events[-1].get('type') == 'turn.completed', 'Incomplete original event/thread sequence')
    require(sum(e.get('type') == 'thread.started' for e in events) == 1 and sum(e.get('type') == 'turn.started' for e in events) == 1
            and sum(e.get('type') == 'turn.completed' for e in events) == 1
            and all(e.get('type') in ('thread.started', 'turn.started', 'item.started', 'item.updated', 'item.completed', 'turn.completed') for e in events), 'Unknown or failed execution event')
    packet_dir = runtime / 'packets' / aid
    packet = _json(_read(review, packet_dir / 'packet.json', hashes))
    require(isinstance(packet, dict) and set(packet) == {'assignment', 'protocol', 'vocabulary', 'codebook', 'records'}, 'Unexpected sealed packet payload')
    assignment = packet['assignment']
    require(_json(_read(review, packet_dir / 'assignment.json', hashes)) == assignment, 'Original assignment receipt mismatch')
    require(_json(_read(review, packet_dir / 'packet-seal.json', hashes)) == {'sha256': digest(packet)}, 'Original packet seal mismatch')
    require(assignment.get('assignment_id') == aid and assignment.get('pass') in ('A', 'B') and not assignment.get('retry_of'), 'Cannot recover a retry or incorrect assignment')
    records = packet['records']
    require(isinstance(records, list) and len(records) == 20 and len({r['uuid'] for r in records}) == 20
            and [r['uuid'] for r in records] == assignment.get('uuids'), 'Original packet requires20distinct assigned records')
    require(assignment.get('evidence_chars') == sum(len(r['evidence']) for r in records), 'Original evidence character count mismatch')
    for payload, binding in [('protocol', 'protocol_hash'), ('vocabulary', 'vocabulary_hash'), ('codebook', 'codebook_hash')]:
        require(digest(packet[payload]) == assignment[binding] == review.hashes[binding], 'Changed original/current method payload')
    answer = _json(_read(review, directory / 'answer.json', hashes))
    schema = _json(_read(review, directory / 'schema.json', hashes))
    require(isinstance(answer, dict) and set(answer) == {'reviews'} and isinstance(answer['reviews'], list) and len(answer['reviews']) == 20, 'Requires exact complete20-row answer wrapper')
    _schema(answer, schema)
    _clean_trace(events, answer)
    rows = answer['reviews']
    require(all(isinstance(r, dict) and isinstance(r.get('uuid'), str) for r in rows)
            and len({r['uuid'] for r in rows}) == 20 and {r['uuid'] for r in rows} == set(assignment['uuids']), 'Missing/foreign/duplicate output UUID denied')
    require(_lines(_read(review, packet_dir / 'output.jsonl', hashes)) == rows, 'Original output differs from complete answer')
    latest = _fresh(review)
    by_id = {r['uuid']: r for r in records}
    valid, rejected = [], []
    for line, row in enumerate(rows, 1):
        uid = row['uuid']
        require(row['reviewer_id'] == reviewer, 'Answer reviewer differs from original actual context')
        require(uid in latest.records, 'Selected original article no longer canonical')
        current = latest.source(uid)
        require(all(by_id[uid][key] == current[key] for key in BINDINGS), 'Changed selected original source/citation/method')
        require(by_id[uid] == current, 'Original record payload differs from current blind source')
        if latest.index.get(uid, {}).get('text'):
            _read(latest, _root(latest) / latest.index[uid]['text'], hashes)
        try:
            latest.validate(row, assignment, current)
            valid.append(uid)
        except (ValueError, KeyError, TypeError) as error:
            diagnostic = latest.diagnose_duplicate_affirmatives(row, assignment, current)
            require(str(error) == 'Duplicate affirmative label' and diagnostic['only_duplicate_eligible'] is True, 'Rejected row has other/hidden validation failure')
            rejected.append({'line': line, 'uuid': uid, 'reason': str(error)})
    require(len(valid) == 19 and len(rejected) == 1, 'Requires exactly19valid and one duplicate-term rejection')
    require(receipt.get('rejected') == rejected, 'Original receipt rejection differs from authoritative validation')
    expected_validation = {'assignment_id': aid, 'expected': 20, 'valid_uuids': valid, 'rejected': rejected, 'missing_uuids': []}
    require(_json(_read(review, directory / 'validation.json', hashes)) == expected_validation, 'Saved validation differs from authoritative complete validation')
    require(_lines(_read(review, directory / 'valid-only.jsonl', hashes)) == [r for r in rows if r['uuid'] in valid], 'Staged subset differs from original19valid rows')
    selected = rejected[0]['uuid']
    review_paths = _review_paths(review, runtime)
    for row in rows:
        uid = row['uuid']
        files = review_paths[assignment['pass']].get(uid, [])
        if uid == selected:
            require(not files, 'Retry pass already has an artifact; current staging race')
        else:
            require(len(files) == 1, 'Missing/conflicting staged valid original')
            require(_json(_read(review, files[0], hashes)) == {'assignment': assignment, 'review': row, 'review_hash': digest(row)}, 'Staged original changed')
        opposite = review_paths['B' if assignment['pass'] == 'A' else 'A'].get(uid, [])
        require(len(opposite) <= 1, 'Conflicting opposite-pass original')
        for path in opposite:
            artifact = _json(_read(review, path, hashes)); other = artifact['review']
            latest.validate(other, artifact['assignment'])
            require(digest(other) == artifact['review_hash'] and other['reviewer_id'] != reviewer, 'Original A/B context identity conflict')
    # No selected UUID may already be reserved by a different same-pass packet.
    for directory in (runtime / 'packets').iterdir():
        require(not directory.is_symlink() and directory.is_dir(), 'Unknown packet entry/state')
        require(str(uuid.UUID(directory.name)) == directory.name, 'Unknown packet directory identity')
        if directory.name in (aid, ignore_reservation):
            continue
        path = directory / 'assignment.json'
        require(path.exists(), 'Unknown incomplete packet reservation')
        other = _json(_read(review, path, {}))
        require(other.get('assignment_id') == directory.name and other.get('pass') in ('A', 'B')
                and isinstance(other.get('uuids'), list) and other['uuids'] and len(set(other['uuids'])) == len(other['uuids']), 'Unknown packet assignment state')
        require(not (other.get('pass') == assignment['pass'] and selected in other.get('uuids', [])), 'Selected UUID already reserved in another packet')
    proof = {'eligible': True, 'family': FAMILY, 'original_assignment_id': aid, 'pass': assignment['pass'], 'uuids': [selected],
             'staged_originals': 19, 'original_reviewer_id': reviewer, 'original_thread_ids': threads,
             'artifact_hashes': hashes, 'legacy_continuity_baseline': baseline_proof,
             'selected_bindings': [{key: by_id[selected][key] for key in BINDINGS}]}
    require(_baseline(review, hashes)[1] == baseline_proof, 'Continuity baseline changed during inspection')
    return {**proof, 'proof_sha256': digest(proof)}


def inspect_partial(review, execution):
    return _inspect_partial(review, execution)


def retry_partial(review, execution, proof_sha256):
    require(isinstance(proof_sha256, str) and re.fullmatch('[a-f0-9]{64}', proof_sha256), 'Expected pinned partial proof SHA256')
    proof = inspect_partial(review, execution)
    require(proof['proof_sha256'] == proof_sha256, 'Partial proof changed before preparation')
    runtime = _root(review) / _relative(review, review.runtime)
    old_id = proof['original_assignment_id']
    original = _json(_read(review, runtime / 'packets' / old_id / 'packet.json', {}))
    selected = proof['uuids'][0]
    record = next(r for r in original['records'] if r['uuid'] == selected)
    new_id = str(uuid.uuid4())
    assignment = {'assignment_id': new_id, 'pass': proof['pass'], 'created_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  **review.hashes, 'uuids': [selected], 'evidence_chars': len(record['evidence']),
                  'oversized_single_article': len(record['evidence']) > 240000, 'retry_of': old_id}
    packet = {'assignment': assignment, 'protocol': copy.deepcopy(original['protocol']), 'vocabulary': copy.deepcopy(original['vocabulary']),
              'codebook': copy.deepcopy(original['codebook']), 'records': [copy.deepcopy(record)]}
    require(inspect_partial(_fresh(review), execution)['proof_sha256'] == proof_sha256, 'Partial proof/source/staging changed before sealing')
    parent = _dir(review, runtime / 'packets')
    try:
        os.mkdir(new_id, 0o700, dir_fd=parent)
        dest = os.open(new_id, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    finally:
        os.close(parent)
    directory = runtime / 'packets' / new_id
    def write(name, value):
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=dest)
        with os.fdopen(fd, 'w') as stream:
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.write('\n')
    try:
        # Before any packet files exist, replay selected-state and immutable
        # artifact checks. Incomplete failed destinations remain, never erased.
        require(_inspect_partial(_fresh(review), execution, ignore_reservation=new_id)['proof_sha256'] == proof_sha256, 'Partial proof/source/staging changed at destination creation')
        write('packet.json', packet)
        write('assignment.json', assignment)
        require(_inspect_partial(_fresh(review), execution, ignore_reservation=new_id)['proof_sha256'] == proof_sha256, 'Partial proof/source/staging changed immediately before sealing')
        write('packet-seal.json', {'sha256': digest(packet)})
        operational = {'schema_version': 1, 'family': FAMILY, 'original_proof': proof, 'new_assignment_id': new_id,
                       'original_execution_remains_partial_rejected': True, 'new_independent_assessment_not_yet_run': True}
        write('partial-recovery.json', operational)
    finally:
        os.close(dest)
    return {'assignment_id': new_id, 'pass': proof['pass'], 'records': 1, 'packet': str(directory / 'packet.json'),
            'output': str(directory / 'output.jsonl'), 'evidence_chars': assignment['evidence_chars'],
            'oversized_single_article': assignment['oversized_single_article'], 'uuids': [selected], 'retry_of': old_id,
            'operational_receipt': str(directory / 'partial-recovery.json'), 'operational_receipt_sha256': digest((directory / 'partial-recovery.json').read_bytes())}


def check_partial(review, execution, proof_sha256, retry_packet):
    """Read-only immediate pre-dispatch authority; no arbitrary ID exclusion."""
    hashes = {}
    path = _root(review) / _relative(review, retry_packet)
    new_id = path.parent.name
    runtime = _root(review) / _relative(review, review.runtime)
    require(str(uuid.UUID(new_id)) == new_id and path == runtime/'packets'/new_id/'packet.json', 'Unknown retry packet path')
    packet = _json(_read(review, path, hashes))
    require(_json(_read(review, path.with_name('packet-seal.json'), hashes)) == {'sha256': digest(packet)}, 'New retry packet seal mismatch')
    assignment = packet['assignment']
    require(_json(_read(review, path.with_name('assignment.json'), hashes)) == assignment, 'New retry assignment differs')
    old_id = pathlib.Path(execution).name
    require(assignment.get('assignment_id') == new_id and assignment.get('retry_of') == old_id and new_id != old_id, 'Retry does not trace original assignment')
    operational = _json(_read(review, path.with_name('partial-recovery.json'), hashes))
    require(operational.get('family') == FAMILY and operational.get('new_assignment_id') == new_id
            and operational.get('original_execution_remains_partial_rejected') is True and operational.get('new_independent_assessment_not_yet_run') is True, 'Invalid operational retry receipt')
    original = _json(_read(review, runtime/'packets'/old_id/'packet.json', hashes))
    proof = _inspect_partial(_fresh(review), execution, ignore_reservation=new_id)
    require(proof['proof_sha256'] == proof_sha256 and operational['original_proof'] == proof, 'Retry current proof differs from pinned original')
    record = next(r for r in original['records'] if r['uuid'] == proof['uuids'][0])
    expected_assignment = {'assignment_id': new_id, 'pass': proof['pass'], 'created_at': assignment.get('created_at'),
                           **review.hashes, 'uuids': proof['uuids'], 'evidence_chars': len(record['evidence']),
                           'oversized_single_article': len(record['evidence']) > 240000, 'retry_of': old_id}
    require(isinstance(assignment.get('created_at'), str) and assignment == expected_assignment, 'Unexpected retry assignment fields')
    expected = {'assignment': expected_assignment, 'protocol': original['protocol'], 'vocabulary': original['vocabulary'],
                'codebook': original['codebook'], 'records': [record]}
    require(packet == expected, 'Retry packet contains changed sources/payloads or extra hints')
    return {'eligible': True, 'family': FAMILY, 'proof_sha256': proof_sha256, 'assignment_id': new_id,
            'original_assignment_id': old_id, 'retry_assignment_id': new_id,
            'retry_of': old_id, 'pass': proof['pass'], 'uuids': proof['uuids'], 'selected_bindings': proof['selected_bindings'],
            'packet_sha256': hashes[str(_relative(review, path))], 'read_only_pre_dispatch_check': True}
