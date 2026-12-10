import json
import pathlib
import shutil
import signal
import stat
import sys
import tempfile
import unittest

from local_review import BINDINGS, ROOT, Workspace, page, start_server
from review import Review

AID = '00000000-0000-4000-8000-000000000001'

class Fixture:
    def __init__(self):
        self.temp = tempfile.TemporaryDirectory(prefix='catalog-local-review-test-')
        self.root = pathlib.Path(self.temp.name)
        self.write('data.json', [{'id': AID, 'title': 'Fixture article', 'authors': ['Test Author'],
                                 'year': 2026, 'journal': 'JEAB', 'url': 'https://example.org/source',
                                 'processes': ['SECRET_CANONICAL_LABEL'], 'abstract': 'SECRET_STORED_SUMMARY'}])
        self.write('.validation/label_kinds.json', {'kinds': {'Shaping': 'process', 'Reinforcement': 'principle'}})
        self.write('docs/corpus-review/codebook.json', {'labels': {'Shaping': {'unresolved_boundary': False}}})
        self.source = self.root / 'evidence/text/one.txt'
        self.source.parent.mkdir(parents=True)
        self.source.write_text('Methods: successive approximations were reinforced.\n' + 'Complete source. ' * 6000 + '\nEND_OF_SOURCE')
        self.write('evidence/index.json', {AID: {'tier': 'full_text', 'source': 'fixture',
                                                         'text': 'evidence/text/one.txt', 'source_url': 'https://example.org/source'}})
        for filename in ('index.html', 'styles.css', 'article-popup.js'):
            shutil.copyfile(ROOT / filename, self.root / filename)
        review = Review(self.root)
        for stage in ('A', 'B'):
            info = review.packet(stage, ids=[AID])
            packet = json.loads(pathlib.Path(info['packet']).read_text())
            source = packet['records'][0]
            row = {**{k: source[k] for k in BINDINGS}, 'pass': stage, 'assignment_id': info['assignment_id'],
                   'reviewer_id': f'actual-fresh-{stage}', 'article_kind': 'empirical', 'disposition': 'supported',
                   'labels': [{'term': 'Shaping', 'kind': 'process', 'role': 'focal', 'finding': 'implemented',
                               'locator': 'Methods', 'support': 'Successive approximations were reinforced.'}],
                   'candidates': [], 'empty_reasons': {'processes': '', 'principles': 'No tested principle.', 'other_tags': 'No other tag.'},
                   'gaps': [], 'inspected_coverage': 'Complete supplied methods; no figures.'}
            pathlib.Path(info['output']).write_text(json.dumps(row) + '\n')
            review.ingest(info['packet'], info['output'])
        self.workspace = Workspace(self.root)

    def write(self, filename, data):
        file = self.root / filename
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(data))

    def close(self):
        self.temp.cleanup()

    def body(self):
        source = self.workspace.article(AID, 'Actual Local Reviewer')['source']
        return {'uuid': source['uuid'], 'reviewer': 'Actual Local Reviewer',
                'bindings': {k: source[k] for k in BINDINGS}, 'labels': ['Shaping'],
                'article_kind': 'empirical', 'outcome': 'coded',
                'rationale': 'The methods explicitly arranged successive approximations.',
                'inspected_coverage': 'Complete supplied methods and final source sentinel.',
                'prior_label_exposure': 'not_seen'}


