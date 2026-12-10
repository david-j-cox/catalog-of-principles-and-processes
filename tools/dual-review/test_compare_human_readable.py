"""Fictional human/export fixtures only; no actual participant or hosted data."""
import collections
import copy
import datetime
import hashlib
import importlib.util
import inspect
import json
import os
import pathlib
import stat
import unittest
import uuid

import test_compare_human as fixtures
from review import digest

TARGET = pathlib.Path(os.environ.get('COMPARE_HUMAN_CANDIDATE_PATH', pathlib.Path(__file__).with_name('compare_human.py')))
spec = importlib.util.spec_from_file_location('readable_candidate', TARGET)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

# Trusted frozen test oracle from da99d1cd, NOT an authority for source/labels.
# It preserves historical report behavior without depending on private artifacts
# in a clean checkout. Analysis/metric bodies are separately pinned byte-exact.
LEGACY_REPORT_SOURCE = "def report(records, inputs, invalid_local=None):\n    # Never allow duplicated export files/phase records to manufacture observations.\n    keys, ids = collections.defaultdict(list), collections.defaultdict(list)\n    for record in records:\n        rid = record.get('record_id') if record['origin'] == 'local_bridge' else record['reference'].get('human_record_id')\n        if rid:\n            ids[(record['origin'], rid)].append(record)\n        if 'human_identity' in record:\n            key = (digest(record['human_identity']), record['article_id'], record['phase'])\n            keys[key].append(record)\n    for duplicates in keys.values():\n        if len(duplicates) > 1:\n            for record in duplicates:\n                record['hold_reasons'].append('duplicate_or_repeated_version_human_article_phase_across_inputs')\n                record['stratum'], record['comparison_eligible'] = 'structural_hold_no_metrics', False\n    for duplicates in ids.values():\n        if len(duplicates) > 1:\n            for record in duplicates:\n                record['hold_reasons'].append('repeated_original_human_record_id')\n                record['stratum'], record['comparison_eligible'] = 'structural_hold_no_metrics', False\n    groups = collections.defaultdict(list)\n    for record in records:\n        if record['hold_reasons'] or 'AI' not in record:\n            continue\n        method = {k: record['bindings'][k] for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')}\n        key = (digest(record['human_identity']), record['phase'], record['stratum'], record['source_tier'], digest(method))\n        groups[key].append(record)\n    comparisons = []\n    for group in groups.values():\n        first = group[0]\n        comparisons.append({'human_identity': first['human_identity'], 'phase': first['phase'], 'stratum': first['stratum'],\n                            'source_tier': first['source_tier'],\n                            'method_hashes': {k: first['bindings'][k] for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')},\n                            'interpretation': 'reproducibility, not accuracy or gold standard; declaration does not prove participant-wide independence',\n                            'item_bindings': [{'article_id': r['article_id'], 'bindings': r['bindings'], 'reference': r['reference']} for r in group],\n                            'baseline_vs_AI' if first['phase'] == 'baseline' else 'assisted_vs_AI_descriptive': {\n                                stage: metrics([(set(r['human_labels']), set(r['AI'][stage]['labels'])) for r in group], first['_vocabulary'])\n                                for stage in ('A', 'B')}})\n    for record in records:\n        record.pop('_vocabulary', None)\n    eligible = [r for r in records if r['comparison_eligible'] and not r['hold_reasons']]\n    return {'schema_version': 1, 'artifact_type': 'private_offline_human_AI_comparison',\n            'created_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),\n            'inputs': inputs, 'read_only_originals_preserved': True, 'hosted_actions_performed': False,\n            'interpretation': ['No human or AI rating is treated as ground truth or an accuracy estimate.',\n                               'Eligible baseline means source-aligned, current-as-snapshot, no declared prior canonical/AI exposure; not proof of participant-wide blinding.',\n                               'Source alignment and inspected coverage are participant declarations, not independent proof of reading or extraction completeness.',\n                               'Each actual human identity is separate. Local names are self-identified, never Auth IDs.',\n                               'Full vocabulary binary kappa includes negatives, with explicit denominators; undefined kappa is null.',\n                               'Exact sets use affirmative canonical terms only; support quality, candidates, role/finding and omissions require adjudication.',\n                               'Assisted/exposed/external/stale/local-unconfirmed comparisons are descriptive, never independent IRR.',\n                               'No pooling of source tiers or method versions. Repeated versions/phases are not independent observations.',\n                               'An empty assessment is not substantive tagging. Source-limited strata are excluded from primary comparisons.'],\n            'summary': {'human_records_n': len(records), 'eligible_baseline_n': len(eligible),\n                        'distinct_eligible_human_identities_n': len({digest(r['human_identity']) for r in eligible}),\n                        'structural_holds_n': sum(bool(r['hold_reasons']) for r in records),\n                        'strata_counts': dict(collections.Counter(r['stratum'] for r in records)),\n                        'no_human_data': not records},\n            'local_invalid_or_stale_AI_artifacts': invalid_local or [], 'comparisons': comparisons, 'records': records}\n"
UNCHANGED_FUNCTION_HASHES = {'new_record': '0d8f0642a3fce5f059e0101f0b2d242cbbdd908660f5950420ac9c86576e2b83', 'finish_record': '7932dc7fac82b931283ef71132485f3465dbafb8d4493812039914dfb0a3777c', 'analyze_owner_export': 'cbb1fe612fd1f120a659e50c7630220b82f341976789a77b1388d2dee4086d27', 'analyze_local': '5f992e3e674762c21a403ac13c58d91887415cede453283b6947fa5397d405b4', 'metrics': 'b0bf6edc84826b85c91f99d1dd69c0cceafe49b401800975f6dcf6bce5eb6966'}


