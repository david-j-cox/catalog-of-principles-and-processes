#!/usr/bin/env python3
"""Separate private blind C ledger. Never alters A/B or canonical scientific labels."""
import argparse
import datetime
import hashlib
import json
import os
import pathlib
import re
import sys
import uuid

DEFAULT_ROOT = pathlib.Path('/Users/davidjcox/Documents/SideProjects/catalog-of-principles-and-processes')
BASELINE = 'evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json'
BASELINE_SHA = 'fcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3'
sys.path.insert(0, str(DEFAULT_ROOT / 'tools/dual-review'))
from review import Review, BINDINGS, digest, require


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def load(path):
    return json.loads(pathlib.Path(path).read_text())


def sha(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


def private_dir(path):
    path = pathlib.Path(path)
    missing = []
    while not path.exists():
        missing.append(path)
        path = path.parent
    require(not path.is_symlink(), 'Symlink runtime ancestor')
    for folder in reversed(missing):
        folder.mkdir(mode=0o700)
    return pathlib.Path(path)


def save(path, value):
    path = pathlib.Path(path)
    private_dir(path.parent)
    encoded = (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode()
    require(not path.is_symlink(), 'Symlink artifact')
    if path.exists():
        require(path.read_bytes() == encoded, 'Conflicting immutable artifact')
    else:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        with os.fdopen(fd, 'wb') as stream:
            stream.write(encoded)
            stream.flush()
            os.fsync(stream.fileno())
    return str(path)


def save_bytes(path, value):
    path = pathlib.Path(path)
    private_dir(path.parent)
    require(not path.is_symlink(), 'Symlink artifact')
    if path.exists():
        require(path.read_bytes() == value, 'Conflicting immutable artifact')
    else:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        with os.fdopen(fd, 'wb') as stream:
            stream.write(value)
            stream.flush()
            os.fsync(stream.fileno())
    return str(path)


def check_local_refs(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == '$ref':
                require(isinstance(value, str) and value.startswith('#/'), 'Nonlocal schema reference')
            check_local_refs(value)
    elif isinstance(node, list):
        for value in node:
            check_local_refs(value)


def expected_missing_snapshot(line, thread):
    match = re.fullmatch(r'\S+\s+WARN codex_core::shell_snapshot: Failed to delete shell snapshot at (?:AbsolutePathBuf\("([^"\n]+)"\)|"([^"\n]+)"): Os \{ code: 2, kind: NotFound, message: "No such file or directory" \}', line)
    if not match:
        return False
    raw_path = match.group(1) or match.group(2)
    # Compare raw directory spelling rather than normalizing traversal segments.
    expected_dir = str(pathlib.Path.home() / '.codex/shell_snapshots')
    if raw_path.rsplit('/', 1)[0] != expected_dir:
        return False
    name = re.fullmatch(r'(.+)\.([0-9]+)\.sh', raw_path.rsplit('/', 1)[-1])
    canonical_uuid = r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    return bool(name and (name.group(1) == thread or re.fullmatch(canonical_uuid, name.group(1))))


def expected_recovered_stream_retry(line):
    match = re.fullmatch(r'\S+\s+WARN codex_core::responses_retry: stream disconnected - retrying sampling request \(([1-5])/5 in [0-9]+ms\)\.\.\. turn_id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) retries=([1-5]) max_retries=5 sampling_error=stream disconnected before completion: (?:websocket closed by server before response\.completed|IO error: peer closed connection without sending TLS close_notify: https://docs\.rs/rustls/latest/rustls/manual/_03_howto/index\.html#unexpected-eof)', line)
    return bool(match and match.group(1) == match.group(3))


def terms(row):
    return {label['term'] for label in row['labels']}


def flags(rows):
    reasons = []
    if len({row['article_kind'] for row in rows}) > 1:
        reasons.append('article_kind_disagreement')
    if len({row['disposition'] for row in rows}) > 1:
        reasons.append('disposition_disagreement')
    if any(row['disposition'] in ('needs_human', 'insufficient_source') for row in rows):
        reasons.append('reviewer_requests_human_or_source')
    if any(row['candidates'] for row in rows):
        reasons.append('held_candidates')
    # Different roles/findings for a term held by two or more coders need evidence review.
    for term in set().union(*(terms(row) for row in rows)):
        operations = {(x['role'], x['finding']) for row in rows for x in row['labels'] if x['term'] == term}
        if len(operations) > 1:
            reasons.append('role_or_finding_disagreement')
            break
    return reasons


class ThirdReview:
    def __init__(self, review, runtime):
        self.review = review
        self.runtime = pathlib.Path(runtime).resolve()
        require(self.runtime != review.runtime.resolve(), 'Third-review runtime must be separate from A/B')
        require(not self.runtime.is_relative_to((review.runtime / 'reviews').resolve()), 'Third-review runtime cannot enter A/B reviews')
        self.prior, self.invalid = review.assessments()
        require(not self.invalid, 'Current A/B assessments have invalid or stale artifacts; hold')

    def _contexts(self, refs):
        contexts = {}
        for ref in refs.values():
            aid = ref['assignment_id']
            if aid in contexts:
                require(contexts[aid]['reviewer_id'] == ref['reviewer_id'], 'Original assignment has conflicting reviewers')
                continue
            path = self.review.runtime / 'executions' / aid / 'receipt.json'
            receipt = load(path)
            threads = receipt.get('thread_ids', [])
            require(receipt['assignment_id'] == aid and receipt['reviewer_id'] == ref['reviewer_id'], 'Original native identity mismatch')
            require(len(threads) == 1 and isinstance(threads[0], str) and threads[0], 'Original native thread missing')
            contexts[aid] = {'reviewer_id': receipt['reviewer_id'], 'thread_id': threads[0], 'receipt': str(path), 'receipt_sha256': sha(path)}
        return contexts

    def prepare(self, pilot_size=20):
        refs = {}
        for path in sorted((self.review.runtime / 'reviews').glob('*/*.json')):
            artifact = load(path)
            row = artifact['review']
            stage, aid = row['pass'], row['uuid']
            require(stage in ('A', 'B') and aid in self.prior[stage], 'Unexpected original assessment')
            refs[(stage, aid)] = {'path': str(path), 'sha256': sha(path), 'review_hash': digest(row),
                                  'assignment_id': row['assignment_id'], 'reviewer_id': row['reviewer_id']}
        contexts = self._contexts(refs)
        entries, other_human = [], []
        for aid in sorted(set(self.prior['A']) & set(self.prior['B'])):
            rows = [self.prior[stage][aid] for stage in ('A', 'B')]
            source = self.review.source(aid)
            require(all(all(row[k] == source[k] for k in BINDINGS) for row in rows), 'A/B current binding mismatch')
            reasons = flags(rows)
            info = {'uuid': aid, 'bindings': {k: source[k] for k in BINDINGS},
                    'originals': {stage: refs[(stage, aid)] for stage in ('A', 'B')},
                    'human_needs_reasons': reasons}
            readable = source['evidence_tier'] in ('full_text', 'ocr_text', 'verified_abstract')
            if readable and terms(rows[0]) != terms(rows[1]):
                info['selection_reason'] = 'readable_affirmative_term_set_disagreement'
                entries.append(info)
            elif reasons:
                info['selection_reason'] = 'not_in_C_term_disagreement_queue'
                other_human.append(info)
        # Bounded pilot samples body tiers first, mixing OCR and full text when available.
        by_tier = {tier: [x for x in entries if x['bindings']['evidence_tier'] == tier] for tier in ('ocr_text', 'full_text', 'verified_abstract')}
        ordered = []
        while any(by_tier.values()):
            for tier in by_tier:
                if by_tier[tier]:
                    ordered.append(by_tier[tier].pop(0))
        queue = {'instrument': 'blind-third-review-v1', 'created_at': now(), 'method': dict(self.review.hashes),
                 'entries': entries, 'other_human_needs': other_human, 'original_contexts': contexts,
                 'pilot_ids': [x['uuid'] for x in ordered[:pilot_size]],
                 'limits': ['C is a third AI assessment, not human validation or gold labels.',
                            'Selection and provisional majority do not resolve scientific correctness.',
                            'Physical source-limited articles need source access; no C jobs for that tier.',
                            'Owner-only queue: never send selection metadata or A/B artifacts to a fresh coder.']}
        path = self.runtime / 'queues' / (digest(queue) + '.json')
        save(path, queue)
        return {'queue': str(path), 'total': len(entries), 'other_human_needs': len(other_human), 'pilot_ids': queue['pilot_ids']}

    def queue(self, path):
        path = pathlib.Path(path).resolve()
        require(path.is_relative_to(self.runtime / 'queues'), 'Queue must be inside private C runtime')
        queue = load(path)
        require(path.name == digest(queue) + '.json', 'Changed immutable queue')
        require(queue['instrument'] == 'blind-third-review-v1' and queue['method'] == self.review.hashes, 'Queue method changed')
        return queue

    def entry(self, queue, aid):
        entries = [x for x in queue['entries'] if x['uuid'] == aid]
        require(len(entries) == 1, 'UUID not uniquely present in third-review queue')
        entry = entries[0]
        source = self.review.source(aid)
        require(entry['bindings'] == {k: source[k] for k in BINDINGS}, 'Source/citation/method changed since queue')
        rows = []
        for stage in ('A', 'B'):
            ref = entry['originals'][stage]
            require(sha(ref['path']) == ref['sha256'], 'Original A/B artifact changed')
            artifact = load(ref['path'])
            row = artifact['review']
            self.review.validate(row, artifact['assignment'], source)
            require(row['pass'] == stage and digest(row) == ref['review_hash'] == artifact['review_hash'], 'Original A/B hash mismatch')
            require(aid in self.prior[stage] and digest(self.prior[stage][aid]) == ref['review_hash'], 'Current A/B pair changed')
            context = queue['original_contexts'][row['assignment_id']]
            require(sha(context['receipt']) == context['receipt_sha256'], 'Original native receipt changed')
            require(context['reviewer_id'] == row['reviewer_id'], 'Original native reviewer mismatch')
            rows.append(row)
        require(rows[0]['reviewer_id'] != rows[1]['reviewer_id'], 'A/B reviewer collision')
        require(queue['original_contexts'][rows[0]['assignment_id']]['thread_id'] != queue['original_contexts'][rows[1]['assignment_id']]['thread_id'], 'A/B native thread collision')
        require(source['evidence_tier'] in ('full_text', 'ocr_text', 'verified_abstract') and terms(rows[0]) != terms(rows[1]), 'Queue entry no longer eligible')
        return entry, source, rows

    def _verify_recovery_receipt(self, receipt, execution, threads):
        recovery = receipt.get('recovery')
        require(isinstance(recovery, dict) and set(recovery) == {'original_receipt', 'original_receipt_sha256',
                'stderr_sha256', 'reason', 'recovered_at'}, 'Malformed recovery receipt')
        require(recovery['reason'] in ('completed_native_missing_shell_snapshot_cleanup_ENOENT',
                'completed_native_recovered_transport_or_snapshot_diagnostic'), 'Unknown recovery reason')
        original_path = execution / 'receipt.json'
        require(pathlib.Path(recovery['original_receipt']).resolve() == original_path, 'Foreign original recovery receipt')
        require(sha(original_path) == recovery['original_receipt_sha256'], 'Original failed receipt changed')
        original = load(original_path)
        require(original.get('status') == 'failed' and original.get('error') == 'Unknown native stderr diagnostic; preserved and held',
                'Original failed status/error is not the narrow recovery case')
        supervisor = original.get('supervisor', {})
        require(supervisor.get('reason') == 'complete' and supervisor.get('child_closed') is True
                and supervisor.get('process_group_exited') is True and type(supervisor.get('exit_code')) is int
                and supervisor['exit_code'] == 0 and supervisor.get('exit_signal') is None
                and not supervisor.get('signal_errors'), 'Original native completion/exit not proved')
        require(len(threads) == 1 and isinstance(threads[0], str) and threads[0], 'Recovery requires actual native thread')
        expected = {**original, 'status': 'native_complete', 'thread_ids': threads, 'recovery': recovery}
        require(receipt == expected, 'Recovery changed original fields or actual reviewer/assignment')
        require(isinstance(recovery['recovered_at'], str) and recovery['recovered_at'].strip(), 'Recovery timestamp required')
        stderr_path = execution / 'stderr.log'
        require(sha(stderr_path) == recovery['stderr_sha256'], 'Recovery stderr bytes changed')
        benign = re.compile(r"^(Reading additional input from stdin\.\.\.|\S+\s+WARN codex_skills::interface: ignoring interface\.icon_(small|large): icon path with '\.\.' must resolve under plugin assets/\s*|\S+\s+WARN codex_rollout::list: state db discrepancy during find_thread_path_by_id_str_in_subdir: falling_back)$")
        prefix = re.escape(str(pathlib.Path.home() / '.codex/shell_snapshots' / threads[0]))
        cleanup = re.compile(r'^\S+\s+WARN codex_core::shell_snapshot: Failed to delete shell snapshot at AbsolutePathBuf\("' + prefix + r'\.[0-9]+\.sh"\): Os \{ code: 2, kind: NotFound, message: "No such file or directory" \}$')
        cleanup_n, stream_n = 0, 0
        old_policy = recovery['reason'] == 'completed_native_missing_shell_snapshot_cleanup_ENOENT'
        for line in stderr_path.read_text().splitlines():
            if not line.strip():
                continue
            if (cleanup.fullmatch(line) if old_policy else expected_missing_snapshot(line, threads[0])):
                cleanup_n += 1
            elif not old_policy and expected_recovered_stream_retry(line):
                stream_n += 1
            else:
                require(benign.fullmatch(line), 'Recovery has unknown stderr diagnostic')
        if old_policy:
            require(cleanup_n > 0, 'Recovery requires exact current-thread cleanup ENOENT warning')
        else:
            require(cleanup_n + stream_n > 0, 'Recovery requires an exact inspected diagnostic')

    def _saved(self, queue):
        from jsonschema import Draft202012Validator
        out, proofs, file_hashes, threads_by_assignment, reviewers_by_assignment = {}, {}, {}, {}, {}
        active_queue = self.runtime / 'queues' / (digest(queue) + '.json')
        original_reviewers = {x['reviewer_id'] for x in queue['original_contexts'].values()}
        original_threads = {x['thread_id'] for x in queue['original_contexts'].values()}
        for path in sorted((self.runtime / 'reviews').glob('*.json')):
            artifact = load(path)
            row = artifact['review']
            _, source, _ = self.entry(queue, row['uuid'])
            self.review.validate(row, artifact['assignment'], source)
            require(row['pass'] == 'C' and digest(row) == artifact['review_hash'], 'Invalid saved third assessment')
            require(pathlib.Path(artifact['queue']).resolve() == active_queue, 'Saved C queue differs from active immutable queue')
            assignment_id = row['assignment_id']
            execution = self.runtime / 'executions' / assignment_id
            expected_paths = {'native_receipt': execution / 'native-receipt-at-validation.json',
                              'native_answer': execution / 'answer.json', 'native_events': execution / 'events.jsonl',
                              'schema': execution / 'schema.json'}
            for key, expected in expected_paths.items():
                actual = pathlib.Path(artifact[key]).resolve()
                require(actual == expected, 'Saved C native artifact path differs from assignment')
                if actual not in file_hashes:
                    file_hashes[actual] = sha(actual)
                require(file_hashes[actual] == artifact[key + '_sha256'], 'Saved C native artifact changed')
            if assignment_id not in proofs:
                packet_path = self.runtime / 'packets' / assignment_id / 'packet.json'
                packet, linked_queue = self._sealed(packet_path)
                require(linked_queue == queue, 'Saved C packet belongs to a different queue')
                receipt = load(expected_paths['native_receipt'])
                require(receipt.get('status') == 'native_complete' and receipt.get('assignment_id') == assignment_id,
                        'Saved C native receipt does not establish this completed assignment')
                supervisor = receipt.get('supervisor', {})
                require(supervisor.get('child_closed') is True and supervisor.get('process_group_exited') is True
                        and type(supervisor.get('exit_code')) is int and supervisor['exit_code'] == 0,
                        'Saved C native process exit not proved')
                require(receipt.get('packet_sha256') == sha(packet_path)
                        and receipt.get('schema_sha256') == file_hashes[expected_paths['schema']],
                        'Saved C native packet/schema receipt mismatch')
                answer = load(expected_paths['native_answer'])
                require(isinstance(answer, dict) and set(answer) == {'reviews'} and isinstance(answer['reviews'], list),
                        'Saved C original native answer invalid')
                events = [json.loads(line) for line in expected_paths['native_events'].read_text().splitlines() if line.strip()]
                threads = [e.get('thread_id') for e in events if e.get('type') == 'thread.started']
                require(len(threads) == 1 and threads == receipt.get('thread_ids') and isinstance(threads[0], str) and threads[0],
                        'Saved C one actual native thread required')
                finals = [(i, e['item'].get('text')) for i, e in enumerate(events)
                          if e.get('type') == 'item.completed' and e.get('item', {}).get('type') == 'agent_message']
                require(finals and json.loads(finals[-1][1]) == answer
                        and any(i > finals[-1][0] and e.get('type') == 'turn.completed' for i, e in enumerate(events))
                        and not any(e.get('type') in ('turn.failed', 'error') for e in events),
                        'Saved C native final/completion mismatch')
                if 'recovery' in receipt:
                    self._verify_recovery_receipt(receipt, execution, threads)
                reviewer = receipt.get('reviewer_id')
                require(isinstance(reviewer, str) and reviewer.strip() and reviewer not in original_reviewers
                        and threads[0] not in original_threads, 'Saved C reuses an original native context')
                require(threads[0] not in threads_by_assignment or threads_by_assignment[threads[0]] == assignment_id,
                        'Saved C native thread reused across assignments')
                require(reviewer not in reviewers_by_assignment or reviewers_by_assignment[reviewer] == assignment_id,
                        'Saved C reviewer reused across assignments')
                threads_by_assignment[threads[0]] = assignment_id
                reviewers_by_assignment[reviewer] = assignment_id
                native_rows = {}
                duplicate_ids = set()
                for native in answer['reviews']:
                    if isinstance(native, dict) and isinstance(native.get('uuid'), str):
                        aid = native['uuid']
                        if aid in native_rows:
                            duplicate_ids.add(aid)
                        native_rows[aid] = native
                schema = load(expected_paths['schema'])
                check_local_refs(schema)
                validator = Draft202012Validator({'$defs': schema.get('$defs', {}), **schema['properties']['reviews']['items']})
                proofs[assignment_id] = {'packet': packet, 'reviewer': reviewer, 'rows': native_rows,
                                         'duplicate_ids': duplicate_ids, 'validator': validator}
            proof = proofs[assignment_id]
            require(artifact['assignment'] == proof['packet']['assignment'], 'Saved C assignment differs from sealed packet')
            require(row['reviewer_id'] == proof['reviewer'], 'Saved C reviewer differs from actual native receipt')
            require(row['uuid'] not in proof['duplicate_ids'] and row['uuid'] in proof['rows']
                    and row == proof['rows'][row['uuid']], 'Saved C row differs from original native answer')
            proof['validator'].validate(row)
            require(row['uuid'] not in out, 'Conflicting C assessments; hold')
            out[row['uuid']] = row
        return out

    def packet(self, queue_path, ids=None, exclude_ids=(), size=20, max_chars=240000):
        require(0 < size <= 100 and max_chars > 0, 'Invalid packet bounds')
        queue = self.queue(queue_path)
        done = self._saved(queue)
        pool = ids if ids is not None else [x['uuid'] for x in queue['entries']]
        require(len(set(pool)) == len(pool), 'Duplicate requested UUID')
        selected, chars = [], 0
        for aid in pool:
            if aid in done or aid in exclude_ids:
                continue
            _, source, _ = self.entry(queue, aid)
            length = len(source['evidence'])
            if selected and chars + length > max_chars:
                break
            selected.append(source)
            chars += length
            if len(selected) >= size:
                break
        if not selected:
            return {'records': 0, 'complete': True}
        assignment_id = str(uuid.uuid4())
        assignment = {'assignment_id': assignment_id, 'pass': 'C', 'created_at': now(), **self.review.hashes,
                      'uuids': [x['uuid'] for x in selected], 'evidence_chars': chars, 'oversized_single_article': chars > max_chars}
        packet = {'assignment': assignment, 'protocol': self.review.protocol, 'vocabulary': self.review.vocab,
                  'codebook': self.review.codebook, 'records': selected}
        folder = self.runtime / 'packets' / assignment_id
        save(folder / 'packet.json', packet)
        save(folder / 'assignment.json', assignment)
        save(folder / 'packet-seal.json', {'sha256': digest(packet)})
        # Only this owner-side link refers to the disagreement queue, never the blind packet.
        save(folder / 'owner-link.json', {'queue': str(pathlib.Path(queue_path).resolve()), 'queue_sha256': sha(queue_path)})
        return {'assignment_id': assignment_id, 'pass': 'C', 'records': len(selected), 'packet': str(folder / 'packet.json'),
                'output': str(folder / 'output.jsonl'), 'uuids': assignment['uuids'], 'evidence_chars': chars,
                'oversized_single_article': chars > max_chars}

    def _sealed(self, packet_path):
        packet_path = pathlib.Path(packet_path).resolve()
        packet = load(packet_path)
        assignment = packet['assignment']
        folder = self.runtime / 'packets' / assignment['assignment_id']
        require(packet_path == folder / 'packet.json', 'Foreign packet path')
        require(load(folder / 'assignment.json') == assignment and assignment['pass'] == 'C', 'Assignment receipt mismatch')
        require(load(folder / 'packet-seal.json')['sha256'] == digest(packet), 'Packet seal mismatch')
        require(len(packet['records']) == len(assignment['uuids']) == len(set(assignment['uuids'])) and [x['uuid'] for x in packet['records']] == assignment['uuids'], 'Packet membership mismatch')
        for payload, binding in [('protocol', 'protocol_hash'), ('codebook', 'codebook_hash'), ('vocabulary', 'vocabulary_hash')]:
            require(digest(packet[payload]) == assignment[binding] == self.review.hashes[binding], 'Packet method mismatch')
        link = load(folder / 'owner-link.json')
        require(sha(link['queue']) == link['queue_sha256'], 'Queue link changed')
        queue = self.queue(link['queue'])
        for supplied in packet['records']:
            _, current, _ = self.entry(queue, supplied['uuid'])
            require(supplied == current, 'Sealed evidence is not exact current source')
        return packet, queue

    def validate_output(self, packet_path, output_path, receipt_path, native_events=None, native_answer=None):
        from jsonschema import Draft202012Validator
        packet, queue = self._sealed(packet_path)
        assignment = packet['assignment']
        execution = self.runtime / 'executions' / assignment['assignment_id']
        receipt_path = pathlib.Path(receipt_path).resolve()
        require(receipt_path in (execution / 'receipt.json', execution / 'recovery-native-receipt.json'), 'Foreign native receipt path')
        receipt = load(receipt_path)
        require(('recovery' in receipt) == (receipt_path == execution / 'recovery-native-receipt.json'), 'Recovery receipt must use separate derived path')
        require(receipt['assignment_id'] == assignment['assignment_id'] and receipt['status'] == 'native_complete', 'Native execution not complete')
        supervisor = receipt['supervisor']
        require(supervisor.get('child_closed') is True and supervisor.get('process_group_exited') is True and type(supervisor.get('exit_code')) is int and supervisor.get('exit_code') == 0, 'Native process exit not proved')
        paths = {'events': pathlib.Path(native_events) if native_events else execution / 'events.jsonl',
                 'answer': pathlib.Path(native_answer) if native_answer else execution / 'answer.json', 'schema': execution / 'schema.json'}
        require(all(path.resolve() == execution / {'events':'events.jsonl','answer':'answer.json','schema':'schema.json'}[key] for key, path in paths.items()), 'Foreign native artifact path')
        require(receipt['packet_sha256'] == sha(packet_path), 'Native packet bytes mismatch')
        require(receipt['schema_sha256'] == sha(paths['schema']), 'Native schema bytes mismatch')
        answer = load(paths['answer'])
        require(isinstance(answer, dict) and set(answer) == {'reviews'} and isinstance(answer['reviews'], list), 'Native answer shape invalid')
        events = [json.loads(line) for line in paths['events'].read_text().splitlines() if line.strip()]
        threads = [e.get('thread_id') for e in events if e.get('type') == 'thread.started']
        require(len(threads) == 1 and threads == receipt.get('thread_ids') and isinstance(threads[0], str) and threads[0], 'One actual fresh native thread required')
        finals = [(i, e['item'].get('text')) for i, e in enumerate(events) if e.get('type') == 'item.completed' and e.get('item', {}).get('type') == 'agent_message']
        require(finals and json.loads(finals[-1][1]) == answer and any(i > finals[-1][0] and e.get('type') == 'turn.completed' for i, e in enumerate(events)), 'Native final/answer mismatch or no completed turn')
        require(not any(e.get('type') in ('turn.failed', 'error') for e in events), 'Native failure event')
        if 'recovery' in receipt:
            self._verify_recovery_receipt(receipt, execution, threads)
        original_reviewers = {x['reviewer_id'] for x in queue['original_contexts'].values()}
        original_threads = {x['thread_id'] for x in queue['original_contexts'].values()}
        reviewer = receipt['reviewer_id']
        require(isinstance(reviewer, str) and reviewer.strip() and reviewer not in original_reviewers and threads[0] not in original_threads, 'C reused original reviewer or native thread')
        for path in (self.runtime / 'executions').glob('*/receipt.json'):
            if path.resolve() == execution / 'receipt.json':
                continue
            other = load(path)
            require(reviewer != other.get('reviewer_id') and threads[0] not in other.get('thread_ids', []), 'C context reused across assignments')
        schema = load(paths['schema'])
        # No schema lookup may resolve remote references.
        check_local_refs(schema)
        item_schema = {'$defs': schema.get('$defs', {}), **schema['properties']['reviews']['items']}
        validator = Draft202012Validator(item_schema)
        raw_lines = pathlib.Path(output_path).read_text().splitlines()
        parsed, rejected = [], []
        for i, line in enumerate(raw_lines, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
                require(isinstance(row, dict), 'Output row must be object')
                parsed.append((i, row))
            except (ValueError, TypeError) as error:
                rejected.append({'line': i, 'uuid': None, 'reason': str(error)})
        # JSONL must preserve the native answer's original ordered objects exactly.
        require([row for _, row in parsed] == answer['reviews'] and not rejected, 'Output differs from original native answer')
        counts = {}
        for _, row in parsed:
            aid = row.get('uuid')
            if isinstance(aid, str):
                counts[aid] = counts.get(aid, 0) + 1
        existing = self._saved(queue)
        valid, pending_saves = [], []
        bound = {x['uuid']: x for x in packet['records']}
        for line, row in parsed:
            aid = row.get('uuid')
            try:
                require(isinstance(aid, str) and aid in bound and counts.get(aid) == 1, 'Unexpected or duplicate output UUID')
                require(row.get('reviewer_id') == reviewer and row.get('pass') == 'C', 'Wrong actual reviewer or C pass')
                validator.validate(row)
                self.review.validate(row, assignment, bound[aid])
                require(aid not in existing or existing[aid] == row, 'Conflicting unchanged C assessment')
                valid.append(aid)
                pending_saves.append((self.runtime / 'reviews' / (aid + '-' + digest(row)[:16] + '.json'),
                                      {'assignment': assignment, 'review': row, 'review_hash': digest(row),
                                       'native_receipt': str(execution / 'native-receipt-at-validation.json'),
                                       'native_receipt_sha256': sha(receipt_path),
                                       'native_answer': str(paths['answer']), 'native_events': str(paths['events']), 'schema': str(paths['schema']),
                                       'native_answer_sha256': sha(paths['answer']), 'native_events_sha256': sha(paths['events']),
                                       'schema_sha256': sha(paths['schema']), 'queue': str(load(pathlib.Path(packet_path).parent / 'owner-link.json')['queue'])}))
            except Exception as error:
                rejected.append({'line': line, 'uuid': aid, 'reason': str(error)})
        missing = [aid for aid in assignment['uuids'] if aid not in counts]
        result = {'assignment_id': assignment['assignment_id'], 'expected': len(bound), 'valid_uuids': valid,
                  'rejected': rejected, 'missing_uuids': missing, 'stage': 'C', 'original_objects_only': True}
        save_bytes(execution / 'native-receipt-at-validation.json', pathlib.Path(receipt_path).read_bytes())
        save(execution / 'validation.json', result)
        for path, artifact in pending_saves:
            save(path, artifact)
        return {**result, 'ingested': len(valid)}

    def status(self, queue_path):
        queue = self.queue(queue_path)
        saved = self._saved(queue)
        cases, humans = [], []
        for entry in queue['entries']:
            aid = entry['uuid']
            if aid not in saved:
                continue
            _, _, originals = self.entry(queue, aid)
            c = saved[aid]
            sets = [terms(row) for row in [*originals, c]]
            matched = [stage for stage, original in zip(('A', 'B'), sets[:2]) if sets[2] == original]
            reasons = flags([*originals, c])
            if not matched:
                reasons.append('C_matches_neither_original_term_set')
            item = {'uuid': aid, 'C_review_hash': digest(c), 'provisional_matched_original': matched,
                    'human_required': bool(reasons), 'human_reasons': reasons,
                    'term_votes': {term: sum(term in current for current in sets) for term in sorted(set().union(*sets))},
                    'canonical_resolution': None}
            cases.append(item)
            if reasons:
                humans.append(aid)
        return {'queued': len(queue['entries']), 'completed_C': len(saved), 'pending_C': len(queue['entries']) - len(saved),
                'human_required_after_C': len(humans), 'human_uuids': humans, 'cases': cases,
                'other_human_needs_n': len(queue['other_human_needs']),
                'limits': 'Owner-only provisional comparison. No automatic scientific resolution, canonical edits, human/gold credit or proof of correctness.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, default=DEFAULT_ROOT)
    parser.add_argument('--runtime', type=pathlib.Path, required=True)
    parser.add_argument('--queue', type=pathlib.Path)
    subs = parser.add_subparsers(dest='command', required=True)
    prep = subs.add_parser('prepare')
    prep.add_argument('--pilot-size', type=int, default=20)
    packet = subs.add_parser('packet')
    packet.add_argument('--ids')
    packet.add_argument('--exclude-ids', default='')
    packet.add_argument('--size', type=int, default=20)
    packet.add_argument('--max-chars', type=int, default=240000)
    val = subs.add_parser('validate-output')
    val.add_argument('--packet', type=pathlib.Path, required=True)
    val.add_argument('--output', type=pathlib.Path, required=True)
    val.add_argument('--receipt', type=pathlib.Path, required=True)
    val.add_argument('--native-events', type=pathlib.Path)
    val.add_argument('--native-answer', type=pathlib.Path)
    subs.add_parser('status')
    args = parser.parse_args()
    root = args.root.resolve()
    require(root == DEFAULT_ROOT.resolve(), 'CLI requires the authorized catalog root')
    baseline = root / BASELINE
    require(sha(baseline) == BASELINE_SHA, 'Reviewed legacy baseline bytes changed')
    os.environ['CATALOG_SOURCE_INTEGRITY'] = '1'
    os.environ['CATALOG_LEGACY_SOURCE_BASELINE'] = str(baseline)
    os.environ['CATALOG_LEGACY_SOURCE_BASELINE_SHA256'] = BASELINE_SHA
    review = Review(root, integrity=True)
    third = ThirdReview(review, args.runtime)
    if args.command == 'prepare':
        require(0 < args.pilot_size <= 100, 'Pilot size must be 1..100')
        result = third.prepare(args.pilot_size)
    elif args.command == 'packet':
        require(args.queue is not None, '--queue required')
        result = third.packet(args.queue, args.ids.split(',') if args.ids else None,
                              args.exclude_ids.split(',') if args.exclude_ids else (), args.size, args.max_chars)
    elif args.command == 'validate-output':
        result = third.validate_output(args.packet, args.output, args.receipt, args.native_events, args.native_answer)
    else:
        require(args.queue is not None, '--queue required')
        result = third.status(args.queue)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
