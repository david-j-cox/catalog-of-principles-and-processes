import importlib.util
import json
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('review', pathlib.Path(__file__).with_name('review.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.records = [{'id': 'article-one', 'title': 'Article One', 'abstract': 'Contingent food maintained responding.'},
                        {'id': 'article-two', 'title': 'Article Two', 'abstract': ''}]
        self.write('data.json', self.records)
        self.write('.validation/label_kinds.json', {'kinds': {'Shaping': 'process', 'Reinforcement': 'principle'}})
        self.write('docs/corpus-review/codebook.json', {'labels': {'Shaping': {'unresolved_boundary': False}, 'Reinforcement': {'unresolved_boundary': True}}})
        text = self.root / 'evidence/text/one.txt'
        text.parent.mkdir(parents=True)
        text.write_text('Methods\n' + 'Long body ' * 12000 + '\nResults: acquisition was observed.')
        self.write('evidence/index.json', {'article-one': {'tier': 'full_text', 'text': 'evidence/text/one.txt', 'source': 'fixture'}})
        self.review = module.Review(self.root)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, rel, value):
        file = self.root / rel
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(value))

    def packet(self, stage='A', aid='article-one'):
        info = self.review.packet(stage, ids=[aid])
        return info, json.loads(pathlib.Path(info['packet']).read_text())

    def row(self, packet, reviewer='fresh-A'):
        src = packet['records'][0]
        return {**{k: src[k] for k in module.BINDINGS}, 'pass': packet['assignment']['pass'],
                'assignment_id': packet['assignment']['assignment_id'], 'reviewer_id': reviewer,
                'article_kind': 'empirical', 'disposition': 'supported', 'inspected_coverage': 'Methods and results; no figures supplied.',
                'labels': [{'term': 'Shaping', 'kind': 'process', 'role': 'focal', 'finding': 'implemented', 'locator': 'Methods', 'support': 'Successive approximations were reinforced.'}],
                'candidates': [], 'gaps': [], 'empty_reasons': {'processes': '', 'principles': 'No relation established', 'other_tags': 'No substantial measure'}}

    def ingest(self, info, row):
        output = pathlib.Path(info['output'])
        output.write_text(json.dumps(row) + '\n')
        return self.review.ingest(info['packet'], output)

    def test_full_text_not_truncated_and_packet_is_blind(self):
        info, packet = self.packet()
        self.assertGreater(len(packet['records'][0]['evidence']), 80000)
        rec = packet['records'][0]
        self.assertNotIn('processes', rec)
        self.assertNotIn('excluded', rec['citation'])
        self.assertNotIn('review', rec)
        self.assertEqual(len(packet['records']), 1)

    def test_reorder_preserves_coverage_append_enters_queue(self):
        info, packet = self.packet()
        self.ingest(info, self.row(packet))
        self.write('data.json', self.records[::-1] + [{'id': 'new-weekly', 'title': 'New article'}])
        later = module.Review(self.root)
        self.assertEqual(later.state()['completed_A'], 1)
        self.assertEqual(later.state()['pending_A'], 2)

    def test_changed_source_or_vocabulary_reopens(self):
        info, packet = self.packet()
        self.ingest(info, self.row(packet))
        (self.root / 'evidence/text/one.txt').write_text('Changed source')
        later = module.Review(self.root)
        self.assertEqual(later.state()['completed_A'], 0)
        self.assertEqual(len(later.state()['invalid_or_stale']), 1)

    def test_stale_packet_rejected_before_writes(self):
        info, packet = self.packet()
        row = self.row(packet)
        (self.root / 'evidence/text/one.txt').write_text('Changed source')
        with self.assertRaisesRegex(ValueError, 'Stale packet'):
            self.ingest(info, row)
        self.assertFalse((self.review.runtime / 'reviews').exists())

    def test_distinct_contexts_for_passes(self):
        info, packet = self.packet('A')
        self.ingest(info, self.row(packet, 'same-context'))
        other, p2 = self.packet('B')
        with self.assertRaisesRegex(ValueError, 'different fresh'):
            self.ingest(other, self.row(p2, 'same-context'))
        self.ingest(other, self.row(p2, 'fresh-B'))
        self.assertEqual(self.review.state()['paired'], 1)

    def test_source_limited_empty_assessment_counted_not_accuracy(self):
        for stage in ('A', 'B'):
            info, packet = self.packet(stage, 'article-two')
            row = self.row(packet, 'fresh-' + stage)
            row.update(article_kind='undetermined', disposition='insufficient_source', labels=[], gaps=['Need primary abstract'], empty_reasons={'processes': 'Title only', 'principles': 'Title only', 'other_tags': 'Title only'})
            self.ingest(info, row)
        summary = module.compare(self.review)
        self.assertEqual(summary['source_limited_pairs'], 1)
        self.assertEqual(summary['label_reliability']['n'], 0)
        self.assertEqual(summary['source_limited_breakdown']['physical_limited_tier_pairs_n'], 1)
        self.assertEqual(summary['readable_source_tier_label_reliability']['n'], 0)
        self.assertEqual(summary['readable_source_tier_abstentions'], [])

    def test_readable_tier_keeps_sufficiency_and_label_disagreements_visible(self):
        for stage in ('A', 'B'):
            info, packet = self.packet(stage)
            row = self.row(packet, 'fresh-' + stage)
            if stage == 'B':
                row.update(disposition='insufficient_source', labels=[], gaps=['Synthetic coder abstention despite supplied body'],
                           empty_reasons={'processes': 'Abstained', 'principles': 'Abstained', 'other_tags': 'Abstained'})
            self.ingest(info, row)
        summary = module.compare(self.review)
        self.assertEqual(summary['source_limited_pairs'], 1)
        self.assertEqual(summary['label_reliability']['n'], 0, 'historical outcome-conditioned denominator remains unchanged')
        counts = summary['source_limited_breakdown']
        self.assertEqual(counts['same_binding_pairs_n'], 1)
        self.assertEqual(counts['physical_limited_tier_pairs_n'], 0)
        self.assertEqual(counts['one_coder_insufficient_on_readable_tier_n'], 1)
        self.assertEqual(counts['both_coders_insufficient_on_readable_tier_n'], 0)
        self.assertEqual(counts['label_disagreements_on_insufficient_readable_tier_n'], 1)
        metrics = summary['readable_source_tier_label_reliability']
        self.assertEqual(metrics['n'], 1)
        self.assertEqual(metrics['exact_set_agreement'], 0)
        self.assertEqual(metrics['mean_jaccard_nonempty_union'], 0)
        self.assertEqual(metrics['per_label']['Shaping']['A_positive'], 1)
        self.assertEqual(metrics['per_label']['Shaping']['B_positive'], 0)
        self.assertEqual(summary['readable_source_tier_disposition_agreement'], 0)
        self.assertEqual(summary['readable_source_tier_article_kind_agreement'], 1)
        abstention = summary['readable_source_tier_abstentions'][0]
        self.assertEqual(abstention['uuid'], 'article-one')
        self.assertEqual(abstention['A_labels'], ['Shaping'])
        self.assertEqual(abstention['B_labels'], [])
        self.assertEqual(abstention['B_disposition'], 'insufficient_source')

    def test_readable_tier_joint_abstention_is_reported_separately_from_missing_text(self):
        for stage in ('A', 'B'):
            info, packet = self.packet(stage)
            row = self.row(packet, 'fresh-' + stage)
            row.update(disposition='insufficient_source', labels=[], gaps=['Synthetic joint abstention'],
                       empty_reasons={'processes': 'Abstained', 'principles': 'Abstained', 'other_tags': 'Abstained'})
            self.ingest(info, row)
        summary = module.compare(self.review)
        self.assertEqual(summary['label_reliability']['n'], 0)
        self.assertEqual(summary['source_limited_breakdown']['physical_limited_tier_pairs_n'], 0)
        self.assertEqual(summary['source_limited_breakdown']['both_coders_insufficient_on_readable_tier_n'], 1)
        metrics = summary['readable_source_tier_label_reliability']
        self.assertEqual(metrics['n'], 1)
        self.assertEqual(metrics['both_empty'], 1)
        self.assertEqual(metrics['exact_set_agreement'], 1)
        self.assertIsNone(metrics['mean_jaccard_nonempty_union'])
        self.assertEqual(len(summary['readable_source_tier_abstentions']), 1)

    def test_held_term_and_wrong_kind_rejected(self):
        _, packet = self.packet()
        row = self.row(packet)
        row['labels'][0].update(term='Reinforcement', kind='principle', finding='observed')
        with self.assertRaisesRegex(ValueError, 'Held codebook'):
            self.review.validate(row, packet['assignment'])

    def test_fresh_packet_reservations(self):
        one = self.review.packet('A', size=1)
        two = self.review.packet('A', size=1)
        self.assertNotEqual(one['uuids'], two['uuids'])

    def test_packet_tampering_rejected(self):
        info, packet = self.packet()
        row = self.row(packet)
        packet['records'][0]['evidence'] = 'Replaced content'
        pathlib.Path(info['packet']).write_text(json.dumps(packet))
        with self.assertRaisesRegex(ValueError, 'Packet seal'):
            self.ingest(info, row)

    def test_next_pair_resumes_missing_pass_without_redoing_completed(self):
        pair = self.review.next_pair(size=1, restrict_ids=['article-one'])
        packet = json.loads(pathlib.Path(pair['A']['packet']).read_text())
        self.ingest(pair['A'], self.row(packet))
        resumed = self.review.next_pair(size=1, restrict_ids=['article-one'])
        self.assertIsNone(resumed['A'])
        self.assertEqual(resumed['B']['uuids'], ['article-one'])
        packet_b = json.loads(pathlib.Path(resumed['B']['packet']).read_text())
        self.ingest(resumed['B'], self.row(packet_b, 'fresh-B'))
        self.assertEqual(self.review.next_pair(size=1, restrict_ids=['article-one']), {'A': None, 'B': None})

    def test_next_pair_excludes_all_pending_or_running_pair_uuids(self):
        first = self.review.next_pair(size=1, restrict_ids=['article-one'])
        blocked = first['A']['uuids']
        second = self.review.next_pair(size=2, exclude_ids=blocked)
        self.assertEqual(second['A']['uuids'], ['article-two'])
        self.assertEqual(second['B']['uuids'], ['article-two'])
        self.assertEqual(self.review.next_pair(size=2, exclude_ids=['article-one', 'article-two']), {'A': None, 'B': None})

    def test_next_pair_exclusion_does_not_redo_completed_member_of_partial_pair(self):
        first, packet = self.packet('A', 'article-one')
        self.ingest(first, self.row(packet))
        pair = self.review.next_pair(size=2, exclude_ids=['article-two'])
        self.assertIsNone(pair['A'])
        self.assertEqual(pair['B']['uuids'], ['article-one'])

    def test_retry_packet_is_fresh_same_pass_and_identical_sealed_evidence(self):
        info, original = self.packet('A')
        original_bytes = pathlib.Path(info['packet']).read_text()
        retry = self.review.retry_packet(info['packet'])
        fresh = json.loads(pathlib.Path(retry['packet']).read_text())
        self.assertNotEqual(retry['assignment_id'], info['assignment_id'])
        self.assertEqual(retry['retry_of'], info['assignment_id'])
        self.assertEqual(retry['pass'], 'A')
        self.assertEqual(fresh['records'], original['records'])
        for field in ('protocol', 'codebook', 'vocabulary'):
            self.assertEqual(fresh[field], original[field])
        self.assertEqual(pathlib.Path(info['packet']).read_text(), original_bytes)
        self.assertEqual(json.loads((pathlib.Path(retry['packet']).parent / 'packet-seal.json').read_text())['sha256'], module.digest(fresh))
        with self.assertRaisesRegex(ValueError, 'retry a retry'):
            self.review.retry_packet(retry['packet'])

    def test_retry_packet_rejects_changed_source_completed_pass_and_modified_seal(self):
        info, original = self.packet('A')
        (self.root / 'evidence/text/one.txt').write_text('Changed source')
        with self.assertRaisesRegex(ValueError, 'Stale retry packet'):
            self.review.retry_packet(info['packet'])
        (self.root / 'evidence/text/one.txt').write_text(original['records'][0]['evidence'])
        self.ingest(info, self.row(original))
        with self.assertRaisesRegex(ValueError, 'already has a validated'):
            self.review.retry_packet(info['packet'])
        original['records'][0]['evidence'] = 'Unsealed change'
        pathlib.Path(info['packet']).write_text(json.dumps(original))
        with self.assertRaisesRegex(ValueError, 'Packet seal'):
            self.review.retry_packet(info['packet'])

    def test_retry_packet_rejects_sealed_payloads_inconsistent_with_method_hashes(self):
        for payload in ('protocol', 'codebook', 'vocabulary'):
            info, original = self.packet('A')
            original[payload] = 'Different method' if payload == 'protocol' else {'changed': True}
            pathlib.Path(info['packet']).write_text(json.dumps(original))
            (pathlib.Path(info['packet']).parent / 'packet-seal.json').write_text(json.dumps({'sha256': module.digest(original)}))
            with self.assertRaisesRegex(ValueError, f'Stale retry {payload} payload'):
                self.review.retry_packet(info['packet'])

    def test_kappa_jaccard_denominators_and_degenerate_labels(self):
        result = module.reliability([({'x'}, {'x'}), ({'x'}, set()), (set(), {'x'}), (set(), set())], ['x', 'unused'])
        self.assertEqual(result['n'], 4)
        self.assertEqual(result['both_empty'], 1)
        self.assertEqual(result['exact_set_agreement'], .5)
        self.assertAlmostEqual(result['mean_jaccard_nonempty_union'], 1/3)
        self.assertEqual(result['per_label']['x']['kappa'], 0)
        self.assertIsNone(result['per_label']['unused']['kappa'])

    def test_validate_output_preserves_valid_originals_without_writes(self):
        info = self.review.packet('A', ids=['article-one', 'article-two'])
        packet = json.loads(pathlib.Path(info['packet']).read_text())
        valid = self.row(packet)
        invalid = self.row({**packet, 'records': [packet['records'][1]]})
        original = json.dumps(valid) + '\n' + json.dumps(invalid) + '\n'
        output = pathlib.Path(info['output'])
        output.write_text(original)
        result = self.review.validate_output(info['packet'], output)
        self.assertEqual(result['valid_uuids'], ['article-one'])
        self.assertEqual(len(result['rejected']), 1)
        self.assertEqual(result['rejected'][0]['uuid'], 'article-two')
        self.assertEqual(result['missing_uuids'], [])
        self.assertEqual(output.read_text(), original)
        self.assertFalse((self.review.runtime / 'reviews').exists())
        derived = output.with_name('valid-only.jsonl')
        derived.write_text(json.dumps(valid) + '\n')
        self.review.ingest(info['packet'], derived)
        self.assertEqual(self.review.state()['completed_A'], 1)
        self.assertEqual(self.review.state()['pending_A'], 1)
        self.assertEqual(output.read_text(), original)

    def test_validate_output_rejects_all_duplicate_occurrences_and_bad_json(self):
        info, packet = self.packet()
        row = self.row(packet)
        output = pathlib.Path(info['output'])
        output.write_text(json.dumps(row) + '\n{bad json\n' + json.dumps(row) + '\nnull\n')
        result = self.review.validate_output(info['packet'], output)
        self.assertEqual(result['valid_uuids'], [])
        self.assertEqual(len(result['rejected']), 4)
        self.assertEqual([r['line'] for r in result['rejected']], [1, 2, 3, 4])

    def test_validate_output_requires_packet_seal(self):
        info, packet = self.packet()
        row = self.row(packet)
        output = pathlib.Path(info['output'])
        output.write_text(json.dumps(row) + '\n')
        packet['records'][0]['evidence'] = 'Changed after dispatch'
        pathlib.Path(info['packet']).write_text(json.dumps(packet))
        with self.assertRaisesRegex(ValueError, 'Packet seal'):
            self.review.validate_output(info['packet'], output)


if __name__ == '__main__':
    unittest.main()
