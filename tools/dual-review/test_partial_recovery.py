import copy
import importlib.util
import itertools
import json
import os
import pathlib
import tempfile
import unittest
import uuid
from unittest.mock import patch

import partial_recovery
import review as live_module
from source_integrity import prepare_legacy_baseline

TARGET = pathlib.Path(os.environ.get('PARTIAL_RECOVERY_REVIEW_PATH', pathlib.Path(__file__).with_name('review.py')))
spec = importlib.util.spec_from_file_location('partial_candidate_review', TARGET)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PartialRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.ids = [str(uuid.uuid5(uuid.NAMESPACE_URL, f'offline-partial-fixture-{i}')) for i in range(20)]
        self.records = [{'id': uid, 'title': f'Offline synthetic article {i}'} for i, uid in enumerate(self.ids)]
        self.write('data.json', self.records)
        self.write('.validation/label_kinds.json', {'kinds': {'Shaping': 'process', 'Reinforcement': 'principle'}})
        self.write('docs/corpus-review/codebook.json', {'labels': {'Shaping': {'unresolved_boundary': False}, 'Reinforcement': {'unresolved_boundary': True}}})
        index = {}
        for uid in self.ids:
            text = f'Synthetic Methods for {uid}: successive approximations. Results.'
            path = self.root / 'evidence/text' / (uid + '.txt')
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            index[uid] = {'tier': 'full_text', 'source': 'fixture', 'text': str(path.relative_to(self.root)), 'sha256': module.digest(text.encode())}
        self.write('evidence/index.json', index)
        baseline = prepare_legacy_baseline(self.root, {r['id']: r for r in self.records}, index, {})
        self.review = module.Review(self.root, integrity=True, legacy_baseline=baseline)
        self.info = self.review.packet('A', size=20)
        self.packet = self.read(self.info['packet'])
        self.assignment = self.packet['assignment']
        self.uid = self.ids[3]
        self.reviewer = 'codex-' + str(uuid.uuid4())
        self.rows = [self.row(source) for source in self.packet['records']]
        self.rows[3]['labels'].append(copy.deepcopy(self.rows[3]['labels'][0]))
        self.execution = self.review.runtime / 'executions' / self.assignment['assignment_id']
        self.execution.mkdir(parents=True)
        self.update_originals(stage=True)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, relative, value):
        path = pathlib.Path(relative)
        if not path.is_absolute():
            path = self.root / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value))

    def read(self, path):
        return json.loads(pathlib.Path(path).read_bytes())

    def row(self, source):
        return {**{k: source[k] for k in module.BINDINGS}, 'pass': 'A', 'assignment_id': self.assignment['assignment_id'], 'reviewer_id': self.reviewer,
                'article_kind': 'empirical', 'disposition': 'supported', 'inspected_coverage': 'Synthetic Methods and Results, no real human study.',
                'labels': [{'term': 'Shaping', 'kind': 'process', 'role': 'focal', 'finding': 'implemented', 'locator': 'Synthetic Methods', 'support': 'Synthetic successive approximation criteria.'}],
                'candidates': [], 'gaps': [], 'empty_reasons': {'processes': '', 'principles': 'No relation', 'other_tags': 'No measure'}}

    def update_originals(self, stage=False):
        self.write(self.execution / 'answer.json', {'reviews': self.rows})
        pathlib.Path(self.info['output']).write_text(''.join(json.dumps(r) + '\n' for r in self.rows))
        validation = self.review.validate_output(self.info['packet'], self.info['output'])
        self.write(self.execution / 'validation.json', validation)
        valid = [r for r in self.rows if r['uuid'] in validation['valid_uuids']]
        (self.execution / 'valid-only.jsonl').write_text(''.join(json.dumps(r) + '\n' for r in valid))
        if stage:
            self.review.ingest(self.info['packet'], self.execution / 'valid-only.jsonl')
        fields = {k: {} for k in module.FIELDS}
        fields.update({'labels': {'type': 'array'}, 'candidates': {'type': 'array'}, 'gaps': {'type': 'array'}})
        self.write(self.execution / 'schema.json', {'type': 'object', 'required': ['reviews'], 'additionalProperties': False, 'properties': {
            'reviews': {'type': 'array', 'minItems': 20, 'maxItems': 20, 'items': {'type': 'object', 'required': sorted(module.FIELDS), 'additionalProperties': False, 'properties': fields}}}})
        self.write(self.execution / 'receipt.json', {'assignment_id': self.assignment['assignment_id'], 'status': 'partial_rejected', 'ingested': 19,
            'reviewer_id': self.reviewer, 'thread_ids': ['offline-thread'], 'finished_at': '2026-11-15T00:00:01Z', 'missing_uuids': [], 'rejected': validation['rejected'],
            'process_group_pid': 12345,
            'error': 'Reviewer has 1 rejected and 0 missing rows; 19 valid originals preserved',
            'supervisor': {'reason': 'complete', 'child_closed': True, 'process_group_exited': True, 'process_group_pid': 12345, 'exit_code': 0, 'exit_signal': None, 'timeout_kind': None, 'signal_errors': []}})
        (self.execution / 'stderr.log').write_text('Reading additional input from stdin...\n')
        self.events = [{'type': 'thread.started', 'thread_id': 'offline-thread'}, {'type': 'turn.started'},
                       {'type': 'item.completed', 'item': {'id': 'final', 'type': 'agent_message', 'text': json.dumps({'reviews': self.rows})}},
                       {'type': 'turn.completed', 'usage': {'input_tokens': 1, 'cached_input_tokens': 0, 'output_tokens': 1}}]
        self.save_events()

    def save_events(self):
        (self.execution / 'events.jsonl').write_text(''.join(json.dumps(e)+'\n' for e in self.events))

    def inspect(self):
        return partial_recovery.inspect_partial(self.review, self.execution)

    def denied(self):
        with self.assertRaises((ValueError, OSError, KeyError, TypeError)):
            self.inspect()

    def test_positive_preserves19_and_invalid_original_blind_subset(self):
        before = {p: p.read_bytes() for p in self.review.runtime.rglob('*') if p.is_file()}
        proof = self.inspect()
        self.assertEqual(proof['uuids'], [self.uid])
        self.assertEqual(proof['staged_originals'], 19)
        self.assertEqual(len(proof['selected_bindings']), 1)
        info = partial_recovery.retry_partial(self.review, self.execution, proof['proof_sha256'])
        retry = self.read(info['packet'])
        self.assertNotEqual(info['assignment_id'], self.assignment['assignment_id'])
        self.assertEqual(info['retry_of'], self.assignment['assignment_id'])
        self.assertEqual(retry['records'], [self.packet['records'][3]])
        for payload in ['protocol', 'vocabulary', 'codebook']:
            self.assertEqual(retry[payload], self.packet[payload])
        self.assertEqual(info['evidence_chars'], len(retry['records'][0]['evidence']))
        self.assertEqual(retry['assignment']['uuids'], [self.uid])
        self.assertEqual(self.read(pathlib.Path(info['packet']).with_name('packet-seal.json')), {'sha256': module.digest(retry)})
        serialized = json.dumps(retry)
        for forbidden in ['Duplicate affirmative', self.reviewer, 'offline-thread', 'rejected', 'review_hash', 'original_proof', 'only_duplicate_eligible']:
            self.assertNotIn(forbidden, serialized)
        for path, raw in before.items():
            self.assertEqual(path.read_bytes(), raw)
        self.assertEqual(self.read(self.execution / 'receipt.json')['status'], 'partial_rejected')
        self.assertFalse(pathlib.Path(info['output']).exists())
        self.assertTrue(partial_recovery.check_partial(self.review, self.execution, proof['proof_sha256'], info['packet'])['eligible'])
        self.assertEqual(len(list((self.review.runtime / 'reviews/A').glob('*.json'))), 19)

    def test_public_validator_always_rejects_and_diagnostic_never_returns_row(self):
        row = copy.deepcopy(self.rows[3]); before = copy.deepcopy(row)
        with self.assertRaisesRegex(ValueError, 'Duplicate affirmative'):
            self.review.validate(row, self.assignment)
        diagnostic = self.review.diagnose_duplicate_affirmatives(row, self.assignment)
        self.assertTrue(diagnostic['invalid']); self.assertTrue(diagnostic['only_duplicate_eligible'])
        self.assertNotIn('row', diagnostic); self.assertEqual(row, before)
        with self.assertRaises(TypeError):
            self.review.validate(row, self.assignment, allow_duplicate=True)

    def test_every_later_check_still_denies_hidden_failure(self):
        changes = [
            lambda r: r['labels'].append({'term':'Reinforcement','kind':'principle','role':'focal','finding':'observed','locator':'Fixture','support':'Fixture'}),
            lambda r: r['labels'][1].update(term='Reinforcement', kind='principle', finding='observed'),
            lambda r: r['labels'][1].update(role='background'),
            lambda r: r['labels'][1].update(finding='invented'),
            lambda r: r['labels'][1].update(support=''),
            lambda r: r['labels'][1].update(locator=''),
            lambda r: r['empty_reasons'].update(principles=''),
            lambda r: r.update(article_kind='review'),
            lambda r: r.update(candidates=['Shaping'], disposition='needs_human'),
            lambda r: r.update(evidence_tier='verified_abstract'),
        ]
        for change in changes:
            row = copy.deepcopy(self.rows[3]); change(row)
            self.assertFalse(self.review.diagnose_duplicate_affirmatives(row, self.assignment)['only_duplicate_eligible'])

    def test_hidden_late_failure_denies_whole_recovery(self):
        self.rows[3]['empty_reasons']['principles'] = ''
        self.update_originals()
        self.denied()

    def test_two_duplicate_occurrences_not_initial_family(self):
        self.rows[3]['labels'].append(copy.deepcopy(self.rows[3]['labels'][0])); self.update_originals(); self.denied()

    def test_no_source_integrity_no_recovery(self):
        self.review.integrity = False; self.denied()

    def test_changed_source_or_source_symlink_denied(self):
        path = self.root / self.review.index[self.uid]['text']
        raw = path.read_bytes(); path.write_text('changed'); self.denied(); path.write_bytes(raw)
        original = path.with_suffix('.saved'); path.rename(original); path.symlink_to(original); self.denied()

    def test_weekly_unrelated_growth_allowed(self):
        self.write('data.json', self.records + [{'id': str(uuid.uuid4()), 'title': 'New weekly addition'}])
        self.assertTrue(self.inspect()['eligible'])

    def test_payload_assignment_seal_changes_deny(self):
        for name in ['packet.json', 'assignment.json', 'packet-seal.json']:
            p = pathlib.Path(self.info['packet']).with_name(name); raw = p.read_bytes(); p.write_text('{}'); self.denied(); p.write_bytes(raw)

    def test_missing_foreign_duplicate_uuid_and_short_answer_deny(self):
        original = copy.deepcopy(self.rows)
        for mode in ['duplicate', 'foreign', 'short']:
            self.rows = copy.deepcopy(original)
            if mode == 'duplicate': self.rows[3]['uuid'] = self.rows[0]['uuid']
            if mode == 'foreign': self.rows[3]['uuid'] = str(uuid.uuid4())
            if mode == 'short': self.rows.pop()
            self.update_originals(); self.denied()

    def test_schema_failure_and_remote_reference_denied(self):
        p = self.execution / 'schema.json'; raw = p.read_bytes()
        self.write(p, {'type': 'null'}); self.denied()
        self.write(p, {'$ref': 'https://example.invalid/schema'}); self.denied(); p.write_bytes(raw)

    def test_no_remote_retrieval_even_for_schema_uri(self):
        p = self.execution / 'schema.json'
        self.write(p, {'$ref': 'file:///etc/passwd'}); self.denied()

    def test_unknown_diagnostic_or_failed_event_closed_group_denied(self):
        p = self.execution / 'stderr.log'; raw = p.read_bytes(); p.write_text('WARN shell_snapshot ENOENT\n'); self.denied(); p.write_bytes(raw)
        p = self.execution / 'events.jsonl'; raw = p.read_bytes(); p.write_text(raw.decode()+json.dumps({'type': 'turn.failed'})+'\n'); self.denied(); p.write_bytes(raw)
        p = self.execution / 'receipt.json'; receipt = self.read(p)
        for key,value in [('child_closed',False),('process_group_exited',False),('exit_code',1)]:
            changed=copy.deepcopy(receipt);changed['supervisor'][key]=value;self.write(p,changed);self.denied()

    def test_actual_reviewer_thread_and_valid_original_tampering_denied(self):
        p = self.execution / 'receipt.json'; receipt=self.read(p);receipt['reviewer_id']='forged';self.write(p,receipt);self.denied()

    def test_saved_valid_original_must_be_unchanged(self):
        p=next((self.review.runtime/'reviews/A').glob('*.json'));w=self.read(p);w['review']['gaps']=['tampered'];self.write(p,w);self.denied()

    def test_missing_staged_original_denied(self):
        next((self.review.runtime/'reviews/A').glob('*.json')).unlink();self.denied()

    def test_existing_selected_pass_or_reservation_denied(self):
        valid=copy.deepcopy(self.rows[3]);valid['labels'].pop();self.write(self.review.runtime/'reviews/A'/f"{self.uid}-{module.digest(valid)[:16]}.json",{'assignment':self.assignment,'review':valid,'review_hash':module.digest(valid)});self.denied()

    def test_existing_other_packet_reservation_denied(self):
        other=copy.deepcopy(self.assignment);other['assignment_id']=str(uuid.uuid4());self.write(self.review.runtime/'packets'/other['assignment_id']/'assignment.json',other);self.denied()

    def test_unknown_empty_packet_directory_or_regular_entry_denied(self):
        folder=self.review.runtime/'packets'/'foreign-incomplete';folder.mkdir();self.denied();folder.rmdir()
        folder=self.review.runtime/'packets'/str(uuid.uuid4());folder.mkdir();self.denied();folder.rmdir()
        self.write(self.review.runtime/'packets'/'unknown-file',{});self.denied()

    def test_misnamed_or_foreign_prefix_current_selected_review_denied(self):
        valid=copy.deepcopy(self.rows[3]);valid['labels'].pop();wrapper={'assignment':self.assignment,'review':valid,'review_hash':module.digest(valid)}
        for name in ['misnamed.json',str(uuid.uuid4())+'-'+module.digest(valid)[:16]+'.json']:
            p=self.review.runtime/'reviews/A'/name;self.write(p,wrapper);self.denied();p.unlink()

    def test_duplicate_object_keys_invalid_json_unreadable_artifacts_denied(self):
        p=self.execution/'answer.json';raw=p.read_bytes();p.write_text('{"reviews":[],"reviews":'+json.dumps(self.rows)+'}');self.denied();p.write_bytes(raw)
        p=self.execution/'schema.json';raw=p.read_bytes();p.write_text('{');self.denied();p.write_bytes(raw)

    def test_leaf_and_parent_artifact_symlink_denied(self):
        p=self.execution/'answer.json';saved=p.with_suffix('.saved');p.rename(saved);p.symlink_to(saved);self.denied();p.unlink();saved.rename(p)
        saved=self.execution.with_name(self.execution.name+'-saved');self.execution.rename(saved);self.execution.symlink_to(saved,target_is_directory=True);self.denied()

    def test_proof_pin_changes_and_staging_race_hold_without_packet(self):
        proof=self.inspect();(self.execution/'stderr.log').write_text('')
        with self.assertRaisesRegex(ValueError,'proof changed'):
            partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])

    def test_source_race_at_destination_creation_leaves_no_seal(self):
        proof=self.inspect();original_mkdir=os.mkdir
        def mkdir(name,*args,**kwargs):
            result=original_mkdir(name,*args,**kwargs)
            if kwargs.get('dir_fd') is not None:
                (self.root/self.review.index[self.uid]['text']).write_text('changed at creation')
            return result
        with patch.object(partial_recovery.os,'mkdir',mkdir):
            with self.assertRaises((ValueError,OSError)):
                partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])
        newdirs=[p for p in (self.review.runtime/'packets').iterdir() if p.name!=self.assignment['assignment_id']]
        self.assertEqual(len(newdirs),1);self.assertFalse((newdirs[0]/'packet-seal.json').exists())

    def test_predispatch_recheck_rejects_changed_source_or_new_target_staging(self):
        proof=self.inspect();info=partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])
        valid=copy.deepcopy(self.rows[3]);valid['labels'].pop()
        self.write(self.review.runtime/'reviews/A'/f"{self.uid}-{module.digest(valid)[:16]}.json",{'assignment':self.assignment,'review':valid,'review_hash':module.digest(valid)})
        with self.assertRaises(ValueError):partial_recovery.check_partial(self.review,self.execution,proof['proof_sha256'],info['packet'])

    def test_predispatch_recheck_rejects_extra_hint_or_changed_assignment(self):
        proof=self.inspect();info=partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256']);packet=self.read(info['packet'])
        packet['rejection_hint']='Duplicate affirmative label';self.write(info['packet'],packet);self.write(pathlib.Path(info['packet']).with_name('packet-seal.json'),{'sha256':module.digest(packet)})
        with self.assertRaises(ValueError):partial_recovery.check_partial(self.review,self.execution,proof['proof_sha256'],info['packet'])

    def test_failed_unmatched_unknown_command_and_final_answer_mismatch_denied(self):
        original=copy.deepcopy(self.events)
        for mode in ['failed','unmatched','unknown','final_mismatch','missing_newline']:
            self.events=copy.deepcopy(original)
            command={'id':'cmd','type':'command_execution','command':'read only fixture','aggregated_output':'','exit_code':0,'status':'completed'}
            if mode=='failed':command.update(exit_code=1,status='failed');self.events.insert(2,{'type':'item.completed','item':command})
            if mode=='unmatched':self.events.insert(2,{'type':'item.completed','item':command})
            if mode=='unknown':self.events.insert(2,{'type':'item.completed','item':{'id':'x','type':'unknown'}})
            if mode=='final_mismatch':self.events[2]['item']['text']='{}'
            self.save_events()
            if mode=='missing_newline':p=self.execution/'events.jsonl';p.write_text(p.read_text().rstrip('\n'))
            self.denied()

    def test_complete_successful_command_pair_and_intermediate_message_allowed(self):
        command={'id':'cmd','type':'command_execution','command':'read only fixture','aggregated_output':'','exit_code':None,'status':'in_progress'}
        finished={**command,'aggregated_output':'fixture complete','exit_code':0,'status':'completed'}
        self.events[2:2]=[{'type':'item.completed','item':{'id':'note','type':'agent_message','text':'Reading supplied fixture.'}}, {'type':'item.started','item':command},{'type':'item.completed','item':finished}]
        self.save_events();self.assertTrue(self.inspect()['eligible'])

    def test_reused_item_identity_and_command_after_final_answer_denied(self):
        original=copy.deepcopy(self.events)
        self.events.insert(2,copy.deepcopy(self.events[2]));self.save_events();self.denied()
        self.events=copy.deepcopy(original)
        started={'id':'post-final','type':'command_execution','command':'late command','aggregated_output':'','exit_code':None,'status':'in_progress'}
        ended={**started,'exit_code':0,'status':'completed'}
        self.events[-1:-1]=[{'type':'item.started','item':started},{'type':'item.completed','item':ended}]
        self.save_events();self.denied()

    def baseline_file(self):
        path=self.root/'fixture-continuity-baseline.json';self.write(path,self.review.legacy_baseline)
        self.baseline_sha256=module.digest(path.read_bytes());return path

    def baseline_env(self,path):
        return {'CATALOG_LEGACY_SOURCE_BASELINE':str(path),'CATALOG_LEGACY_SOURCE_BASELINE_SHA256':self.baseline_sha256}

    def test_configured_baseline_file_and_object_are_both_bound(self):
        path=self.baseline_file()
        with patch.dict(os.environ,self.baseline_env(path)):
            proof=self.inspect();bound=proof['legacy_continuity_baseline']
            self.assertEqual(bound['mode'],'configured_file');self.assertEqual(bound['file_sha256'],module.digest(path.read_bytes()))
            self.assertEqual(proof['artifact_hashes'][str(path.relative_to(self.root))],bound['file_sha256'])
            info=partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])
            self.assertTrue(partial_recovery.check_partial(self.review,self.execution,proof['proof_sha256'],info['packet'])['eligible'])

    def test_explicit_programmatic_baseline_without_path_has_no_file_claim(self):
        with patch.dict(os.environ,{},clear=False):
            os.environ.pop('CATALOG_LEGACY_SOURCE_BASELINE',None)
            os.environ.pop('CATALOG_LEGACY_SOURCE_BASELINE_SHA256',None)
            proof=self.inspect()
            self.assertEqual(proof['legacy_continuity_baseline']['mode'],'explicit_programmatic_object_only')
            self.assertFalse(proof['legacy_continuity_baseline']['file_provenance_verified'])

    def test_baseline_changed_before_proof_or_cached_object_mismatch_denied(self):
        path=self.baseline_file();baseline=copy.deepcopy(self.review.legacy_baseline);baseline['unknown_change']=True;self.write(path,baseline)
        with patch.dict(os.environ,self.baseline_env(path)):self.denied()

    def test_any_baseline_bytes_or_configured_path_changed_after_proof_denied(self):
        path=self.baseline_file()
        with patch.dict(os.environ,self.baseline_env(path)):
            proof=self.inspect();original=path.read_bytes();path.write_bytes(original+b'\n')
            with self.assertRaises(ValueError):partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])
            path.write_bytes(original);os.environ['CATALOG_LEGACY_SOURCE_BASELINE']=str(path.relative_to(self.root))
            with self.assertRaises(ValueError):partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])

    def test_baseline_symlink_file_or_ancestor_denied(self):
        path=self.baseline_file();link=self.root/'linked-baseline.json';link.symlink_to(path)
        with patch.dict(os.environ,self.baseline_env(link)):self.denied()
        directory=self.root/'baseline-directory';directory.mkdir();inside=directory/'baseline.json';self.write(inside,self.review.legacy_baseline)
        alias=self.root/'baseline-alias';alias.symlink_to(directory,target_is_directory=True)
        with patch.dict(os.environ,self.baseline_env(alias/'baseline.json')):self.denied()

    def test_baseline_changes_during_inspection_are_not_cached_away(self):
        path=self.baseline_file();original_json=partial_recovery._json;changed=False
        def read_json(raw):
            nonlocal changed
            result=original_json(raw)
            if isinstance(result,dict) and result.get('purpose')=='legacy_continuity_not_primary_verification' and not changed:
                changed=True;path.write_bytes(path.read_bytes()+b'\n')
            return result
        with patch.dict(os.environ,self.baseline_env(path)),patch.object(partial_recovery,'_json',read_json):self.denied()

    def test_baseline_preseal_and_after_mint_changes_deny(self):
        path=self.baseline_file();real_open=os.open
        with patch.dict(os.environ,self.baseline_env(path)):
            proof=self.inspect()
            def open_file(name,flags,*args,**kwargs):
                fd=real_open(name,flags,*args,**kwargs)
                if name=='assignment.json' and flags&os.O_CREAT:path.write_bytes(path.read_bytes()+b'\n')
                return fd
            with patch.object(partial_recovery.os,'open',open_file):
                with self.assertRaises(ValueError):partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])
            extra=[p for p in (self.review.runtime/'packets').iterdir() if p.name!=self.assignment['assignment_id']]
            self.assertEqual(len(extra),1);self.assertFalse((extra[0]/'packet-seal.json').exists())

    def test_predispatch_check_rereads_exact_baseline_file(self):
        path=self.baseline_file()
        with patch.dict(os.environ,self.baseline_env(path)):
            proof=self.inspect();info=partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256']);path.write_bytes(path.read_bytes()+b'\n')
            with self.assertRaises(ValueError):partial_recovery.check_partial(self.review,self.execution,proof['proof_sha256'],info['packet'])

    def test_expected_launch_sha_required_and_pins_preinspection_raw_bytes(self):
        path=self.baseline_file()
        for expected in [None,'','invalid','A'*64,'0'*64]:
            with patch.dict(os.environ,self.baseline_env(path)):
                if expected is None:os.environ.pop('CATALOG_LEGACY_SOURCE_BASELINE_SHA256')
                else:os.environ['CATALOG_LEGACY_SOURCE_BASELINE_SHA256']=expected
                self.denied()
        path.write_bytes(path.read_bytes()+b'\n')
        with patch.dict(os.environ,self.baseline_env(path)):self.denied()

    def test_expected_launch_sha_change_after_proof_denied(self):
        path=self.baseline_file()
        with patch.dict(os.environ,self.baseline_env(path)):
            proof=self.inspect();os.environ['CATALOG_LEGACY_SOURCE_BASELINE_SHA256']='0'*64
            with self.assertRaises(ValueError):partial_recovery.retry_partial(self.review,self.execution,proof['proof_sha256'])