def legacy_report(records):
    scope = {'collections': collections, 'datetime': datetime, 'digest': digest, 'metrics': module.metrics}
    exec(LEGACY_REPORT_SOURCE, scope)
    return scope['report'](copy.deepcopy(records), [])


def historical_projection(result):
    result = copy.deepcopy(result)
    result.pop('created_at')
    result.pop('comparison_scope', None)
    result.pop('readable_source_baseline_comparisons', None)
    for key in ['readable_source_baseline_n', 'distinct_readable_source_baseline_human_identities_n']:
        result['summary'].pop(key, None)
    for record in result['records']:
        record.pop('readable_source_baseline_eligible', None)
        record.pop('source_sufficiency', None)
    return result


class ReadableComparisonTests(unittest.TestCase):
    def setUp(self):
        self.case = fixtures.ComparisonTests(methodName='runTest')
        self.case.setUp()
        self.addCleanup(self.case.tearDown)

    def analyze(self, value):
        records = module.analyze_owner_export(value, 'FICTIONAL-owner-export-not-human-evidence.json')
        expected = legacy_report(records)
        observed = module.report(copy.deepcopy(records), [])
        self.assertEqual(historical_projection(observed), historical_projection(expected))
        return observed

    def replace_AI(self, value, stage, insufficient=True):
        tables = value['tables']
        entry = next(x for x in tables['coding_ai'] if x['pass'] == stage)
        row = json.loads(entry['review_bytes'])
        if insufficient:
            row.update(labels=[], candidates=[], article_kind='undetermined', disposition='insufficient_source',
                       gaps=['Fictional coder found readable content scientifically insufficient.'],
                       empty_reasons={k: 'Fictional abstention, not physical text absence.' for k in ['processes', 'principles', 'other_tags']})
        entry['review_bytes'] = json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
        entry['review_hash'] = digest(row)
        tables['coding_items'][0]['payload']['assessments'] = [{k: v for k, v in r.items() if k not in ('binding_key', 'pass')} for r in tables['coding_ai']]

    def human_abstain(self, value):
        human = value['tables']['coding_human'][0]['assessment']
        human.update(labels=[], candidates=[], article_kind='undetermined', disposition='insufficient_source',
                     gaps=['Fictional insufficiency judgment despite permitted exact packet text.'],
                     empty_reasons={k: 'Fictional abstention.' for k in ['processes', 'principles', 'other_tags']})

    def eligible(self, result, n):
        self.assertEqual(result['summary']['readable_source_baseline_n'], n)
        self.assertEqual(sum(g['abstention_breakdown']['n'] for g in result['readable_source_baseline_comparisons']), n)
        for group in result['readable_source_baseline_comparisons']:
            self.assertEqual(group['baseline_vs_AI']['A']['n'], group['baseline_vs_AI']['B']['n'])

    def test_unchanged_authority_functions_and_metrics(self):
        for name, expected in UNCHANGED_FUNCTION_HASHES.items():
            body = inspect.getsource(getattr(module, name)).rstrip() + '\n'
            self.assertEqual(hashlib.sha256(body.encode()).hexdigest(), expected, name)

    def test_sufficient_baseline_has_equal_old_and_new_metrics(self):
        result = self.analyze(self.case.export())
        self.eligible(result, 1)
        self.assertEqual(result['summary']['eligible_baseline_n'], 1)
        self.assertEqual(result['comparisons'][0]['baseline_vs_AI'], result['readable_source_baseline_comparisons'][0]['baseline_vs_AI'])

    def test_human_abstention_on_authorized_readable_source_remains_in_new_metrics(self):
        value = self.case.export(); self.human_abstain(value)
        result = self.analyze(value); self.eligible(result, 1)
        self.assertEqual(result['summary']['eligible_baseline_n'], 0)
        self.assertEqual(result['records'][0]['stratum'], 'source_limited_descriptive')
        group = result['readable_source_baseline_comparisons'][0]
        self.assertEqual(group['baseline_vs_AI']['A']['exact_set_agreement_n'], 0)
        self.assertEqual(group['abstention_breakdown']['human_insufficient_source_n'], 1)

    def test_one_AI_abstention_never_drops_other_pass_or_changes_historical_fields(self):
        for stage in ['A', 'B']:
            value = self.case.export(); self.replace_AI(value, stage)
            result = self.analyze(value); self.eligible(result, 1)
            self.assertEqual(result['summary']['eligible_baseline_n'], 0)
            group = result['readable_source_baseline_comparisons'][0]
            self.assertEqual(group['baseline_vs_AI'][stage]['exact_set_agreement_n'], 0)
            other = 'B' if stage == 'A' else 'A'
            self.assertEqual(group['baseline_vs_AI'][other]['exact_set_agreement_n'], 1)
            self.assertEqual(group['abstention_breakdown']['AI_insufficient_source_n'][stage], 1)

    def test_all_three_empty_abstentions_have_explicit_null_and_empty_denominators(self):
        value = self.case.export(); self.human_abstain(value)
        for stage in ['A', 'B']: self.replace_AI(value, stage)
        result = self.analyze(value); self.eligible(result, 1)
        group = result['readable_source_baseline_comparisons'][0]
        for metrics in group['baseline_vs_AI'].values():
            self.assertEqual(metrics['exact_set_agreement_n'], 1)
            self.assertEqual(metrics['both_empty_n'], 1)
            self.assertEqual(metrics['nonempty_union_n'], 0)
            self.assertIsNone(metrics['mean_jaccard_nonempty_union'])
            self.assertTrue(all(x['kappa'] is None and x['n'] == 1 for x in metrics['per_label'].values()))
        self.assertEqual(group['abstention_breakdown']['all_three_insufficient_source_n'], 1)

    def change_article_identity(self, value, number):
        tables = value['tables']; payload = tables['coding_items'][0]['payload']
        aid = str(uuid.uuid5(uuid.NAMESPACE_URL, f'fictional-readable-human-article-{number}'))
        payload['citation'] = copy.deepcopy(payload['citation']); payload['citation'].update(id=aid, title=f'Fictional readable article {number}')
        payload['article_id'] = tables['coding_items'][0]['article_id'] = tables['articles'][0]['id'] = aid
        bound = json.loads(payload['binding_bytes']); bound.update(uuid=aid, title=payload['citation']['title'])
        task_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f'fictional-readable-task-{number}'))
        human_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f'fictional-readable-baseline-{number}'))
        tables['coding_tasks'][0]['id'] = tables['coding_human'][0]['task_id'] = task_id
        tables['coding_human'][0].update(id=human_id, request_id=human_id)
        for entry in tables['coding_ai']: entry['assignment'] = {**entry['assignment'], 'uuids': [aid]}
        self.case.rebind_export(value, bound)

    def test_four_unique_articles_known_kappa_jaccard_and_abstention_denominators(self):
        exports = []
        for i in range(4):
            value = self.case.export(); self.change_article_identity(value, i)
            if i in [1, 3]: self.replace_AI(value, 'A')
            if i in [2, 3]: self.human_abstain(value); self.replace_AI(value, 'B')
            exports.append(value)
        value = copy.deepcopy(exports[0])
        value['tables'] = {k: [r for e in exports for r in e['tables'][k]] for k in value['tables']}
        result = self.analyze(value); self.eligible(result, 4)
        self.assertEqual(result['summary']['eligible_baseline_n'], 1)
        self.assertEqual(len(result['readable_source_baseline_comparisons']), 1)
        group = result['readable_source_baseline_comparisons'][0]; a = group['baseline_vs_AI']['A']; b = group['baseline_vs_AI']['B']
        self.assertEqual((a['n'], a['exact_set_agreement_n'], a['both_empty_n'], a['nonempty_union_n']), (4, 2, 1, 3))
        self.assertAlmostEqual(a['mean_jaccard_nonempty_union'], 1/3)
        self.assertEqual(a['per_label']['Shaping']['kappa'], 0)
        self.assertIsNone(a['per_label']['Reinforcement']['kappa'])
        self.assertEqual((b['exact_set_agreement_n'], b['both_empty_n'], b['nonempty_union_n']), (4, 2, 2))
        self.assertEqual(b['per_label']['Shaping']['kappa'], 1)
        self.assertEqual(group['abstention_breakdown'], {'n': 4, 'human_insufficient_source_n': 2,
                         'AI_insufficient_source_n': {'A': 2, 'B': 2}, 'any_insufficient_source_n': 3, 'all_three_insufficient_source_n': 1})

    def test_actual_limited_tiers_never_enter_readable_supplement(self):
        for tier in ['stored_abstract', 'title_only', 'unavailable']:
            value = self.case.export(); payload = value['tables']['coding_items'][0]['payload']
            bound = json.loads(payload['binding_bytes']); source = {'text': 'Fictional unverified metadata', 'tier': tier, 'source': 'fixture'}
            bound.update(evidence_tier=tier, evidence_hash=digest(source))
            payload['source'].update(tier=tier, text=source['text']); payload['source']['redistribution']['evidence_hash'] = bound['evidence_hash']
            payload['source_evidence_bytes'] = json.dumps(source, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
            for stage in ['A', 'B']: self.replace_AI(value, stage)
            self.human_abstain(value); value['tables']['coding_human'][0]['assessment']['evidence']['basis'] = 'metadata'
            self.case.rebind_export(value, bound)
            result = self.analyze(value); self.eligible(result, 0)
            self.assertEqual(result['summary']['structural_holds_n'], 0)
            self.assertEqual(result['records'][0]['source_sufficiency']['source_tier_class'], 'limited')

    def test_authorized_packet_rights_bytes_license_and_basis_guards_unchanged(self):
        for mutate in [lambda p: p['source']['redistribution'].update(allowed=False),
                       lambda p: p['source']['redistribution'].update(license=''),
                       lambda p: p['source']['redistribution'].update(evidence_hash='0'*64),
                       lambda p: p['source'].pop('text'), lambda p: p['source'].update(text='Different source'),
                       lambda p: p.update(source_evidence_bytes='{}')]:
            value = self.case.export(); mutate(value['tables']['coding_items'][0]['payload'])
            result = self.analyze(value); self.eligible(result, 0); self.assertEqual(result['summary']['structural_holds_n'], 1)
            self.assertEqual(result['records'][0]['source_sufficiency']['source_tier_class'], 'unknown')
        value = self.case.export(); value['tables']['coding_human'][0]['assessment']['evidence']['basis'] = 'abstract'
        result = self.analyze(value); self.eligible(result, 0); self.assertEqual(result['summary']['structural_holds_n'], 1)

    def test_exposure_and_external_alignment_still_exclude_even_when_old_stratum_masks_them(self):
        for field in ['canonical', 'ai']:
            value = self.case.export(); self.replace_AI(value, 'A')
            value['tables']['coding_human'][0]['assessment']['prior_exposure'][field] = True
            result = self.analyze(value); self.eligible(result, 0)
            self.assertEqual(result['records'][0]['stratum'], 'source_limited_descriptive')
        for alignment in ['external_source', 'not_accessed']:
            value = self.case.export(); self.human_abstain(value)
            value['tables']['coding_human'][0]['assessment']['source_alignment'] = alignment
            result = self.analyze(value); self.eligible(result, 0)

    def test_stale_current_excluded_version_and_method_guards_remain(self):
        for mutate in [lambda t: t['articles'][0].update(version=8), lambda t: t['articles'][0].update(excluded=True),
                       lambda t: t['coding_items'][0].update(current=False)]:
            value = self.case.export(); self.replace_AI(value, 'A'); mutate(value['tables'])
            self.eligible(self.analyze(value), 0)
        value = self.case.export(); value['tables']['coding_items'][0]['payload']['method_bytes']['protocol'] += ' '
        self.eligible(self.analyze(value), 0)

    def test_assisted_and_bad_reveal_feedback_never_enter_baseline_supplement(self):
        value = self.case.export(); value['tables']['coding_tasks'][0]['revealed_at'] = '2026-11-15T10:30:00Z'
        assisted = copy.deepcopy(value['tables']['coding_human'][0]); assisted.update(id=fixtures.ASSISTED, request_id=fixtures.ASSISTED, phase='assisted', created_at='2026-11-15T11:00:00Z')
        assisted['assessment']['prior_exposure']['ai'] = True
        assisted['assessment']['ai_feedback'] = [{'pass': s, 'review_hash': value['tables']['coding_ai'][i]['review_hash'], 'outcome': 'agree', 'rationale': 'Fictional feedback only'} for i, s in enumerate(['A', 'B'])]
        value['tables']['coding_human'].append(assisted); self.replace_AI(value, 'A')
        assisted['assessment']['ai_feedback'][0]['review_hash'] = value['tables']['coding_ai'][0]['review_hash']
        result = self.analyze(value); self.eligible(result, 1)
        self.assertFalse(next(r for r in result['records'] if r['phase'] == 'assisted')['readable_source_baseline_eligible'])
        value['tables']['coding_tasks'][0]['revealed_at'] = None
        self.assertEqual(self.analyze(value)['summary']['structural_holds_n'], 1)

    def test_duplicate_guards_run_before_new_eligibility(self):
        value = self.case.export(); self.replace_AI(value, 'A')
        other = copy.deepcopy(value['tables']['coding_human'][0]); other.update(id=fixtures.ASSISTED, request_id=fixtures.ASSISTED)
        value['tables']['coding_human'].append(other)
        result = self.analyze(value); self.eligible(result, 0)
        self.assertTrue(all(not r['readable_source_baseline_eligible'] for r in result['records']))
        value = self.case.export()
        rows = module.analyze_owner_export(value, 'fictional-one') + module.analyze_owner_export(value, 'fictional-two')
        self.eligible(module.report(rows, []), 0)
        value = self.case.export(); value['tables']['coding_human'][0]['user_id'] = fixtures.ASSISTED
        self.eligible(self.analyze(value), 0)

    def test_multiple_humans_never_pool(self):
        value = self.case.export(); self.replace_AI(value, 'A')
        task = copy.deepcopy(value['tables']['coding_tasks'][0]); task.update(id=fixtures.ASSISTED, user_id=fixtures.ASSISTED)
        human = copy.deepcopy(value['tables']['coding_human'][0]); human.update(id=fixtures.ASSISTED, request_id=fixtures.ASSISTED, task_id=fixtures.ASSISTED, user_id=fixtures.ASSISTED)
        value['tables']['coding_tasks'].append(task); value['tables']['coding_human'].append(human)
        result = self.analyze(value); self.eligible(result, 2)
        self.assertEqual(len(result['readable_source_baseline_comparisons']), 2)
        self.assertEqual(result['summary']['distinct_readable_source_baseline_human_identities_n'], 2)

    def test_source_tiers_and_method_versions_never_pool(self):
        one = self.case.export(); self.change_article_identity(one, 11)
        two = self.case.export(); self.change_article_identity(two, 12)
        bound = json.loads(two['tables']['coding_items'][0]['payload']['binding_bytes'])
        method = json.loads(two['tables']['coding_items'][0]['payload']['method_bytes']['protocol']) + '\nFictional method version boundary.'
        raw = json.dumps(method, sort_keys=True, ensure_ascii=False, separators=(',', ':'))
        two['tables']['coding_items'][0]['payload']['method_bytes']['protocol'] = raw
        bound['protocol_hash'] = digest(raw.encode())
        for entry in two['tables']['coding_ai']: entry['assignment']['protocol_hash'] = bound['protocol_hash']
        self.case.rebind_export(two, bound)
        records = module.analyze_owner_export(one, 'fictional-one') + module.analyze_owner_export(two, 'fictional-two')
        result = module.report(records, []); self.eligible(result, 2)
        self.assertEqual(len(result['readable_source_baseline_comparisons']), 2)

    def test_all_three_readable_tiers_are_kept_separate(self):
        exports=[]
        for i,tier in enumerate(['full_text','ocr_text','verified_abstract']):
            value=self.case.export();self.change_article_identity(value,30+i)
            payload=value['tables']['coding_items'][0]['payload'];bound=json.loads(payload['binding_bytes'])
            source={'text':payload['source']['text'],'tier':tier,'source':'fixture'}
            bound.update(evidence_tier=tier,evidence_hash=digest(source))
            payload['source'].update(tier=tier);payload['source']['redistribution']['evidence_hash']=bound['evidence_hash']
            payload['source_evidence_bytes']=json.dumps(source,sort_keys=True,ensure_ascii=False,separators=(',',':'))
            human=value['tables']['coding_human'][0]['assessment'];human['evidence']['basis']='abstract' if tier=='verified_abstract' else 'full_text'
            if tier=='verified_abstract':
                human['disposition']='provisional'
                for entry in value['tables']['coding_ai']:
                    row=json.loads(entry['review_bytes']);row['disposition']='provisional'
                    entry.update(review_bytes=json.dumps(row,sort_keys=True,ensure_ascii=False,separators=(',',':')),review_hash=digest(row))
            self.case.rebind_export(value,bound);exports.append(value)
        records=[record for i,value in enumerate(exports) for record in module.analyze_owner_export(value,f'fictional-grade-{i}')]
        result=module.report(records,[]);self.eligible(result,3)
        self.assertEqual({g['source_tier'] for g in result['readable_source_baseline_comparisons']},{'full_text','ocr_text','verified_abstract'})
        self.assertTrue(all(g['baseline_vs_AI']['A']['n']==1 for g in result['readable_source_baseline_comparisons']))

    def test_repeated_source_versions_are_not_new_baseline_observations(self):
        one=self.case.export();two=self.case.export();tables=two['tables'];payload=tables['coding_items'][0]['payload']
        bound=json.loads(payload['binding_bytes']);bound['article_version']=8
        payload['article_version']=tables['coding_items'][0]['article_version']=tables['articles'][0]['version']=8
        tables['coding_tasks'][0]['id']=tables['coding_human'][0]['task_id']=fixtures.ASSISTED
        tables['coding_human'][0].update(id=fixtures.ASSISTED,request_id=fixtures.ASSISTED)
        self.case.rebind_export(two,bound)
        records=module.analyze_owner_export(one,'fictional-old-version')+module.analyze_owner_export(two,'fictional-new-version')
        result=module.report(records,[]);self.eligible(result,0)
        self.assertEqual(result['summary']['structural_holds_n'],2)

    def test_structural_duplicate_hold_retains_validated_tier_diagnostic_only(self):
        value=self.case.export();records=module.analyze_owner_export(value,'fictional-first')+module.analyze_owner_export(value,'fictional-repeat')
        result=module.report(records,[]);self.eligible(result,0)
        self.assertTrue(all(r['source_sufficiency']['source_tier_class']=='readable' for r in result['records']))
        self.assertTrue(all(r['source_sufficiency']['physical_limited_tier'] is False for r in result['records']))
        self.assertTrue(all(not r['readable_source_baseline_eligible'] for r in result['records']))

    def test_full_pinned225_vocabulary_includes_unobserved_negatives(self):
        value = self.case.export(); payload = value['tables']['coding_items'][0]['payload']
        vocab = {'Shaping': 'process', 'Reinforcement': 'principle'} | {f'Fictional-unused-{i}': 'measure' for i in range(223)}
        raw = json.dumps(vocab, sort_keys=True, ensure_ascii=False, separators=(',', ':')); payload['method_bytes']['vocabulary'] = raw
        bound = json.loads(payload['binding_bytes']); bound['vocabulary_hash'] = digest(raw.encode())
        for entry in value['tables']['coding_ai']: entry['assignment']['vocabulary_hash'] = bound['vocabulary_hash']
        self.case.rebind_export(value, bound)
        result = self.analyze(value); self.eligible(result, 1)
        per_label = result['readable_source_baseline_comparisons'][0]['baseline_vs_AI']['A']['per_label']
        self.assertEqual(len(per_label), 225); self.assertTrue(all(r['n'] == 1 for r in per_label.values()))
        self.assertIsNone(per_label['Fictional-unused-0']['kappa'])

    def test_local_v1_alignment_stays_unconfirmed_no_auth_crosswalk(self):
        body = self.case.fixture.body(); self.case.fixture.workspace.baseline(body)
        records, invalid = module.analyze_local(self.case.review, self.case.fixture.workspace.directory)
        result = module.report(records, [], invalid); self.eligible(result, 0)
        self.assertEqual(result['records'][0]['stratum'], 'local_coverage_unconfirmed_descriptive')
        self.assertIn('self_identified', result['records'][0]['human_identity']['basis'])

    def test_empty_report_and_partially_validated_hold_are_unknown_not_missing_text(self):
        result = module.report([], []); self.eligible(result, 0); self.assertTrue(result['summary']['no_human_data'])
        record = module.new_record('private_owner_export', {'input': 'Fictional incomplete input'})
        record.update(source_tier='title_only', human_disposition='insufficient_source', stratum='structural_hold_no_metrics')
        record['hold_reasons'].append('Fictional failure before full validation')
        result = module.report([record], []); self.eligible(result, 0)
        flags = result['records'][0]['source_sufficiency']; self.assertEqual(flags['source_tier_class'], 'unknown')
        self.assertIsNone(flags['physical_limited_tier']); self.assertIsNone(flags['human_insufficient_source'])
        self.assertTrue(all(x is None for x in flags['AI_insufficient_source'].values()))

    def test_original_fixture_rows_and_private_output_guards_unchanged(self):
        value = self.case.export(); original = copy.deepcopy(value); result = self.analyze(value); self.assertEqual(value, original)
        path = self.case.fixture.root / 'fictional-report.json'; module.write_private(path, result, self.case.fixture.root)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        with self.assertRaises(FileExistsError): module.write_private(path, result, self.case.fixture.root)
        (self.case.fixture.root / 'dist').mkdir()
        with self.assertRaises(ValueError): module.write_private(self.case.fixture.root / 'dist/report.json', result, self.case.fixture.root)

    def test_missing_url_not_accessed_exception_remains_descriptive(self):
        value = self.case.no_url_export(); result = self.analyze(value); self.eligible(result, 0)
        self.assertIsNone(result['records'][0]['human_evidence_source_url'])


if __name__ == '__main__':
    unittest.main()
