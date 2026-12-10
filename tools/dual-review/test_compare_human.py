"""Synthetic fixtures only; no real participant, Auth account or hosted data."""
import copy
import json
import pathlib
import stat
import unittest

from compare_human import analyze_local, analyze_owner_export, metrics, read_json, report, write_private
from review import BINDINGS, Review, digest
from test_local_review import Fixture, AID

HUMAN = '10000000-0000-4000-8000-000000000001'
TASK = '20000000-0000-4000-8000-000000000001'
BASE = '30000000-0000-4000-8000-000000000001'
ASSISTED = '30000000-0000-4000-8000-000000000002'


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        self.fixture = Fixture()
        self.review = Review(self.fixture.root)
        self.source = self.review.source(AID)
        self.pair = self.review.assessments()[0]
        for stage in ('A', 'B'):
            row = self.pair[stage][AID]
            self.fixture.write(f'evidence/dual-review/executions/{row["assignment_id"]}/receipt.json',
                               {'reviewer_id': row['reviewer_id'], 'status': 'complete', 'thread_ids': [f'synthetic-test-thread-{stage}']})

    def tearDown(self):
        self.fixture.close()

    def export(self):
        bound = {k: self.source[k] for k in BINDINGS} | {'article_version': 7}
        binding_bytes = json.dumps(bound, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
        key = digest(binding_bytes.encode())
        ai = []
        for stage in ('A', 'B'):
            row = self.pair[stage][AID]
            artifact = json.loads((self.review.runtime / 'reviews' / stage / f'{AID}-{digest(row)[:16]}.json').read_text())
            ai.append({'binding_key': key, 'pass': stage, 'review_hash': digest(row),
                       'review_bytes': json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(',', ':')),
                       'assignment': artifact['assignment'], 'reviewer_id': row['reviewer_id'],
                       'thread_id': f'synthetic-test-thread-{stage}'})
        payload = {'binding_key': key, 'binding_bytes': binding_bytes, 'article_id': AID, 'article_version': 7,
                   'citation': self.source['citation'], 'source': {'url': 'https://example.org/source', 'tier': 'full_text',
                    'coverage': 'Complete synthetic extraction; images not included.', 'text': self.source['evidence'],
                    'redistribution': {'allowed': True, 'license': 'Synthetic fixture permission only', 'evidence_hash': bound['evidence_hash']}},
                   'source_evidence_bytes': json.dumps({'text': self.source['evidence'], 'tier': 'full_text', 'source': 'fixture'},
                                                       sort_keys=True, ensure_ascii=False, separators=(',', ':')),
                   'method_bytes': {k: json.dumps(v, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
                                    for k, v in [('protocol', self.review.protocol), ('codebook', self.review.codebook), ('vocabulary', self.review.vocab)]},
                   'assessments': [{k: v for k, v in row.items() if k not in ('binding_key', 'pass')} for row in ai]}
        assessment = {k: copy.deepcopy(self.pair['A'][AID][k]) for k in ('labels', 'candidates', 'article_kind', 'disposition', 'empty_reasons', 'gaps', 'inspected_coverage')}
        assessment.update({'evidence': {'basis': 'full_text', 'locator': 'Methods', 'source_url': 'https://example.org/source', 'rationale': 'Synthetic source-specific observation.'},
                           'prior_exposure': {'canonical': False, 'ai': False}, 'source_alignment': 'packet_text', 'ai_feedback': []})
        return {'schema_version': 1, 'export_type': 'private_owner_coding_comparison', 'snapshot_at': '2026-11-15T12:00:00Z',
                'tables': {'coding_items': [{'binding_key': key, 'article_id': AID, 'article_version': 7, 'payload': payload,
                                             'current': True, 'imported_at': '2026-11-15T08:00:00Z', 'manifest_hash': 'f'*64}],
                           'coding_ai': ai,
                           'coding_tasks': [{'id': TASK, 'binding_key': key, 'user_id': HUMAN,
                                             'created_at': '2026-11-15T09:00:00Z', 'revealed_at': None}],
                           'coding_human': [{'id': BASE, 'task_id': TASK, 'user_id': HUMAN, 'request_id': BASE, 'phase': 'baseline',
                                             'assessment': assessment, 'created_at': '2026-11-15T10:00:00Z'}],
                           'articles': [{'id': AID, 'version': 7, 'excluded': False}]}}

    def no_url_export(self):
        value=self.export();tables=value['tables'];item=tables['coding_items'][0];payload=item['payload']
        payload['citation'].update(url='',doi=None)
        bound=json.loads(payload['binding_bytes']);bound.update(citation_hash=digest(payload['citation']),evidence_tier='title_only',evidence_hash=digest({'text':'','tier':'title_only','source':'fixture'}))
        payload['source']={'url':None,'tier':'title_only','coverage':'No source URL or DOI recorded.','redistribution':{'allowed':False,'license':None}}
        payload.pop('source_evidence_bytes',None)
        for entry in tables['coding_ai']:
            row=json.loads(entry['review_bytes']);row.update({k:bound[k] for k in BINDINGS})
            row.update(labels=[],candidates=[],article_kind='undetermined',disposition='insufficient_source',gaps=['Source unavailable'],empty_reasons={k:'No source accessed' for k in ('processes','principles','other_tags')})
            entry.update(review_bytes=json.dumps(row,sort_keys=True,ensure_ascii=False,separators=(',',':')),review_hash=digest(row))
        payload['assessments']=[{k:v for k,v in entry.items() if k not in ('binding_key','pass')}for entry in tables['coding_ai']]
        self.rebind_export(value,bound)
        assessment=tables['coding_human'][0]['assessment']
        assessment.update(labels=[],candidates=[],article_kind='undetermined',disposition='insufficient_source',source_alignment='not_accessed',gaps=['No source URL or DOI recorded.'],empty_reasons={k:'No source accessed' for k in ('processes','principles','other_tags')})
        assessment['evidence'].update(basis='not_accessed',locator='',source_url=None,rationale='No source URL was available, so no source was accessed.')
        return value

    def rebind_export(self,value,bound=None):
        tables=value['tables'];item=tables['coding_items'][0];payload=item['payload']
        bound=bound or json.loads(payload['binding_bytes']);bound['citation_hash']=digest(payload['citation'])
        payload['binding_bytes']=json.dumps(bound,sort_keys=True,ensure_ascii=False,separators=(',',':'));key=digest(payload['binding_bytes'].encode())
        item['binding_key']=payload['binding_key']=tables['coding_tasks'][0]['binding_key']=key
        for entry in tables['coding_ai']:
            row=json.loads(entry['review_bytes']);row.update({k:bound[k] for k in BINDINGS})
            entry.update(binding_key=key,review_bytes=json.dumps(row,sort_keys=True,ensure_ascii=False,separators=(',',':')),review_hash=digest(row))
        payload['assessments']=[{k:v for k,v in entry.items() if k not in ('binding_key','pass')}for entry in tables['coding_ai']]

    def analyze(self, value):
        return report(analyze_owner_export(value, 'synthetic-owner-export.json'), [])

    def test_genuine_missing_url_is_retained_as_source_limited_descriptive_never_primary_IRR(self):
        for basis in ('metadata','not_accessed'):
            value=self.no_url_export();value['tables']['coding_human'][0]['assessment']['evidence']['basis']=basis
            result=self.analyze(value)
            self.assertEqual(result['summary']['structural_holds_n'],0)
            self.assertEqual(result['summary']['eligible_baseline_n'],0)
            record=result['records'][0];self.assertIsNone(record['human_evidence_source_url'])
            self.assertIn('no_recorded_source_url',record['exclusion_reasons']);self.assertIn('source_limited',record['exclusion_reasons'])
            self.assertEqual(record['stratum'],'source_limited_descriptive')

    def test_missing_url_exception_cannot_hide_known_links_or_substantive_claims(self):
        for field in ('source','citation','doi'):
            value=self.no_url_export();payload=value['tables']['coding_items'][0]['payload']
            if field=='source':payload['source']['url']='https://primary.example/source'
            elif field=='citation':payload['citation']['url']='https://journal.example/paper'
            else:payload['citation']['doi']='10.1234/known'
            self.rebind_export(value)
            self.assertEqual(self.analyze(value)['summary']['structural_holds_n'],1)
        mutations=[lambda p:p['evidence'].update(source_url=''),lambda p:p['evidence'].update(source_url='file:///private/paper'),lambda p:p['evidence'].update(source_url='http://127.0.0.1/paper'),
                   lambda p:p['evidence'].update(basis='abstract'),lambda p:p['evidence'].update(basis='full_text'),lambda p:p.update(source_alignment='external_source'),lambda p:p.update(article_kind='empirical'),lambda p:p.update(disposition='provisional'),lambda p:p['evidence'].update(rationale='界'*9000),lambda p:p.update(candidates=['Shaping']),lambda p:p.update(gaps=[])]
        for mutate in mutations:
            value=self.no_url_export();mutate(value['tables']['coding_human'][0]['assessment'])
            self.assertEqual(self.analyze(value)['summary']['structural_holds_n'],1)

    def test_metrics_have_known_denominators_kappa_and_empty_handling(self):
        value = metrics([({'x'}, {'x'}), ({'x'}, set()), (set(), {'x'}), (set(), set())], ['x', 'never'])
        self.assertEqual(value['n'], 4)
        self.assertEqual(value['exact_set_agreement_n'], 2)
        self.assertEqual(value['both_empty_n'], 1)
        self.assertAlmostEqual(value['mean_jaccard_nonempty_union'], 1/3)
        self.assertEqual(value['per_label']['x']['kappa'], 0)
        self.assertIsNone(value['per_label']['never']['kappa'])
        self.assertIsNone(metrics([], ['x'])['per_label']['x']['kappa'])

    def test_empty_report_claims_no_human_evidence(self):
        result = report([], [])
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertTrue(result['summary']['no_human_data'])
        self.assertEqual(result['comparisons'], [])

    def test_current_source_aligned_unexposed_baseline_compares_separate_passes(self):
        result = self.analyze(self.export())
        self.assertEqual(result['summary']['eligible_baseline_n'], 1)
        self.assertEqual(result['summary']['structural_holds_n'], 0)
        self.assertEqual(result['comparisons'][0]['baseline_vs_AI']['A']['exact_set_agreement'], 1)
        self.assertEqual(result['comparisons'][0]['baseline_vs_AI']['B']['n'], 1)
        self.assertEqual(result['records'][0]['human_identity']['value'], HUMAN)
        self.assertIn('not_reauthenticated', result['records'][0]['human_identity']['basis'])
        self.assertEqual(result['records'][0]['AI']['A']['reviewer_id'], 'actual-fresh-A')

    def test_canonical_and_AI_exposure_are_excluded_but_described(self):
        for exposure in ('canonical', 'ai'):
            value = self.export()
            value['tables']['coding_human'][0]['assessment']['prior_exposure'][exposure] = True
            result = self.analyze(value)
            self.assertEqual(result['summary']['eligible_baseline_n'], 0)
            self.assertEqual(result['records'][0]['stratum'], 'exposed_baseline_descriptive')
            self.assertEqual(result['comparisons'][0]['baseline_vs_AI']['A']['n'], 1)

    def test_external_coverage_is_not_independent_same_evidence(self):
        value = self.export()
        value['tables']['coding_human'][0]['assessment']['source_alignment'] = 'external_source'
        result = self.analyze(value)
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertEqual(result['records'][0]['stratum'], 'external_or_unaccessed_descriptive')

    def test_packet_source_mismatch_and_permission_absence_are_held(self):
        for mutate in (lambda p: p['source'].update(text='Different text'),
                       lambda p: p['source']['redistribution'].update(allowed=False)):
            value = self.export(); mutate(value['tables']['coding_items'][0]['payload'])
            result = self.analyze(value)
            self.assertEqual(result['summary']['eligible_baseline_n'], 0)
            self.assertEqual(result['summary']['structural_holds_n'], 1)
            self.assertEqual(result['comparisons'], [])

    def test_article_version_and_superseded_items_are_stale_descriptive(self):
        for mutate in (lambda t: t['articles'][0].update(version=8), lambda t: t['coding_items'][0].update(current=False)):
            value = self.export(); mutate(value['tables'])
            result = self.analyze(value)
            self.assertEqual(result['summary']['eligible_baseline_n'], 0)
            self.assertEqual(result['records'][0]['stratum'], 'stale_historical_descriptive')
            self.assertIn('stale_snapshot', result['records'][0]['exclusion_reasons'])

    def test_assisted_has_own_stratum_and_requires_baseline_reveal_order(self):
        value = self.export()
        value['tables']['coding_tasks'][0]['revealed_at'] = '2026-11-15T10:30:00Z'
        assisted = copy.deepcopy(value['tables']['coding_human'][0])
        assisted.update(id=ASSISTED, request_id=ASSISTED, phase='assisted', created_at='2026-11-15T11:00:00Z')
        assisted['assessment']['prior_exposure']['ai'] = True
        assisted['assessment']['ai_feedback'] = [{'pass': stage, 'review_hash': value['tables']['coding_ai'][i]['review_hash'],
                                                  'outcome': 'agree', 'rationale': 'Synthetic comparison rationale.'} for i, stage in enumerate(('A', 'B'))]
        value['tables']['coding_human'].append(assisted)
        result = self.analyze(value)
        self.assertEqual(result['summary']['eligible_baseline_n'], 1)
        self.assertEqual(result['summary']['strata_counts']['assisted_descriptive'], 1)
        self.assertEqual(len(result['comparisons']), 2)
        value['tables']['coding_tasks'][0]['revealed_at'] = None
        result = self.analyze(value)
        self.assertEqual(result['summary']['structural_holds_n'], 1)

    def test_stale_and_source_limited_phases_never_pool_descriptive_n(self):
        for stratum in ('stale_historical_descriptive', 'source_limited_descriptive'):
            with self.subTest(stratum=stratum):
                value = self.export()
                value['tables']['coding_tasks'][0]['revealed_at'] = '2026-11-15T10:30:00Z'
                if stratum == 'stale_historical_descriptive':
                    value['tables']['articles'][0]['version'] = 8
                else:
                    baseline = value['tables']['coding_human'][0]['assessment']
                    baseline.update(labels=[], disposition='insufficient_source', article_kind='undetermined')
                    baseline['empty_reasons']['processes'] = 'Source coverage was insufficient.'
                assisted = copy.deepcopy(value['tables']['coding_human'][0])
                assisted.update(id=ASSISTED, request_id=ASSISTED, phase='assisted', created_at='2026-11-15T11:00:00Z')
                assisted['assessment']['prior_exposure']['ai'] = True
                assisted['assessment']['ai_feedback'] = [{'pass': s, 'review_hash': value['tables']['coding_ai'][i]['review_hash'],
                                                         'outcome': 'insufficient', 'rationale': 'Synthetic post-reveal source limitation.'}
                                                        for i, s in enumerate(('A', 'B'))]
                value['tables']['coding_human'].append(assisted)
                result = self.analyze(value)
                self.assertEqual(result['summary']['structural_holds_n'], 0)
                self.assertEqual(result['summary']['eligible_baseline_n'], 0)
                self.assertEqual(len(result['comparisons']), 2)
                self.assertEqual({g['phase'] for g in result['comparisons']}, {'baseline', 'assisted'})
                for group in result['comparisons']:
                    self.assertEqual(group['stratum'], stratum)
                    key = 'baseline_vs_AI' if group['phase'] == 'baseline' else 'assisted_vs_AI_descriptive'
                    self.assertEqual(group[key]['A']['n'], 1)
                    self.assertEqual(group[key]['B']['n'], 1)

    def test_duplicate_phase_and_cross_export_records_cannot_inflate_n(self):
        value = self.export()
        copy_row = copy.deepcopy(value['tables']['coding_human'][0]); copy_row.update(id=ASSISTED, request_id=ASSISTED)
        value['tables']['coding_human'].append(copy_row)
        result = self.analyze(value)
        self.assertEqual(result['summary']['structural_holds_n'], 2)
        self.assertEqual(result['comparisons'], [])
        rows = analyze_owner_export(self.export(), 'one') + analyze_owner_export(self.export(), 'two')
        self.assertEqual(report(rows, [])['summary']['eligible_baseline_n'], 0)

    def test_distinct_actual_humans_never_pool_denominators(self):
        value = self.export()
        second_task = copy.deepcopy(value['tables']['coding_tasks'][0]); second_task.update(id=ASSISTED, user_id=ASSISTED)
        second_human = copy.deepcopy(value['tables']['coding_human'][0]); second_human.update(id=ASSISTED, task_id=ASSISTED, user_id=ASSISTED)
        value['tables']['coding_tasks'].append(second_task); value['tables']['coding_human'].append(second_human)
        result = self.analyze(value)
        self.assertEqual(result['summary']['distinct_eligible_human_identities_n'], 2)
        self.assertEqual(len(result['comparisons']), 2)
        self.assertTrue(all(g['baseline_vs_AI']['A']['n'] == 1 for g in result['comparisons']))

    def test_repeated_human_article_new_version_is_not_a_new_independent_unit(self):
        one = self.export(); two = self.export()
        tables = two['tables']; item = tables['coding_items'][0]; payload = item['payload']
        bindings = json.loads(payload['binding_bytes']); bindings['article_version'] = 8
        encoded = json.dumps(bindings, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
        key = digest(encoded.encode())
        item.update(binding_key=key, article_version=8)
        payload.update(binding_key=key, article_version=8, binding_bytes=encoded)
        for row in tables['coding_ai']: row['binding_key'] = key
        tables['coding_tasks'][0].update(id=ASSISTED, binding_key=key)
        tables['coding_human'][0].update(id=ASSISTED, request_id=ASSISTED, task_id=ASSISTED)
        tables['articles'][0]['version'] = 8
        rows = analyze_owner_export(one, 'old-snapshot') + analyze_owner_export(two, 'new-snapshot')
        result = report(rows, [])
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertEqual(result['summary']['structural_holds_n'], 2)
        self.assertTrue(all('duplicate_or_repeated_version_human_article_phase_across_inputs' in r['hold_reasons'] for r in result['records']))

    def test_owner_identity_not_inferred_or_invented(self):
        value = self.export(); del value['tables']['coding_human'][0]['user_id']
        result = self.analyze(value)
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertNotIn('human_identity', result['records'][0])
        value = self.export(); value['tables']['coding_human'][0]['user_id'] = ASSISTED
        self.assertIn('Human/task owner mismatch', self.analyze(value)['records'][0]['hold_reasons'])

    def test_source_and_method_hash_drift_never_silently_repaired(self):
        value = self.export(); value['tables']['coding_items'][0]['payload']['method_bytes']['protocol'] += ' '
        result = self.analyze(value)
        self.assertEqual(result['comparisons'], [])
        self.assertEqual(result['summary']['structural_holds_n'], 1)

    def test_source_limited_empty_human_record_is_not_tagged_or_primary(self):
        value = self.export()
        assessment = value['tables']['coding_human'][0]['assessment']
        assessment.update(labels=[], disposition='insufficient_source', article_kind='undetermined')
        assessment['empty_reasons']['processes'] = 'Source coverage insufficient for this human assessment.'
        result = self.analyze(value)
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertEqual(result['records'][0]['stratum'], 'source_limited_descriptive')
        self.assertIn('source_limited', result['records'][0]['exclusion_reasons'])

    def test_evidence_basis_cannot_claim_full_text_from_an_abstract_packet(self):
        value = self.export()
        value['tables']['coding_human'][0]['assessment']['evidence']['basis'] = 'abstract'
        result = self.analyze(value)
        self.assertEqual(result['summary']['structural_holds_n'], 1)
        self.assertTrue(any('basis conflicts' in reason for reason in result['records'][0]['hold_reasons']))

    def test_AI_feedback_hash_and_baseline_after_reveal_do_not_qualify(self):
        value = self.export()
        value['tables']['coding_tasks'][0]['revealed_at'] = '2026-11-15T09:30:00Z'
        result = self.analyze(value)
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertEqual(result['summary']['structural_holds_n'], 1)
        value = self.export()
        value['tables']['coding_human'][0]['assessment']['ai_feedback'] = [{'pass': 'A'}]
        self.assertEqual(self.analyze(value)['summary']['structural_holds_n'], 1)

    def test_local_baseline_is_descriptive_and_notes_are_not_invented_labels(self):
        body = self.fixture.body()
        saved = self.fixture.workspace.baseline(body)
        reveal_body = {k: body[k] for k in ('reviewer', 'uuid', 'bindings')} | {'baseline_id': saved['id']}
        exposed = self.fixture.workspace.reveal(reveal_body)
        self.fixture.workspace.note(reveal_body | {'reveal_id': exposed['reveal']['id'], 'request_id': BASE,
                                                 'notes': 'Synthetic post-reveal note, not a label assessment.'})
        before = {p: p.read_bytes() for p in self.fixture.workspace.directory.rglob('*.json')}
        rows, invalid = analyze_local(self.review, self.fixture.workspace.directory)
        result = report(rows, [], invalid)
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertEqual(result['records'][0]['stratum'], 'local_coverage_unconfirmed_descriptive')
        self.assertEqual(len(result['records'][0]['post_reveal_notes']), 1)
        self.assertEqual(result['records'][0]['human_identity']['basis'], 'self_identified_local_name_not_authenticated')
        self.assertEqual(before, {p: p.read_bytes() for p in before})

    def test_changed_local_source_excluded_original_preserved(self):
        self.fixture.workspace.baseline(self.fixture.body())
        self.fixture.source.write_text(self.fixture.source.read_text() + '\nChanged source.')
        rows, _ = analyze_local(Review(self.fixture.root), self.fixture.workspace.directory)
        self.assertEqual(rows[0]['stratum'], 'structural_hold_no_metrics')
        self.assertTrue(any('source/method changed' in x for x in rows[0]['hold_reasons']))

    def test_private_output_never_overwrites_or_enters_release(self):
        path = self.fixture.root / 'report.json'
        write_private(path, report([], []), self.fixture.root)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        with self.assertRaises(FileExistsError): write_private(path, {}, self.fixture.root)
        (self.fixture.root / 'dist').mkdir()
        with self.assertRaisesRegex(ValueError, 'outside dist'): write_private(self.fixture.root / 'dist/private.json', {}, self.fixture.root)

    def test_dangling_output_symlink_is_rejected_without_creating_target(self):
        target = self.fixture.root / 'must-not-exist.json'
        link = self.fixture.root / 'dangling.json'
        link.symlink_to(target)
        with self.assertRaisesRegex(ValueError, 'symlink'): write_private(link, {}, self.fixture.root)
        self.assertFalse(target.exists())
        self.assertTrue(link.is_symlink())

    def test_duplicate_json_keys_and_nonfinite_values_rejected(self):
        path = self.fixture.root / 'bad.json'
        for raw in ('{"id":1,"id":2}', '{"n":NaN}'):
            path.write_text(raw)
            with self.assertRaises(ValueError): read_json(path)


if __name__ == '__main__':
    unittest.main()