class StrictEquivalenceTests(unittest.TestCase):
    def test_27000_canonical_combinations_and264_edges_match_live_strict_validator(self):
        # Before atomic integration live_module remains the unmodified validator;
        # after integration use the preserved exact original for the oracle.
        preserved=pathlib.Path(__file__).resolve().parents[2]/'evidence/dual-review/pipeline-proposals/python-partial-candidate-20261115/review-before.py'
        if preserved.exists():
            spec=importlib.util.spec_from_file_location('original_strict_oracle',preserved);oracle=importlib.util.module_from_spec(spec);spec.loader.exec_module(oracle)
        else:oracle=live_module
        root=pathlib.Path(__file__).resolve().parents[2]
        vocab=json.loads((root/'.validation/label_kinds.json').read_bytes())['kinds'];book=json.loads((root/'docs/corpus-review/codebook.json').read_bytes())
        old,new=object.__new__(oracle.Review),object.__new__(module.Review)
        old.vocab=new.vocab=vocab;old.codebook=new.codebook=book
        base={k:'fixture' for k in module.BINDINGS};base.update(pass_='A')
        base.pop('pass_');base.update({'pass':'A','assignment_id':'fixture','reviewer_id':'actual','article_kind':'empirical','disposition':'provisional','labels':[],'candidates':[],'gaps':['fixture gap'],'empty_reasons':{'processes':'empty','principles':'empty','other_tags':'empty'},'inspected_coverage':'Synthetic fixture'})
        assignment={'pass':'A','assignment_id':'fixture'}
        def result(review,row):
            try:review.validate(row,assignment,source=row);return True
            except (ValueError,KeyError,TypeError):return False
        count=0
        for term,kind,disposition,finding,tier in itertools.product(vocab,['process','principle','phenomenon','measure','model'],['supported','provisional','insufficient_source','needs_human'],['implemented','observed'],['full_text','ocr_text','verified_abstract']):
            row={**base,'disposition':disposition,'evidence_tier':tier,'labels':[{'term':term,'kind':kind,'role':'focal','finding':finding,'locator':'Fixture','support':'Fixture'}]};self.assertEqual(result(old,row),result(new,row));count+=1
        self.assertEqual(count,27000)
        edges=[]
        for article_kind,tier,disposition,labels in itertools.product(['review','biographical','other','undetermined'],['full_text','ocr_text','verified_abstract'],['supported','provisional','insufficient_source','needs_human'],[[],[{'term':'Extinction','kind':'process','role':'focal','finding':'implemented','locator':'Fixture','support':'Fixture'}]]):edges.append({**base,'article_kind':article_kind,'evidence_tier':tier,'disposition':disposition,'labels':labels})
        for article_kind,tier,disposition,labels in itertools.product(['empirical','simulation','mixed','review','biographical','other','undetermined'],['stored_abstract','title_only','unavailable'],['supported','provisional','insufficient_source','needs_human'],[[],[{'term':'Extinction','kind':'process','role':'focal','finding':'implemented','locator':'Fixture','support':'Fixture'}]]):edges.append({**base,'article_kind':article_kind,'evidence_tier':tier,'disposition':disposition,'labels':labels})
        self.assertEqual(len(edges),264)
        for row in edges:self.assertEqual(result(old,row),result(new,row))


if __name__ == '__main__':
    unittest.main()
