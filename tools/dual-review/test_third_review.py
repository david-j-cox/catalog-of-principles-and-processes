import copy
import importlib.util
import json
import pathlib
import tempfile
import unittest

HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location('third_review', HERE / 'third_review.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class ThirdReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.runtime = self.root / 'private-C'
        self.write('data.json', [{'id': 'one', 'title': 'One'}, {'id': 'two', 'title': 'Two'}, {'id': 'limited', 'title': 'Limited'}])
        self.write('.validation/label_kinds.json', {'kinds': {'Shaping': 'process', 'Extinction': 'process'}})
        self.write('docs/corpus-review/codebook.json', {'labels': {'Shaping': {'unresolved_boundary': False}, 'Extinction': {'unresolved_boundary': False}}})
        for aid in ('one', 'two'):
            (self.root / 'evidence/text').mkdir(parents=True, exist_ok=True)
            (self.root / ('evidence/text/' + aid + '.txt')).write_text('Methods: successive approximations reinforced. Results: acquisition was observed. ' * 10)
        self.write('evidence/index.json', {aid: {'tier': 'full_text' if aid == 'one' else 'ocr_text', 'text': 'evidence/text/' + aid + '.txt', 'source': 'synthetic fixture'} for aid in ('one','two')})
        self.review = m.Review(self.root, integrity=False)
        for stage in ('A', 'B'):
            for aid in ('one', 'two'):
                info = self.review.packet(stage, ids=[aid])
                packet = m.load(info['packet'])
                row = self.row(packet, reviewer='fixture-' + stage + aid, affirmative=stage == 'A')
                pathlib.Path(info['output']).write_text(json.dumps(row) + '\n')
                self.review.ingest(info['packet'], info['output'])
                self.write('evidence/dual-review/executions/' + info['assignment_id'] + '/receipt.json',
                           {'assignment_id': info['assignment_id'], 'reviewer_id': row['reviewer_id'],
                            'thread_ids': ['fixture-native-' + stage + aid], 'status': 'complete'})
        self.third = m.ThirdReview(self.review, self.runtime)
        self.prepared = self.third.prepare(2)
        self.queue = pathlib.Path(self.prepared['queue'])

    def tearDown(self):
        self.temp.cleanup()

    def write(self, rel, obj):
        path = self.root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(obj))
        return path

    def row(self, packet, reviewer='fixture-fresh-C', affirmative=True, index=0):
        source = packet['records'][index]
        return {**{k: source[k] for k in m.BINDINGS}, 'pass': packet['assignment']['pass'],
                'assignment_id': packet['assignment']['assignment_id'], 'reviewer_id': reviewer,
                'article_kind': 'empirical', 'disposition': 'supported',
                'inspected_coverage': 'Methods and Results in full fixture; figures absent.',
                'labels': [{'term': 'Shaping', 'kind': 'process', 'role': 'focal', 'finding': 'implemented', 'locator': 'Methods', 'support': 'Successive approximations were reinforced.'}] if affirmative else [],
                'candidates': [], 'gaps': [],
                'empty_reasons': {'processes': '' if affirmative else 'No qualifying operation', 'principles': 'No qualifying behavioral comparison', 'other_tags': 'No qualifying other tag'}}

    def native(self, info, rows=None, reviewer='fixture-fresh-C', thread='fixture-third-native'):
        packet = m.load(info['packet'])
        rows = rows if rows is not None else [self.row(packet, reviewer=reviewer, index=i) for i in range(len(packet['records']))]
        execution = self.runtime / 'executions' / info['assignment_id']
        execution.mkdir(parents=True)
        answer = {'reviews': rows}
        (execution / 'answer.json').write_text(json.dumps(answer))
        schema = {'properties': {'reviews': {'items': {'type': 'object', 'properties': {'pass': {'enum': ['C']}, 'reviewer_id': {'enum': [reviewer]}}}}}}
        (execution / 'schema.json').write_text(json.dumps(schema))
        events = [{'type': 'thread.started', 'thread_id': thread},
                  {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': json.dumps(answer)}},
                  {'type': 'turn.completed'}]
        (execution / 'events.jsonl').write_text(''.join(json.dumps(x) + '\n' for x in events))
        pathlib.Path(info['output']).write_text(''.join(json.dumps(x) + '\n' for x in rows))
        receipt = {'assignment_id': info['assignment_id'], 'reviewer_id': reviewer, 'thread_ids': [thread],
                   'status': 'native_complete', 'packet_sha256': m.sha(info['packet']), 'schema_sha256': m.sha(execution / 'schema.json'),
                   'supervisor': {'child_closed': True, 'process_group_exited': True, 'exit_code': 0}}
        (execution / 'receipt.json').write_text(json.dumps(receipt))
        return execution / 'receipt.json'

    def validate(self, info, receipt):
        return self.third.validate_output(info['packet'], info['output'], receipt)

    def test_selection_source_only_and_ledger_isolation(self):
        info = self.third.packet(self.queue, ids=self.prepared['pilot_ids'])
        packet = m.load(info['packet'])
        self.assertEqual(info['pass'], 'C')
        self.assertEqual(info['records'], 2)
        self.assertEqual(self.prepared['total'], 2)
        self.assertNotIn('limited', info['uuids'])
        self.assertEqual(set(packet), {'assignment', 'protocol', 'vocabulary', 'codebook', 'records'})
        self.assertNotIn('originals', json.dumps(packet))
        self.assertNotIn('selection_reason', json.dumps(packet))
        receipt = self.native(info)
        result = self.validate(info, receipt)
        self.assertEqual(result['ingested'], 2)
        self.assertEqual(self.review.state()['paired'], 2)
        self.assertEqual(self.review.state()['invalid_or_stale'], [])
        self.assertEqual(len(list((self.review.runtime / 'reviews').glob('*/*.json'))), 4)
        status = self.third.status(self.queue)
        self.assertEqual(status['completed_C'], 2)
        self.assertTrue(all(case['canonical_resolution'] is None for case in status['cases']))
        self.assertTrue(all(case['provisional_matched_original'] == ['A'] for case in status['cases']))
        self.assertEqual(self.third.packet(self.queue)['records'], 0)

    def test_partial_original_preserved_without_repair(self):
        info = self.third.packet(self.queue)
        packet = m.load(info['packet'])
        rows = [self.row(packet, index=i) for i in range(2)]
        rows[1]['labels'].append(copy.deepcopy(rows[1]['labels'][0]))
        receipt = self.native(info, rows)
        original_answer = (receipt.parent / 'answer.json').read_bytes()
        result = self.validate(info, receipt)
        self.assertEqual(len(result['valid_uuids']), 1)
        self.assertEqual(len(result['rejected']), 1)
        self.assertIn('Duplicate affirmative', result['rejected'][0]['reason'])
        self.assertEqual((receipt.parent / 'answer.json').read_bytes(), original_answer)
        self.assertEqual(len(list((self.runtime / 'reviews').glob('*.json'))), 1)

    def test_duplicates_reject_every_occurrence(self):
        info = self.third.packet(self.queue)
        packet = m.load(info['packet'])
        row = self.row(packet)
        receipt = self.native(info, [row, copy.deepcopy(row)])
        result = self.validate(info, receipt)
        self.assertEqual(result['ingested'], 0)
        self.assertEqual(len(result['rejected']), 2)
        self.assertEqual(len(result['missing_uuids']), 1)

    def test_wrong_pass_and_reviewer_are_rejected(self):
        for kind in ('pass', 'reviewer_id'):
            with self.subTest(kind=kind):
                info = self.third.packet(self.queue, size=1)
                row = self.row(m.load(info['packet']))
                row[kind] = 'B' if kind == 'pass' else 'invented-reviewer'
                receipt = self.native(info, [row], reviewer='fixture-C-' + kind, thread='fixture-native-C-' + kind)
                result = self.validate(info, receipt)
                self.assertEqual(result['ingested'], 0)
                self.assertEqual(len(result['rejected']), 1)

    def test_same_original_reviewer_or_thread_holds_before_staging(self):
        for reviewer, thread in [('fixture-Aone', 'fresh'), ('fresh', 'fixture-native-Btwo')]:
            info = self.third.packet(self.queue, size=1)
            receipt = self.native(info, reviewer=reviewer, thread=thread)
            with self.assertRaisesRegex(ValueError, 'reused original'):
                self.validate(info, receipt)
        self.assertFalse((self.runtime / 'reviews').exists())

    def test_unproved_process_exit_holds(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        obj = m.load(receipt)
        obj['supervisor']['process_group_exited'] = False
        receipt.write_text(json.dumps(obj))
        with self.assertRaisesRegex(ValueError, 'exit not proved'):
            self.validate(info, receipt)
        self.assertFalse((self.runtime / 'reviews').exists())

    def test_native_output_cannot_be_repaired(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        row = json.loads(pathlib.Path(info['output']).read_text())
        row['gaps'].append('Changed after native final')
        pathlib.Path(info['output']).write_text(json.dumps(row) + '\n')
        with self.assertRaisesRegex(ValueError, 'differs from original native answer'):
            self.validate(info, receipt)

    def test_missing_completed_turn_holds(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        events = (receipt.parent / 'events.jsonl').read_text().splitlines()
        (receipt.parent / 'events.jsonl').write_text('\n'.join(events[:-1]))
        with self.assertRaisesRegex(ValueError, 'no completed turn'):
            self.validate(info, receipt)

    def test_stale_source_seal_and_AB_original_hold(self):
        info = self.third.packet(self.queue, size=1)
        (self.root / 'evidence/text/one.txt').write_text('Changed primary extraction')
        with self.assertRaisesRegex(ValueError, 'Source/citation/method changed'):
            self.third.packet(self.queue, ids=['one'])
        # The same packet cannot evade current source checks at ingestion.
        receipt = self.native(info)
        with self.assertRaisesRegex(ValueError, 'Source/citation/method changed'):
            self.validate(info, receipt)

    def test_changed_AB_pair_held_even_if_edited_to_otherwise_valid(self):
        queue = m.load(self.queue)
        ref = queue['entries'][0]['originals']['A']
        path = pathlib.Path(ref['path'])
        artifact = m.load(path)
        artifact['review']['gaps'] = ['Changed original judgment']
        artifact['review_hash'] = m.digest(artifact['review'])
        path.write_text(json.dumps(artifact))
        with self.assertRaisesRegex(ValueError, 'Original A/B artifact changed'):
            self.third.packet(self.queue, ids=[queue['entries'][0]['uuid']])

    def test_packet_mutation_and_method_change_hold(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        path = pathlib.Path(info['packet'])
        packet = m.load(path)
        packet['records'][0]['evidence'] += 'Fake methods'
        path.write_text(json.dumps(packet))
        with self.assertRaisesRegex(ValueError, 'seal mismatch'):
            self.validate(info, receipt)
        self.review.hashes['codebook_hash'] = '0' * 64
        with self.assertRaisesRegex(ValueError, 'Queue method changed'):
            self.third.packet(self.queue)

    def test_source_not_truncated_and_exclusions_respected(self):
        info = self.third.packet(self.queue, ids=['one','two'], exclude_ids=['two'], max_chars=10)
        packet = m.load(info['packet'])
        self.assertEqual(info['uuids'], ['one'])
        self.assertTrue(info['oversized_single_article'])
        self.assertEqual(packet['records'][0]['evidence'], self.review.source('one')['evidence'])

    def test_human_residual_and_provisional_majority_not_resolution(self):
        info = self.third.packet(self.queue)
        packet = m.load(info['packet'])
        rows = [self.row(packet, index=i) for i in range(2)]
        rows[0]['labels'][0]['role'] = 'training'
        rows[1]['labels'][0]['term'] = 'Extinction'
        receipt = self.native(info, rows)
        self.validate(info, receipt)
        status = self.third.status(self.queue)
        self.assertEqual(status['human_required_after_C'], 2)
        self.assertTrue(all(case['canonical_resolution'] is None for case in status['cases']))
        self.assertIn('role_or_finding_disagreement', status['cases'][0]['human_reasons'])
        self.assertIn('C_matches_neither_original_term_set', status['cases'][1]['human_reasons'])

    def test_native_artifact_mutation_reopens_hold(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        self.validate(info, receipt)
        (receipt.parent / 'answer.json').write_text('{}')
        with self.assertRaisesRegex(ValueError, 'Saved C native artifact changed'):
            self.third.status(self.queue)

    def test_staged_row_and_claimed_hash_cannot_be_edited_together(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        self.validate(info, receipt)
        path = next((self.runtime / 'reviews').glob('*.json'))
        artifact = m.load(path)
        artifact['review']['gaps'].append('Retrospectively inserted scientific judgment')
        artifact['review_hash'] = m.digest(artifact['review'])
        path.write_text(json.dumps(artifact))
        with self.assertRaisesRegex(ValueError, 'differs from original native answer'):
            self.third.status(self.queue)

    def test_saved_assignment_must_match_actual_sealed_packet(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        self.validate(info, receipt)
        path = next((self.runtime / 'reviews').glob('*.json'))
        artifact = m.load(path)
        artifact['assignment']['created_at'] = 'Changed sealed assignment metadata'
        path.write_text(json.dumps(artifact))
        with self.assertRaisesRegex(ValueError, 'assignment differs from sealed packet'):
            self.third.status(self.queue)

    def test_saved_queue_reference_must_match_active_queue(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        self.validate(info, receipt)
        path = next((self.runtime / 'reviews').glob('*.json'))
        artifact = m.load(path)
        artifact['queue'] = str(self.runtime / 'queues' / 'invented.json')
        path.write_text(json.dumps(artifact))
        with self.assertRaisesRegex(ValueError, 'queue differs from active'):
            self.third.status(self.queue)

    def test_operational_receipt_status_can_change_without_destroying_native_snapshot(self):
        info = self.third.packet(self.queue, size=1)
        receipt = self.native(info)
        self.validate(info, receipt)
        original = m.load(receipt)
        original['status'] = 'complete'
        original['ingested'] = 1
        receipt.write_text(json.dumps(original))
        self.assertEqual(self.third.status(self.queue)['completed_C'], 1)

    def recovery_native(self, info, warning=None):
        receipt_path = self.native(info)
        original = m.load(receipt_path)
        original['status'] = 'failed'
        original['error'] = 'Unknown native stderr diagnostic; preserved and held'
        original.pop('thread_ids', None)
        original['supervisor'].update(reason='complete', exit_signal=None, signal_errors=[])
        receipt_path.write_text(json.dumps(original))
        thread = 'fixture-third-native'
        warning = warning if warning is not None else ('2026-12-01T18:38:56Z  WARN codex_core::shell_snapshot: Failed to delete shell snapshot at AbsolutePathBuf("'
            + str(pathlib.Path.home() / '.codex/shell_snapshots' / thread) + '.123456.sh"): Os { code: 2, kind: NotFound, message: "No such file or directory" }')
        stderr = receipt_path.parent / 'stderr.log'
        stderr.write_text('Reading additional input from stdin...\n' + warning + '\n')
        derived = {**original, 'status': 'native_complete', 'thread_ids': [thread],
                   'recovery': {'original_receipt': str(receipt_path), 'original_receipt_sha256': m.sha(receipt_path),
                                'stderr_sha256': m.sha(stderr), 'reason': 'completed_native_missing_shell_snapshot_cleanup_ENOENT',
                                'recovered_at': '2026-12-01T19:00:00Z'}}
        recovery_path = receipt_path.parent / 'recovery-native-receipt.json'
        recovery_path.write_text(json.dumps(derived))
        return recovery_path, receipt_path

    def test_exact_completed_cleanup_recovery_preserves_failed_original(self):
        info = self.third.packet(self.queue, size=1)
        derived, original = self.recovery_native(info)
        raw = original.read_bytes()
        result = self.validate(info, derived)
        self.assertEqual(result['ingested'], 1)
        self.assertEqual(original.read_bytes(), raw)
        self.assertEqual(m.load(original)['status'], 'failed')
        self.assertEqual(self.third.status(self.queue)['completed_C'], 1)

    def test_recovery_rejects_other_thread_errno_path_and_unknown_warning(self):
        template = ('2026-12-01T18:38:56Z  WARN codex_core::shell_snapshot: Failed to delete shell snapshot at AbsolutePathBuf("'
            + str(pathlib.Path.home() / '.codex/shell_snapshots/fixture-third-native') + '.123456.sh"): Os { code: 2, kind: NotFound, message: "No such file or directory" }')
        warnings = [template.replace('fixture-third-native', 'foreign-thread'),
                    template.replace('code: 2', 'code: 13'),
                    template.replace('/.codex/shell_snapshots/', '/.codex/other_snapshots/'),
                    template + '\nAuthentication failed',
                    'Reading additional input from stdin...']
        for warning in warnings:
            with self.subTest(warning=warning):
                info = self.third.packet(self.queue, size=1)
                derived, _ = self.recovery_native(info, warning)
                with self.assertRaisesRegex(ValueError, 'Recovery has unknown|requires exact current-thread'):
                    self.validate(info, derived)
        self.assertFalse((self.runtime / 'reviews').exists())

    def test_saved_recovery_rechecks_original_failed_receipt_and_stderr(self):
        info = self.third.packet(self.queue, size=1)
        derived, original = self.recovery_native(info)
        self.validate(info, derived)
        raw = original.read_bytes()
        changed = m.load(original)
        changed['error'] = 'Changed operational failure'
        original.write_text(json.dumps(changed))
        with self.assertRaisesRegex(ValueError, 'Original failed receipt changed'):
            self.third.status(self.queue)
        original.write_bytes(raw)
        (original.parent / 'stderr.log').write_text('Authentication failed\n')
        with self.assertRaisesRegex(ValueError, 'Recovery stderr bytes changed'):
            self.third.status(self.queue)

    def test_recovery_cannot_change_actual_reviewer_assignment_or_native_exit(self):
        for field, value in [('reviewer_id', 'invented-reviewer'), ('assignment_id', 'foreign-assignment')]:
            with self.subTest(field=field):
                info = self.third.packet(self.queue, size=1)
                derived, _ = self.recovery_native(info)
                obj = m.load(derived)
                obj[field] = value
                derived.write_text(json.dumps(obj))
                with self.assertRaises(ValueError):
                    self.validate(info, derived)
        info = self.third.packet(self.queue, size=1)
        derived, original = self.recovery_native(info)
        old = m.load(original)
        old['supervisor']['exit_code'] = 1
        original.write_text(json.dumps(old))
        current = m.load(derived)
        current['supervisor']['exit_code'] = 1
        current['recovery']['original_receipt_sha256'] = m.sha(original)
        derived.write_text(json.dumps(current))
        with self.assertRaisesRegex(ValueError, 'exit not proved'):
            self.validate(info, derived)

    def use_new_diagnostic_reason(self, path):
        obj = m.load(path)
        obj['recovery']['reason'] = 'completed_native_recovered_transport_or_snapshot_diagnostic'
        path.write_text(json.dumps(obj))

    @staticmethod
    def stream_warning(error='websocket closed by server before response.completed', n=1, printed=None):
        printed = n if printed is None else printed
        return ('2026-12-02T04:37:52.859747Z  WARN codex_core::responses_retry: stream disconnected - retrying sampling request '
                f'({n}/5 in 184ms)... turn_id=01a23501-4cdc-72f3-be9a-dbfe385d3ea2 retries={printed} max_retries=5 sampling_error=stream disconnected before completion: ' + error)

    def test_new_reason_recovers_exact_stream_warning_with_originals_preserved(self):
        info = self.third.packet(self.queue, size=1)
        derived, original = self.recovery_native(info, self.stream_warning())
        original_bytes = original.read_bytes()
        self.use_new_diagnostic_reason(derived)
        result = self.validate(info, derived)
        self.assertEqual(result['ingested'], 1)
        self.assertEqual(original.read_bytes(), original_bytes)
        self.assertEqual(self.third.status(self.queue)['completed_C'], 1)

    def test_new_snapshot_policy_both_formats_prior_uuid_but_old_reason_stays_narrow(self):
        uuid = '01a23543-9557-79d1-bcb4-e7c0ec62e18c'
        quoted = ('2026-12-02T06:00:27Z  WARN codex_core::shell_snapshot: Failed to delete shell snapshot at "'
                  + str(pathlib.Path.home() / '.codex/shell_snapshots' / uuid)
                  + '.123.sh": Os { code: 2, kind: NotFound, message: "No such file or directory" }')
        absolute = quoted.replace(' at "', ' at AbsolutePathBuf("').replace('.sh": Os', '.sh"): Os')
        for line in [quoted, absolute]:
            self.assertTrue(m.expected_missing_snapshot(line, 'fixture-third-native'))
        info = self.third.packet(self.queue, size=1)
        derived, original = self.recovery_native(info, quoted)
        with self.assertRaisesRegex(ValueError, 'unknown stderr'):
            self.validate(info, derived)
        self.use_new_diagnostic_reason(derived)
        self.assertEqual(self.validate(info, derived)['ingested'], 1)

    def test_new_warning_policy_does_not_accept_auth_quota_other_paths_or_retry_mismatch(self):
        tls = 'IO error: peer closed connection without sending TLS close_notify: https://docs.rs/rustls/latest/rustls/manual/_03_howto/index.html#unexpected-eof'
        for n in range(1,6):
            self.assertTrue(m.expected_recovered_stream_retry(self.stream_warning(tls, n)))
            self.assertTrue(m.expected_recovered_stream_retry(self.stream_warning(n=n)))
        bad = [self.stream_warning(n=0),self.stream_warning(n=6),self.stream_warning(n=1,printed=2),
               self.stream_warning('Authentication failed'),self.stream_warning('quota exceeded'),
               self.stream_warning() + ' unknown detail']
        for warning in bad:
            self.assertFalse(m.expected_recovered_stream_retry(warning))
        info = self.third.packet(self.queue, size=1)
        derived, _ = self.recovery_native(info, self.stream_warning() + '\nAuthentication failed')
        self.use_new_diagnostic_reason(derived)
        with self.assertRaisesRegex(ValueError, 'unknown stderr'):
            self.validate(info, derived)
        outside = ('2026-12-02T06:00:27Z  WARN codex_core::shell_snapshot: Failed to delete shell snapshot at "'
                   + str(pathlib.Path.home() / '.codex/not_snapshots/01a23543-9557-79d1-bcb4-e7c0ec62e18c.123.sh')
                   + '": Os { code: 2, kind: NotFound, message: "No such file or directory" }')
        self.assertFalse(m.expected_missing_snapshot(outside, 'fixture-third-native'))
        self.assertFalse(m.expected_missing_snapshot(outside.replace('code: 2','code: 13'), 'fixture-third-native'))

    def test_new_diagnostic_never_bypasses_native_final_failure_or_exit(self):
        info = self.third.packet(self.queue, size=1)
        derived, original = self.recovery_native(info, self.stream_warning())
        self.use_new_diagnostic_reason(derived)
        events = original.parent / 'events.jsonl'
        raw = events.read_text()
        events.write_text(raw + json.dumps({'type':'turn.failed'}) + '\n')
        with self.assertRaisesRegex(ValueError, 'Native failure event'):
            self.validate(info, derived)
        events.write_text('\n'.join(raw.splitlines()[:-1]))
        with self.assertRaisesRegex(ValueError, 'no completed turn'):
            self.validate(info, derived)

    def test_c_runtime_cannot_be_main_or_nested_reviews(self):
        for runtime in (self.review.runtime, self.review.runtime / 'reviews/C'):
            with self.assertRaises(ValueError):
                m.ThirdReview(self.review, runtime)


if __name__ == '__main__':
    unittest.main()
