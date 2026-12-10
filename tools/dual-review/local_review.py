#!/usr/bin/env python3
"""Opt-in loopback review workspace. Private drafts are never community signoffs."""
import argparse
import datetime
import http.server
import json
import os
import pathlib
import re
import threading
import uuid
from urllib.parse import urlsplit

from review import BINDINGS, ROOT, Review, digest, load, require

INSTRUMENT = 'local-human-review-v1'
MAX_BODY = 128 * 1024
KINDS = ('empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined')


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


class Workspace:
    def __init__(self, root=ROOT):
        self.root = pathlib.Path(root).resolve()
        self.directory = self.root / 'evidence/dual-review/human'
        self.lock = threading.Lock()

    @staticmethod
    def article_id(value):
        require(isinstance(value, str), 'A canonical article UUID is required.')
        try:
            normalized = str(uuid.UUID(value))
        except (ValueError, TypeError, AttributeError):
            raise ValueError('A canonical article UUID is required.')
        require(value == normalized, 'A canonical article UUID is required.')
        return value

    def save_private(self, file, value):
        """Exclusive private records, flushed before a reveal response is sent."""
        require(file.is_relative_to(self.directory), 'Private artifact path is invalid.')
        folder = self.directory
        folders = [folder]
        for part in file.parent.relative_to(self.directory).parts:
            folder = folder / part
            folders.append(folder)
        # pathlib's parents=True applies default permissions to intermediates.
        for folder in folders:
            folder.mkdir(mode=0o700, exist_ok=True)
            require(not folder.is_symlink() and folder.is_dir(), 'Private artifact directory is invalid.')
            folder.chmod(0o700)
        encoded = json.dumps(value, indent=2, ensure_ascii=False) + '\n'
        descriptor = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        with os.fdopen(descriptor, 'w') as stream:
            stream.write(encoded)
            stream.flush()
            os.fsync(stream.fileno())

    def current(self, article_id=None):
        review = Review(self.root)
        assessments, _ = review.assessments()
        ids = sorted(aid for aid in set(assessments['A']) & set(assessments['B'])
                     if assessments['A'][aid]['reviewer_id'] != assessments['B'][aid]['reviewer_id'])
        if article_id is None:
            # Citation-only inventory: no labels, candidates, counts or AI statuses.
            return [{'uuid': aid, 'title': review.records[aid]['title'],
                     'year': review.records[aid].get('year'),
                     'journal': review.records[aid].get('journal')} for aid in ids]
        require(article_id in ids, 'A current validated A/B pair is not available for this article.')
        source = review.source(article_id)
        pair = {stage: assessments[stage][article_id] for stage in ('A', 'B')}
        require(all(all(row[key] == source[key] for key in BINDINGS) for row in pair.values()), 'Source changed; reload this article.')
        require(pair['A']['reviewer_id'] != pair['B']['reviewer_id'], 'Independent AI contexts are required.')
        return review, source, pair

    @staticmethod
    def reviewer(value):
        require(isinstance(value, str) and 2 <= len(value.strip()) <= 100,
                'Enter the actual local reviewer name (2–100 characters).')
        return value.strip()

    def paths(self, reviewer, source):
        key = digest({'reviewer': reviewer, 'bindings': {k: source[k] for k in BINDINGS}, 'instrument': INSTRUMENT})
        folder = self.directory / digest(reviewer) / key
        return folder, folder / 'baseline.json', folder / 'reveal.json'

    def article(self, article_id, reviewer):
        article_id = self.article_id(article_id)
        reviewer = self.reviewer(reviewer)
        review, source, _ = self.current(article_id)
        _, baseline_path, reveal_path = self.paths(reviewer, source)
        # A source projection contains no catalog labels, flags, abstract summaries
        # outside the bound evidence, or AI answers. Provenance is whitelisted.
        index = review.index.get(article_id, {})
        limits = {
            'full_text': 'The entire stored full-text extraction is supplied. Completeness of original pages, figures, tables, equations, and supplements is not established by this interface.',
            'ocr_text': 'The entire stored OCR extraction is supplied. Recognition errors and missing layout, figures, tables, pages, or supplements may remain.',
            'verified_abstract': 'Identity-verified abstract only. Full methods, results, figures, tables, and supplements are not supplied unless explicitly present in this abstract.',
            'stored_abstract': 'Unverified stored summary only; it cannot support affirmative labels.',
            'title_only': 'Title or citation only; no substantive source evidence is available.',
            'unavailable': 'Substantive source evidence is unavailable.'}
        return {'source': source, 'provenance': {k: index[k] for k in
                ('source', 'source_url', 'url', 'identity', 'tier', 'sha256', 'file', 'file_sha256', 'chars', 'at', 'acquisition_receipt') if k in index},
                'source_limits': limits[source['evidence_tier']],
                'vocabulary': review.vocab, 'codebook': review.codebook,
                'baseline': load(baseline_path), 'revealed': reveal_path.exists(),
                'local_only': True, 'authenticated': False, 'instrument': INSTRUMENT}

    def bound(self, body):
        require(isinstance(body, dict), 'Expected a JSON object.')
        reviewer = self.reviewer(body.get('reviewer'))
        _, source, pair = self.current(self.article_id(body.get('uuid')))
        require(body.get('bindings') == {k: source[k] for k in BINDINGS},
                'Source or method changed. Reload and start a new draft; the old record is retained.')
        return reviewer, source, pair

    def baseline(self, body):
        with self.lock:
            reviewer, source, _ = self.bound(body)
            require(set(body) == {'reviewer', 'uuid', 'bindings', 'labels', 'article_kind',
                                 'outcome', 'rationale', 'inspected_coverage', 'prior_label_exposure'}, 'Unexpected draft fields.')
            require(body['article_kind'] in KINDS, 'Choose an article kind.')
            require(body['outcome'] in ('coded', 'needs_human', 'insufficient_source'), 'Choose a coding outcome.')
            require(body['prior_label_exposure'] in ('not_seen', 'seen_or_unsure'), 'Describe prior label exposure.')
            for field, minimum in (('rationale', 20), ('inspected_coverage', 5)):
                require(isinstance(body[field], str) and minimum <= len(body[field].strip()) <= 10000,
                        f'Complete {field.replace("_", " ")} ({minimum}–10000 characters).')
            labels = body['labels']
            vocab = Review(self.root).vocab
            require(isinstance(labels, list) and all(isinstance(term, str) and term in vocab for term in labels)
                    and len(labels) == len(set(labels)), 'Use unique labels from the vocabulary.')
            require(not labels or body['article_kind'] in ('empirical', 'simulation', 'mixed'), 'Nonempirical or undetermined drafts must have no affirmative labels.')
            require(not labels or body['outcome'] != 'insufficient_source', 'Insufficient sources cannot carry affirmative labels.')
            require(not labels or source['evidence_tier'] not in ('stored_abstract', 'title_only', 'unavailable'), 'This source tier cannot support affirmative labels.')
            folder, baseline_path, reveal_path = self.paths(reviewer, source)
            require(not reveal_path.exists(), 'This source was already revealed. The initial draft cannot be replaced.')
            draft = {**body, 'labels': [{'term': term, 'kind': vocab[term]} for term in labels]}
            previous = load(baseline_path)
            if previous:
                require(previous['draft'] == draft, 'An immutable initial draft already exists. Reload to review it.')
                return previous
            record = {'id': str(uuid.uuid4()), 'saved_at': now(), 'instrument': INSTRUMENT,
                      'local_only': True, 'authenticated': False, 'before_current_run_reveal': True,
                      'reviewer_identity_basis': 'self_identified_local_name', 'draft': draft,
                      'raw_submission': body}
            self.save_private(baseline_path, record)
            return record

    def reveal(self, body):
        with self.lock:
            reviewer, source, pair = self.bound(body)
            require(set(body) == {'reviewer', 'uuid', 'bindings', 'baseline_id'}, 'Unexpected reveal fields.')
            _, baseline_path, reveal_path = self.paths(reviewer, source)
            baseline = load(baseline_path)
            require(baseline and baseline['id'] == body['baseline_id'], 'Save the initial human draft before revealing AI labels.')
            event = load(reveal_path)
            if not event:
                event = {'id': str(uuid.uuid4()), 'revealed_at': now(), 'reviewer': reviewer,
                         'baseline_id': baseline['id'], 'baseline_hash': digest(baseline),
                         'bindings': body['bindings'], 'AI_review_hashes': {k: digest(v) for k, v in pair.items()},
                         'local_only': True, 'authenticated': False}
                # Log exposure durably before allowing the answers to leave the server.
                self.save_private(reveal_path, event)
            require(event['AI_review_hashes'] == {k: digest(v) for k, v in pair.items()}, 'AI assessments changed; retain this review and reload.')
            a, b = ({x['term'] for x in pair[k]['labels']} for k in ('A', 'B'))
            return {'reveal': event, 'assessments': pair,
                    'comparison': {'shared': sorted(a & b), 'A_only': sorted(a - b), 'B_only': sorted(b - a)}}

    def note(self, body):
        with self.lock:
            reviewer, source, pair = self.bound(body)
            require(set(body) == {'reviewer', 'uuid', 'bindings', 'baseline_id', 'reveal_id', 'request_id', 'notes'}, 'Unexpected note fields.')
            folder, baseline_path, reveal_path = self.paths(reviewer, source)
            baseline, event = load(baseline_path), load(reveal_path)
            require(baseline and event and body['baseline_id'] == baseline['id'] and body['reveal_id'] == event['id'], 'Reveal this saved draft before adding comparison notes.')
            require(event['AI_review_hashes'] == {k: digest(v) for k, v in pair.items()}, 'AI assessments changed; reload.')
            require(isinstance(body['notes'], str) and 10 <= len(body['notes'].strip()) <= 10000, 'Add comparison notes (10–10000 characters).')
            try:
                request_id = str(uuid.UUID(body['request_id']))
            except (ValueError, TypeError, AttributeError):
                raise ValueError('Invalid note request ID.')
            file = folder / 'notes' / f'{request_id}.json'
            previous = load(file)
            if previous:
                require(previous['submission'] == body, 'This request ID already records different notes.')
                return previous
            record = {'id': request_id, 'saved_at': now(), 'local_only': True,
                      'authenticated': False, 'phase': 'after_AI_reveal', 'submission': body}
            self.save_private(file, record)
            return record

    def queue(self, reviewer):
        reviewer = self.reviewer(reviewer)
        review = Review(self.root)
        rows = self.current()
        for row in rows:
            folder, baseline, _ = self.paths(reviewer, review.source(row['uuid']))
            row['own_baseline_saved'] = baseline.exists()
            row['own_comparison_notes_saved'] = any((folder / 'notes').glob('*.json'))
        return {'articles': rows, 'local_only': True, 'authenticated': False}