class LocalReviewTests(unittest.TestCase):
    def setUp(self):
        self.fixture = Fixture()
        self.workspace = self.fixture.workspace

    def tearDown(self):
        self.fixture.close()

    def reveal_body(self, body, saved):
        return {k: body[k] for k in ('uuid', 'reviewer', 'bindings')} | {'baseline_id': saved['id']}

    def test_source_projection_and_queue_have_no_ai_or_canonical_labels(self):
        queue = self.workspace.current()
        self.assertEqual(set(queue[0]), {'uuid', 'title', 'year', 'journal'})
        record = self.workspace.article(AID, 'Actual Local Reviewer')
        serialized = json.dumps(record)
        self.assertNotIn('SECRET_CANONICAL_LABEL', serialized)
        self.assertNotIn('SECRET_STORED_SUMMARY', serialized)
        self.assertNotIn('actual-fresh-A', serialized)
        self.assertNotIn('actual-fresh-B', serialized)
        self.assertNotIn('assessments', record)
        self.assertTrue(record['source']['evidence'].endswith('END_OF_SOURCE'))
        self.assertGreater(len(record['source']['evidence']), 80000)
        self.assertFalse(record['authenticated'])

    def test_reveal_requires_durable_baseline_and_preserves_original(self):
        body = self.fixture.body()
        with self.assertRaisesRegex(ValueError, 'Save the initial'):
            self.workspace.reveal(self.reveal_body(body, {'id': 'invented'}))
        saved = self.workspace.baseline(body)
        source = self.workspace.article(AID, body['reviewer'])['source']
        _, path, exposure = self.workspace.paths(body['reviewer'], source)
        original = path.read_bytes()
        self.assertFalse(exposure.exists())
        self.assertEqual(self.workspace.baseline(body), saved)
        with self.assertRaisesRegex(ValueError, 'immutable initial'):
            self.workspace.baseline(body | {'labels': []})
        revealed = self.workspace.reveal(self.reveal_body(body, saved))
        self.assertTrue(exposure.exists())
        self.assertEqual(revealed['assessments']['A']['reviewer_id'], 'actual-fresh-A')
        self.assertEqual(revealed['comparison']['shared'], ['Shaping'])
        self.assertEqual(path.read_bytes(), original)
        with self.assertRaisesRegex(ValueError, 'already revealed'):
            self.workspace.baseline(body | {'rationale': 'Changed scientific judgment after reading AI labels.'})

    def test_notes_are_separate_immutable_idempotent_records(self):
        body = self.fixture.body()
        saved = self.workspace.baseline(body)
        revealed = self.workspace.reveal(self.reveal_body(body, saved))
        note = self.reveal_body(body, saved) | {'reveal_id': revealed['reveal']['id'],
                'request_id': '12345678-1234-4234-9234-123456789abc', 'notes': 'The AI labels match the explicit methods evidence.'}
        result = self.workspace.note(note)
        self.assertEqual(result['phase'], 'after_AI_reveal')
        self.assertEqual(self.workspace.note(note), result)
        with self.assertRaisesRegex(ValueError, 'different notes'):
            self.workspace.note(note | {'notes': 'A revised post-reveal judgment must be saved separately.'})
        initial = self.workspace.article(AID, body['reviewer'])['baseline']
        self.assertEqual(initial, saved)

    def test_changed_source_reopens_and_cannot_reuse_initial_draft(self):
        body = self.fixture.body()
        saved = self.workspace.baseline(body)
        self.fixture.source.write_text('A genuinely changed complete source.')
        self.assertEqual(self.workspace.current(), [])
        with self.assertRaisesRegex(ValueError, 'current validated A/B'):
            self.workspace.reveal(self.reveal_body(body, saved))
        self.assertEqual(len(list(self.workspace.directory.rglob('baseline.json'))), 1)

    def test_wrong_bindings_unknown_labels_and_nonempirical_tags_fail_closed(self):
        body = self.fixture.body()
        for altered in (body | {'bindings': {}}, body | {'labels': ['Invented term']},
                        body | {'article_kind': 'review'}, body | {'outcome': 'insufficient_source'},
                        body | {'prior_label_exposure': ''}):
            with self.assertRaises(ValueError):
                self.workspace.baseline(altered)
        self.assertFalse(self.workspace.directory.exists())

    def test_review_identity_and_source_are_not_taken_from_canonical_labels(self):
        body = self.fixture.body()
        saved = self.workspace.baseline(body | {'prior_label_exposure': 'seen_or_unsure'})
        self.assertEqual(saved['reviewer_identity_basis'], 'self_identified_local_name')
        self.assertFalse(saved['authenticated'])
        self.assertTrue(saved['before_current_run_reveal'])
        self.assertEqual(saved['draft']['prior_label_exposure'], 'seen_or_unsure')
        self.assertIsNone(self.workspace.article(AID, 'Different Actual Reviewer')['baseline'])

    def test_private_page_uses_existing_popup_without_normal_catalog_initialization(self):
        html = page(self.fixture.root).decode()
        self.assertIn('article-detail-content', html)
        self.assertIn('/article-popup.js', html)
        self.assertNotIn('src="script.js"', html)
        self.assertNotIn('src="community.js"', html)
        self.assertNotIn('catalog-index.json', html)
        self.assertNotIn('SECRET_CANONICAL_LABEL', html)

    def test_invalid_uuid_and_json_shapes_fail_without_creating_artifacts(self):
        for value in (None, '', 123, {}, [], 'article-one', '../data.json'):
            with self.assertRaisesRegex(ValueError, 'canonical article UUID'):
                self.workspace.article(value, 'Actual Local Reviewer')
        for body in (None, [], 'not an object', {}, {'reviewer': 'Actual Local Reviewer', 'uuid': None}):
            with self.assertRaises(ValueError):
                self.workspace.baseline(body)
        original = self.fixture.body()
        for labels in ([{}], [[]], [None], 'Shaping', {'Shaping': True}):
            with self.assertRaisesRegex(ValueError, 'unique labels'):
                self.workspace.baseline(original | {'labels': labels})
        self.assertFalse(self.workspace.directory.exists())

    def test_records_have_private_modes_raw_input_and_own_progress_only(self):
        body = self.fixture.body()
        self.assertFalse(self.workspace.queue(body['reviewer'])['articles'][0]['own_baseline_saved'])
        saved = self.workspace.baseline(body)
        self.assertEqual(saved['raw_submission'], body)
        self.assertTrue(self.workspace.queue(body['reviewer'])['articles'][0]['own_baseline_saved'])
        other = self.workspace.queue('Different Actual Reviewer')['articles'][0]
        self.assertFalse(other['own_baseline_saved'])
        self.assertFalse(other['own_comparison_notes_saved'])
        source = self.workspace.article(AID, body['reviewer'])['source']
        folder, baseline_path, _ = self.workspace.paths(body['reviewer'], source)
        for directory in (self.workspace.directory, folder.parent, folder):
            self.assertEqual(stat.S_IMODE(directory.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(baseline_path.stat().st_mode), 0o600)
        revealed = self.workspace.reveal(self.reveal_body(body, saved))
        self.workspace.note(self.reveal_body(body, saved) | {
            'reveal_id': revealed['reveal']['id'], 'request_id': '12345678-1234-4234-9234-123456789abc',
            'notes': 'These separate notes follow the AI reveal.'})
        self.assertTrue(self.workspace.queue(body['reviewer'])['articles'][0]['own_comparison_notes_saved'])
        for file in self.workspace.directory.rglob('*.json'):
            self.assertEqual(stat.S_IMODE(file.stat().st_mode), 0o600)


if __name__ == '__main__':
    if '--serve-fixture' in sys.argv:
        fixture = Fixture()
        server, _ = start_server(fixture.root, 0)
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        print(json.dumps({'origin': f'http://127.0.0.1:{server.server_port}', 'root': str(fixture.root)}), flush=True)
        try:
            server.serve_forever()
        finally:
            server.server_close()
            fixture.close()
    else:
        unittest.main()