def page(root):
    # Reuse the existing portal chrome and modal, without normal app initialization
    # or catalog assets. The private adapter cannot serve canonical article data.
    original = (root / 'index.html').read_text()
    header = re.search(r'<header class="header">.*?</header>', original, re.S).group(0)
    modal = re.search(r'    <div id="article-detail-modal".*?\n    </div>', original, re.S).group(0)
    return ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            '<title>Local source review · Behavioral Process Catalog</title>'
            '<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/local-review.css">'
            '</head><body><div class="container">' + header +
            '<main class="main-content"><section class="local-workspace">'
            '<h2>Local source review</h2><p class="local-notice">Private local drafts. '
            'Not authenticated community contributions or catalog approvals.</p>'
            '<p>Label the supplied source first. Your initial draft is saved unchanged before AI answers can be revealed. '
            'The catalog’s existing labels are not loaded in this workspace.</p>'
            '<form id="local-reviewer-form"><label>Your actual name (self-identified locally)'
            '<input id="local-reviewer" required minlength="2" maxlength="100" autocomplete="name"></label>'
            '<button class="submit-btn" type="submit">Load review queue</button></form>'
            '<p id="local-status" role="status" aria-live="polite"></p>'
            '<label id="local-search-label" hidden>Find an article<input id="local-search" type="search" maxlength="200"></label>'
            '<div id="local-queue"></div></section></main></div>' + modal +
            '<datalist id="local-label-vocabulary"></datalist>'
            '<script src="/article-popup.js"></script><script src="/local-review-ui.js"></script>'
            '</body></html>').encode()


def start_server(root=ROOT, port=8790):
    workspace = Workspace(root)

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass  # Do not log reviewer names, notes, URLs or private source text.

        def send(self, status, value, mime='application/json'):
            data = json.dumps(value, ensure_ascii=False).encode() if mime == 'application/json' else value
            self.send_response(status)
            for name, val in {'Content-Type': mime + '; charset=utf-8', 'Content-Length': str(len(data)),
                              'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                              'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
                              'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}.items():
                self.send_header(name, val)
            self.end_headers()
            self.wfile.write(data)

        def origin(self):
            return f'http://127.0.0.1:{self.server.server_port}'

        def check_host(self):
            require(self.headers.get('Host') == f'127.0.0.1:{self.server.server_port}', 'Use the exact printed loopback address.')

        def do_GET(self):
            try:
                self.check_host()
                route = urlsplit(self.path)
                require(not route.query, 'Query strings are not supported.')
                assets = {'/styles.css': (workspace.root / 'styles.css', 'text/css'),
                          '/article-popup.js': (workspace.root / 'article-popup.js', 'text/javascript'),
                          '/local-review-ui.js': (pathlib.Path(__file__).with_name('local-review-ui.js'), 'text/javascript'),
                          '/local-review.css': (pathlib.Path(__file__).with_name('local-review.css'), 'text/css')}
                if route.path == '/':
                    return self.send(200, page(workspace.root), 'text/html')
                if route.path in assets:
                    file, mime = assets[route.path]
                    return self.send(200, file.read_bytes(), mime)
                if route.path == '/local-review/articles':
                    return self.send(200, {'articles': workspace.current(), 'local_only': True, 'authenticated': False})
                return self.send(404, {'error': 'Not found.'})
            except ValueError as error:
                self.send(400, {'error': str(error)})
            except Exception:
                self.send(500, {'error': 'Local review could not be loaded. Original records are retained.'})

        def do_POST(self):
            try:
                self.check_host()
                require(self.headers.get('Origin') == self.origin(), 'A same-origin local request is required.')
                require(self.headers.get('Content-Type') == 'application/json', 'Expected application/json.')
                require(not self.headers.get('Transfer-Encoding'), 'Chunked requests are not supported.')
                size = int(self.headers.get('Content-Length', '0'))
                require(0 < size <= MAX_BODY, 'Request body exceeds the local limit.')
                body = json.loads(self.rfile.read(size))
                if self.path == '/local-review/article':
                    require(isinstance(body, dict) and set(body) == {'uuid', 'reviewer'}, 'Unexpected article fields.')
                    result = workspace.article(body['uuid'], body['reviewer'])
                elif self.path == '/local-review/queue':
                    require(isinstance(body, dict) and set(body) == {'reviewer'}, 'Unexpected queue fields.')
                    result = workspace.queue(body['reviewer'])
                elif self.path == '/local-review/baseline':
                    result = workspace.baseline(body)
                elif self.path == '/local-review/reveal':
                    result = workspace.reveal(body)
                elif self.path == '/local-review/notes':
                    result = workspace.note(body)
                else:
                    return self.send(404, {'error': 'Not found.'})
                self.send(200, result)
            except (ValueError, TypeError, KeyError) as error:
                self.send(400, {'error': str(error)})
            except Exception:
                self.send(500, {'error': 'Local review could not be saved. Check the existing record before retrying.'})

    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler)
    server.daemon_threads = True
    return server, workspace


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8790)
    args = parser.parse_args()
    server, _ = start_server(port=args.port)
    print(f'Private local review: http://127.0.0.1:{server.server_port}/', flush=True)
    print('Local drafts only; accounts and community contributions remain disabled.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
