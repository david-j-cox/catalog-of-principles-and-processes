#!/usr/bin/env python3
"""Rolling, source-bound independent A/B coding. Python standard library only."""
import argparse
import collections
import datetime
import hashlib
import json
import os
import pathlib
import uuid
from source_integrity import SourceIntegrityError, verify_indexed_source, VERIFIED

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
TIERS = ('full_text', 'ocr_text', 'verified_abstract', 'stored_abstract', 'title_only', 'unavailable')
CITATION = ('id', 'title', 'authors', 'year', 'journal', 'volume', 'issue', 'pages', 'url', 'doi')
BINDINGS = ('uuid', 'title', 'evidence_hash', 'citation_hash', 'vocabulary_hash', 'protocol_hash', 'codebook_hash', 'evidence_tier')
FIELDS = set(BINDINGS) | {'pass', 'assignment_id', 'reviewer_id', 'article_kind', 'disposition', 'labels', 'candidates', 'empty_reasons', 'gaps', 'inspected_coverage'}
LABEL_FIELDS = {'term', 'kind', 'role', 'finding', 'locator', 'support'}


def digest(value):
    if not isinstance(value, bytes):
        value = json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()
    return hashlib.sha256(value).hexdigest()


def load(file, default=None):
    return json.loads(file.read_text()) if file.exists() else default


def require(condition, message):
    if not condition:
        raise ValueError(message)


def save_once(file, value):
    file.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(value, indent=2, ensure_ascii=False) + '\n'
    if file.exists():
        require(file.read_text() == encoded, f'Conflicting immutable artifact: {file}')
        return
    with file.open('x') as stream:
        stream.write(encoded)


class Review:
    def __init__(self, root=ROOT, runtime=None, integrity=None, legacy_baseline=None):
        self.root = pathlib.Path(root)
        self.runtime = pathlib.Path(runtime) if runtime else self.root / 'evidence/dual-review'
        self.vocab = load(self.root / '.validation/label_kinds.json')['kinds']
        self.codebook = load(self.root / 'docs/corpus-review/codebook.json')
        self.protocol = (HERE / 'protocol.md').read_text()
        self.hashes = {'vocabulary_hash': digest(self.vocab), 'codebook_hash': digest(self.codebook), 'protocol_hash': digest(self.protocol)}
        data = load(self.root / 'data.json')
        require(len({r['id'] for r in data}) == len(data), 'Duplicate catalog UUIDs')
        self.records = {r['id']: r for r in data if r.get('excluded') not in ('duplicate', 'front-matter')}
        self.index = load(self.root / 'evidence/index.json', {})
        self.integrity = os.environ.get('CATALOG_SOURCE_INTEGRITY') == '1' if integrity is None else integrity
        self.identity_metadata = load(self.root / 'evidence/ids.json', {})
        baseline_path = os.environ.get('CATALOG_LEGACY_SOURCE_BASELINE')
        self.legacy_baseline = legacy_baseline if legacy_baseline is not None else load((self.root / baseline_path).resolve()) if baseline_path else None
        require(not baseline_path or self.legacy_baseline is not None, 'Configured legacy source continuity baseline missing')

    def source(self, article_id):
        rec = self.records[article_id]
        item = self.index.get(article_id, {})
        tier = item.get('tier') or ('stored_abstract' if rec.get('abstract', '').strip() else 'title_only')
        require(tier in TIERS, f'Unknown evidence tier {tier}')
        if item.get('text'):
            if self.integrity:
                text = verify_indexed_source(self.root, article_id, rec, item, self.identity_metadata.get(article_id, {}), self.legacy_baseline)
            else:
                file = (self.root / item['text']).resolve()
                require(file.is_relative_to(self.root.resolve()), 'Evidence path outside repository')
                text = file.read_text()
        else:
            if self.integrity and tier in VERIFIED:
                raise SourceIntegrityError(article_id, 'indexed_file_pointer_missing')
            text = rec.get('abstract') or ''
            require(tier in ('stored_abstract', 'title_only', 'unavailable'), 'Indexed source text missing')
        if not text.strip() and tier not in ('title_only', 'unavailable'):
            tier = 'unavailable'
        citation = {key: rec.get(key) for key in CITATION}
        source = {'uuid': article_id, 'title': rec['title'], 'citation': citation,
                  'evidence_tier': tier, 'evidence': text, 'source': item.get('source', 'catalog'),
                  'evidence_hash': digest({'text': text, 'tier': tier, 'source': item.get('source', 'catalog'), **({'identity_hash': item['identity_hash']} if 'identity_hash' in item else {})}),
                  'citation_hash': digest(citation), **self.hashes}
        return source

    def integrity_holds(self):
        if not self.integrity:
            return None
        holds = []
        for aid in self.records:
            try:
                self.source(aid)
            except SourceIntegrityError as error:
                holds.append({'uuid': aid, 'reason': error.reason})
        return holds

    def validate(self, row, assignment, source=None):
        self._validate_criteria(row, assignment, source)
        return row

    def diagnose_duplicate_affirmatives(self, row, assignment, source=None):
        """Nonstaging diagnostic only; never return an admissible/repaired row."""
        duplicates = []
        try:
            self._validate_criteria(row, assignment, source, duplicates)
        except (ValueError, KeyError, TypeError) as error:
            return {'invalid': True, 'only_duplicate_eligible': False,
                    'duplicate_terms': duplicates, 'other_error': str(error)}
        return {'invalid': bool(duplicates), 'only_duplicate_eligible': len(duplicates) == 1,
                'duplicate_terms': duplicates, 'other_error': None}

    def _validate_criteria(self, row, assignment, source=None, duplicate_diagnostics=None):
        require(isinstance(row, dict) and set(row) == FIELDS, 'Missing or unexpected review fields')
        source = source or self.source(row['uuid'])
        require(row['pass'] == assignment['pass'], 'Wrong pass')
        require(row['assignment_id'] == assignment['assignment_id'], 'Wrong assignment')
        require(isinstance(row['reviewer_id'], str) and row['reviewer_id'].strip(), 'Actual reviewer_id required')
        for key in BINDINGS:
            require(row[key] == source[key], f'Stale or incorrect {key}')
        require(row['article_kind'] in ('empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined'), 'Invalid article kind')
        require(row['disposition'] in ('supported', 'provisional', 'insufficient_source', 'needs_human'), 'Invalid disposition')
        require(isinstance(row['inspected_coverage'], str) and row['inspected_coverage'].strip(), 'Describe sections actually inspected and missing material')
        for field in ('labels', 'candidates', 'gaps'):
            require(isinstance(row[field], list), f'{field} must be array')
        for field in ('candidates', 'gaps'):
            require(all(isinstance(x, str) and x.strip() for x in row[field]), f'Invalid {field}')
        require(len(set(row['candidates'])) == len(row['candidates']), 'Duplicate candidates')
        seen = set()
        for label in row['labels']:
            require(isinstance(label, dict) and set(label) == LABEL_FIELDS, 'Invalid label fields')
            term = label['term']
            require(isinstance(term, str) and self.vocab.get(term) == label['kind'], f'Invalid label kind: {term}')
            if duplicate_diagnostics is None:
                require(term not in seen, 'Duplicate affirmative label')
            elif term in seen:
                duplicate_diagnostics.append(term)
            seen.add(term)
            entry = self.codebook.get('labels', {}).get(term)
            require(not entry or not entry.get('unresolved_boundary'), f'Held codebook term: {term}')
            require(entry or row['disposition'] != 'supported', 'Missing label criteria requires provisional disposition')
            require(entry or row['gaps'], 'Missing label criteria needs an explicit gap')
            require(label['role'] in ('focal', 'comparison', 'training'), 'Invalid label role')
            require(label['finding'] in ('implemented', 'observed'), 'Invalid finding')
            require(label['kind'] not in ('principle', 'phenomenon') or label['finding'] == 'observed', 'Principles and phenomena require observed results')
            require(all(isinstance(label[k], str) and label[k].strip() for k in ('locator', 'support')), 'Every label needs source support and locator')
        require(not (seen & set(row['candidates'])), 'Candidate also affirmative')
        require(isinstance(row['empty_reasons'], dict) and set(row['empty_reasons']) == {'processes', 'principles', 'other_tags'}, 'Empty reasons required by category')
        for field, kinds in [('processes', ('process',)), ('principles', ('principle',)), ('other_tags', ('measure', 'phenomenon', 'model'))]:
            reason = row['empty_reasons'][field]
            require(isinstance(reason, str), 'Empty reason must be string')
            require(any(x['kind'] in kinds for x in row['labels']) or reason.strip(), f'Explain empty {field}')
        tier = row['evidence_tier']
        if tier in ('stored_abstract', 'title_only', 'unavailable'):
            require(not row['labels'] and row['disposition'] == 'insufficient_source' and row['gaps'], 'Source-limited assessments cannot assert labels')
            require(row['article_kind'] == 'undetermined', 'Insufficient source cannot settle article kind')
        if tier == 'verified_abstract':
            require(row['disposition'] != 'supported', 'Abstract cannot establish full support')
        if row['article_kind'] in ('review', 'biographical', 'other', 'undetermined'):
            require(not row['labels'], 'Non-empirical/undetermined article cannot carry affirmative labels')
        if row['candidates']:
            require(row['gaps'] and row['disposition'] == 'needs_human', 'Candidates need human disposition and gaps')

    def assessments(self):
        out = {'A': {}, 'B': {}}
        invalid = []
        conflicts = set()
        for file in sorted((self.runtime / 'reviews').glob('*/*.json')):
            try:
                artifact = load(file)
                row = artifact['review']
                self.validate(row, artifact['assignment'])
                require(digest(row) == artifact['review_hash'], 'Changed review bytes')
                stage, aid = row['pass'], row['uuid']
                if aid in out[stage] or (stage, aid) in conflicts:
                    out[stage].pop(aid, None)
                    conflicts.add((stage, aid))
                    raise ValueError('Conflicting current review artifacts; UUID held from coverage')
                out[stage][aid] = row
            except (ValueError, KeyError, TypeError) as error:
                invalid.append({'path': str(file), 'reason': str(error)})
        return out, invalid

    def state(self):
        reviews, invalid = self.assessments()
        both = set(reviews['A']) & set(reviews['B'])
        return {'canonical_articles': len(self.records), 'completed_A': len(reviews['A']),
                'completed_B': len(reviews['B']), 'paired': len(both),
                'pending_A': len(self.records) - len(reviews['A']),
                'pending_B': len(self.records) - len(reviews['B']), 'invalid_or_stale': invalid,
                'legacy_assessments_not_counted': True,
                'source_integrity_enabled': bool(self.integrity), 'source_integrity_holds': self.integrity_holds(),
                'legacy_verified_without_modern_receipt': sum(1 for aid in self.records if self.index.get(aid, {}).get('tier') in VERIFIED and not self.index.get(aid, {}).get('acquisition_receipt')),
                'legacy_identity_continuity_enabled': self.legacy_baseline is not None}

    def untouched_ids(self):
        """Selection-only priority. Legacy decisions are never supplied to coders."""
        attempted = set()
        retracted = load(self.root / 'reports/retracted.json', {})
        for file in (self.root / 'reports/ai_first_pass').glob('batch_*.jsonl'):
            rel = str(file.relative_to(self.root))
            for line in file.read_text().splitlines():
                if not line.strip():
                    continue
                row = json.loads(line)
                if rel not in retracted.get(str(row.get('idx')), {}).get('files', []):
                    attempted.add(row.get('uuid'))
        return {aid for aid, record in self.records.items() if aid not in attempted and not record.get('ai-reviewed')}

    def next_pair(self, size=20, prioritize_untouched=False, max_chars=240000, restrict_ids=None, exclude_ids=None):
        require(0 < size <= 100, 'Size must be 1..100')
        reviews, _ = self.assessments()
        ids = [aid for aid in self.records if aid not in reviews['A'] or aid not in reviews['B']]
        if restrict_ids:
            require(set(restrict_ids) <= set(self.records), 'Unknown canonical UUID restriction')
            ids = [aid for aid in ids if aid in restrict_ids]
        if exclude_ids:
            excluded = set(exclude_ids)
            ids = [aid for aid in ids if aid not in excluded]
        untouched = self.untouched_ids() if prioritize_untouched else set()
        sources, holds = {}, []
        for aid in ids:
            try:
                sources[aid] = self.source(aid)
            except SourceIntegrityError as error:
                holds.append({'uuid': aid, 'reason': error.reason})
        ids = list(sources)
        ids.sort(key=lambda aid: (aid not in untouched, TIERS.index(sources[aid]['evidence_tier']), aid))
        chosen, chars = [], 0
        for aid in ids:
            length = len(sources[aid]['evidence'])
            if chosen and chars + length > max_chars:
                break
            chosen.append(aid)
            chars += length
            if len(chosen) >= size:
                break
        pair = {stage: self.packet(stage, size=size, ids=chosen, max_chars=max_chars)
                if any(aid not in reviews[stage] for aid in chosen) else None for stage in ('A', 'B')}
        if self.integrity:
            pair['source_integrity_holds'] = holds
        return pair

    def packet(self, stage, size=20, ids=None, max_chars=240000):
        require(stage in ('A', 'B') and 0 < size <= 100, 'Pass A/B and size 1..100 required')
        reviews, _ = self.assessments()
        reserved = set()
        cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=12)
        if not ids:
            for file in (self.runtime / 'packets').glob('*/assignment.json'):
                old = load(file)
                if old['pass'] == stage and datetime.datetime.fromisoformat(old['created_at']) > cutoff and all(old[k] == self.hashes[k] for k in self.hashes):
                    reserved.update(old['uuids'])
        pool = ids if ids else list(self.records)
        selected, chars = [], 0
        for aid in pool:
            require(aid in self.records, f'Unknown canonical UUID {aid}')
            if aid in reviews[stage] or aid in reserved:
                continue
            source = self.source(aid)
            length = len(source['evidence'])
            if selected and chars + length > max_chars:
                break
            selected.append(source)
            chars += length
            if len(selected) >= size:
                break
        require(selected, 'No pending records for requested pass')
        assignment_id = str(uuid.uuid4())
        assignment = {'assignment_id': assignment_id, 'pass': stage,
                      'created_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                      **self.hashes, 'uuids': [x['uuid'] for x in selected],
                      'evidence_chars': chars, 'oversized_single_article': chars > max_chars}
        folder = self.runtime / 'packets' / assignment_id
        packet = {'assignment': assignment, 'protocol': self.protocol, 'vocabulary': self.vocab,
                  'codebook': self.codebook, 'records': selected}
        save_once(folder / 'packet.json', packet)
        save_once(folder / 'assignment.json', assignment)
        save_once(folder / 'packet-seal.json', {'sha256': digest(packet)})
        return {'assignment_id': assignment_id, 'pass': stage, 'records': len(selected),
                'packet': str(folder / 'packet.json'), 'output': str(folder / 'output.jsonl'),
                'evidence_chars': chars, 'oversized_single_article': chars > max_chars, 'uuids': assignment['uuids']}

    def retry_packet(self, packet_path):
        """Mint one fresh same-pass assignment from unchanged sealed evidence only."""
        original = load(pathlib.Path(packet_path))
        require(isinstance(original, dict), 'Retry requires original sealed packet')
        old = original['assignment']
        folder = self.runtime / 'packets' / old['assignment_id']
        require(load(folder / 'assignment.json') == old, 'Assignment receipt mismatch')
        seal = load(folder / 'packet-seal.json')
        require(seal and seal['sha256'] == digest(original), 'Packet seal mismatch')
        require(old['pass'] in ('A', 'B') and not old.get('retry_of'), 'Cannot automatically retry a retry assignment')
        for payload, binding in [('protocol', 'protocol_hash'), ('codebook', 'codebook_hash'), ('vocabulary', 'vocabulary_hash')]:
            require(digest(original[payload]) == self.hashes[binding] == old[binding], f'Stale retry {payload} payload')
        require(original['records'] and len({r['uuid'] for r in original['records']}) == len(original['records']), 'Invalid retry record set')
        require([r['uuid'] for r in original['records']] == old['uuids'], 'Retry record set differs from assignment')
        current, _ = self.assessments()
        for source in original['records']:
            aid = source['uuid']
            require(aid in self.records, 'Retry article no longer canonical')
            require(aid not in current[old['pass']], 'Retry pass already has a validated assessment')
            latest = self.source(aid)
            for key in BINDINGS:
                require(source[key] == latest[key], f'Stale retry packet {key}')
        packet = json.loads(json.dumps(original))
        assignment_id = str(uuid.uuid4())
        packet['assignment'].update(assignment_id=assignment_id,
                                    created_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),
                                    retry_of=old['assignment_id'])
        destination = self.runtime / 'packets' / assignment_id
        save_once(destination / 'packet.json', packet)
        save_once(destination / 'assignment.json', packet['assignment'])
        save_once(destination / 'packet-seal.json', {'sha256': digest(packet)})
        return {'assignment_id': assignment_id, 'pass': old['pass'], 'records': len(packet['records']),
                'packet': str(destination / 'packet.json'), 'output': str(destination / 'output.jsonl'),
                'evidence_chars': old['evidence_chars'], 'oversized_single_article': old['oversized_single_article'],
                'uuids': old['uuids'], 'retry_of': old['assignment_id']}

    def validate_output(self, packet_path, output_path):
        """Inspect each original row without saving or repairing scientific answers."""
        packet = load(pathlib.Path(packet_path))
        assignment = packet['assignment']
        folder = self.runtime / 'packets' / assignment['assignment_id']
        require(load(folder / 'assignment.json') == assignment, 'Assignment receipt mismatch')
        seal = load(folder / 'packet-seal.json')
        require(seal and seal['sha256'] == digest(packet), 'Packet seal mismatch')
        parsed, rejected = [], []
        for line_number, line in enumerate(pathlib.Path(output_path).read_text().splitlines(), 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
                require(isinstance(row, dict), 'Review must be object')
                require(isinstance(row.get('uuid'), str), 'UUID must be string')
                parsed.append((line_number, row))
            except (ValueError, TypeError) as error:
                rejected.append({'line': line_number, 'uuid': None, 'reason': str(error)})
        counts = collections.Counter(row['uuid'] for _, row in parsed)
        bound = {x['uuid']: x for x in packet['records']}
        prior, _ = self.assessments()
        valid = []
        for line_number, row in parsed:
            aid = row['uuid']
            try:
                require(counts[aid] == 1, 'Duplicate UUID in output')
                require(aid in assignment['uuids'] and aid in bound, 'Unexpected output UUID')
                require(aid in self.records, 'Article no longer canonical')
                current = self.source(aid)
                for key in BINDINGS:
                    require(bound[aid][key] == current[key], f'Stale packet {key}')
                self.validate(row, assignment, current)
                opposite = prior['B' if row['pass'] == 'A' else 'A'].get(aid)
                require(not opposite or opposite['reviewer_id'] != row['reviewer_id'], 'A/B require different fresh reviewer contexts')
                existing = prior[row['pass']].get(aid)
                require(not existing or existing == row, 'Conflicting review; preserve original')
                valid.append(aid)
            except (ValueError, KeyError, TypeError) as error:
                rejected.append({'line': line_number, 'uuid': aid, 'reason': str(error)})
        return {'assignment_id': assignment['assignment_id'], 'expected': len(assignment['uuids']),
                'valid_uuids': valid, 'rejected': sorted(rejected, key=lambda item: item['line']),
                'missing_uuids': [aid for aid in assignment['uuids'] if aid not in counts]}

    def ingest(self, packet_path, output_path):
        packet = load(pathlib.Path(packet_path))
        assignment = packet['assignment']
        # The dispatch receipt is fixed before output arrives.
        receipt = load(self.runtime / 'packets' / assignment['assignment_id'] / 'assignment.json')
        require(receipt == assignment, 'Assignment receipt mismatch')
        seal = load(self.runtime / 'packets' / assignment['assignment_id'] / 'packet-seal.json')
        require(seal and seal['sha256'] == digest(packet), 'Packet seal mismatch')
        text = pathlib.Path(output_path).read_text().strip()
        rows = [json.loads(line) for line in text.splitlines() if line.strip()]
        require(rows and len({x['uuid'] for x in rows}) == len(rows), 'Empty output or duplicate UUIDs')
        require(set(x['uuid'] for x in rows) <= set(assignment['uuids']), 'Unexpected output UUID')
        bound = {x['uuid']: x for x in packet['records']}
        prior, _ = self.assessments()
        for row in rows:
            require(row['uuid'] in self.records, 'Article no longer canonical')
            for key in BINDINGS:
                require(bound[row['uuid']][key] == self.source(row['uuid'])[key], f'Stale packet {key}')
            self.validate(row, assignment)
            opposite = prior['B' if row['pass'] == 'A' else 'A'].get(row['uuid'])
            require(not opposite or opposite['reviewer_id'] != row['reviewer_id'], 'A/B require different fresh reviewer contexts')
            existing = prior[row['pass']].get(row['uuid'])
            require(not existing or existing == row, 'Conflicting review; preserve original')
        for row in rows:
            file = self.runtime / 'reviews' / row['pass'] / f"{row['uuid']}-{digest(row)[:16]}.json"
            save_once(file, {'assignment': assignment, 'review': row, 'review_hash': digest(row)})
        return {'ingested': len(rows), 'assignment_id': assignment['assignment_id'], 'remaining_in_packet': len(assignment['uuids']) - len(rows)}


def reliability(pairs, vocabulary):
    n = len(pairs)
    exact = sum(a == b for a, b in pairs)
    informative = [(a, b) for a, b in pairs if a or b]
    labels = {}
    for term in sorted(vocabulary):
        aa = sum(term in a for a, _ in pairs)
        bb = sum(term in b for _, b in pairs)
        agree = sum((term in a) == (term in b) for a, b in pairs)
        observed = agree / n if n else None
        expected = (aa * bb + (n-aa) * (n-bb)) / (n*n) if n else None
        kappa = (observed-expected)/(1-expected) if n and expected < 1 else None
        labels[term] = {'n': n, 'A_positive': aa, 'B_positive': bb, 'agreement': observed, 'kappa': kappa}
    return {'n': n, 'exact_set_agreement': exact/n if n else None,
            'both_empty': n-len(informative), 'nonempty_union_n': len(informative),
            'mean_jaccard_nonempty_union': sum(len(a & b)/len(a | b) for a, b in informative)/len(informative) if informative else None,
            'per_label': labels}


def compare(review):
    reviews, invalid = review.assessments()
    ids = sorted(set(reviews['A']) & set(reviews['B']))
    comparable, limited, mismatched, matched = [], [], [], []
    for aid in ids:
        a, b = reviews['A'][aid], reviews['B'][aid]
        if any(a[k] != b[k] for k in BINDINGS):
            mismatched.append(aid)
        else:
            matched.append((a, b))
            if a['disposition'] == 'insufficient_source' or b['disposition'] == 'insufficient_source':
                limited.append(aid)
            else:
                comparable.append((a, b))
    # Preserve the historical outcome-conditioned metric while separately
    # retaining abstention/label disagreements on physically readable source
    # tiers. A coder's sufficiency judgment is not proof that no text was supplied.
    readable = [(a, b) for a, b in matched if a['evidence_tier'] in ('full_text', 'ocr_text', 'verified_abstract')]
    readable_insufficient = [(a, b) for a, b in readable if 'insufficient_source' in (a['disposition'], b['disposition'])]
    readable_pairs = [(set(x['term'] for x in a['labels']), set(x['term'] for x in b['labels'])) for a, b in readable]
    pairs = [(set(x['term'] for x in a['labels']), set(x['term'] for x in b['labels'])) for a, b in comparable]
    candidate_pairs = [(set(a['candidates']), set(b['candidates'])) for a, b in comparable]
    return {'paired_current_n': len(ids), 'source_limited_pairs': len(limited),
            'mismatched_pairs': mismatched, 'invalid_or_stale': invalid,
            'comparison_scope': {
                'source_limited_pairs': 'Legacy name: pairs where one or both coders chose insufficient_source. These can have readable abstracts or bodies; use source_limited_breakdown for physical source tiers.',
                'label_reliability': 'Historical subset: neither coder chose insufficient_source; conditioned on both sufficiency judgments, not a physical source-tier filter or accuracy estimate.',
                'readable_source_tier_label_reliability': 'All same-binding full_text/ocr_text/verified_abstract pairs, retaining one-sided or joint abstentions and label disagreements. Tier alone does not establish sufficient scientific content or accuracy.'},
            'source_limited_breakdown': {
                'same_binding_pairs_n': len(matched),
                'physical_limited_tier_pairs_n': len(matched)-len(readable),
                'readable_source_tier_pairs_n': len(readable),
                'insufficient_source_on_readable_tier_pairs_n': len(readable_insufficient),
                'one_coder_insufficient_on_readable_tier_n': sum((a['disposition'] == 'insufficient_source') != (b['disposition'] == 'insufficient_source') for a, b in readable_insufficient),
                'both_coders_insufficient_on_readable_tier_n': sum(a['disposition'] == b['disposition'] == 'insufficient_source' for a, b in readable_insufficient),
                'label_disagreements_on_insufficient_readable_tier_n': sum({x['term'] for x in a['labels']} != {x['term'] for x in b['labels']} for a, b in readable_insufficient)},
            'readable_source_tier_label_reliability': reliability(readable_pairs, review.vocab),
            'readable_source_tier_abstentions': [
                {'uuid': a['uuid'], 'evidence_tier': a['evidence_tier'],
                 'A_labels': sorted(x['term'] for x in a['labels']), 'B_labels': sorted(x['term'] for x in b['labels']),
                 'A_candidates': a['candidates'], 'B_candidates': b['candidates'],
                 'A_disposition': a['disposition'], 'B_disposition': b['disposition'],
                 'A_kind': a['article_kind'], 'B_kind': b['article_kind']}
                for a, b in readable_insufficient],
            'readable_source_tier_article_kind_agreement': sum(a['article_kind'] == b['article_kind'] for a, b in readable)/len(readable) if readable else None,
            'readable_source_tier_disposition_agreement': sum(a['disposition'] == b['disposition'] for a, b in readable)/len(readable) if readable else None,
            'label_reliability': reliability(pairs, review.vocab),
            'candidate_reliability': reliability(candidate_pairs, set().union(*(a | b for a, b in candidate_pairs)) if candidate_pairs else set()),
            'both_empty_needs_human_n': sum(not a['labels'] and not b['labels'] and ('needs_human' in (a['disposition'], b['disposition'])) for a, b in comparable),
            'article_kind_agreement': sum(a['article_kind'] == b['article_kind'] for a, b in comparable)/len(comparable) if comparable else None,
            'disposition_agreement': sum(a['disposition'] == b['disposition'] for a, b in comparable)/len(comparable) if comparable else None,
            'disagreements': [{'uuid': a['uuid'], 'A_labels': sorted(x), 'B_labels': sorted(y),
                               'A_candidates': a['candidates'], 'B_candidates': b['candidates'],
                               'A_disposition': a['disposition'], 'B_disposition': b['disposition'],
                               'A_kind': a['article_kind'], 'B_kind': b['article_kind']}
                              for (a, b), (x, y) in zip(comparable, pairs)
                              if x != y or a['article_kind'] != b['article_kind'] or set(a['candidates']) != set(b['candidates']) or a['disposition'] != b['disposition']]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, default=ROOT)
    parser.add_argument('--runtime', type=pathlib.Path)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('state')
    packet = commands.add_parser('packet')
    packet.add_argument('--pass', dest='stage', choices=('A', 'B'), required=True)
    packet.add_argument('--size', type=int, default=20)
    packet.add_argument('--ids', help='Comma-separated canonical UUIDs')
    packet.add_argument('--max-chars', type=int, default=240000)
    pair = commands.add_parser('next-pair')
    pair.add_argument('--size', type=int, default=20)
    pair.add_argument('--max-chars', type=int, default=240000)
    pair.add_argument('--prioritize-untouched', action='store_true')
    pair.add_argument('--ids', help='Comma-separated UUIDs for a matched pilot')
    pair.add_argument('--exclude-ids', help='Comma-separated UUIDs held by this executor in pending/running pairs')
    retry_packet = commands.add_parser('retry-packet')
    retry_packet.add_argument('--packet', required=True)
    ingest = commands.add_parser('ingest')
    ingest.add_argument('--packet', required=True)
    ingest.add_argument('--output', required=True)
    validate_output = commands.add_parser('validate-output')
    validate_output.add_argument('--packet', required=True)
    validate_output.add_argument('--output', required=True)
    commands.add_parser('compare')
    partial_inspect = commands.add_parser('inspect-partial')
    partial_inspect.add_argument('--execution', required=True)
    partial_retry = commands.add_parser('retry-partial')
    partial_retry.add_argument('--execution', required=True)
    partial_retry.add_argument('--proof-sha256', required=True)
    partial_check = commands.add_parser('check-partial')
    partial_check.add_argument('--execution', required=True)
    partial_check.add_argument('--proof-sha256', required=True)
    partial_check.add_argument('--retry-packet', required=True)
    args = parser.parse_args()
    review = Review(args.root, args.runtime)
    if args.command in ('inspect-partial', 'retry-partial', 'check-partial'):
        from partial_recovery import inspect_partial, retry_partial, check_partial
        if args.command == 'inspect-partial': result = inspect_partial(review, args.execution)
        elif args.command == 'retry-partial': result = retry_partial(review, args.execution, args.proof_sha256)
        else: result = check_partial(review, args.execution, args.proof_sha256, args.retry_packet)
    elif args.command == 'state': result = review.state()
    elif args.command == 'packet': result = review.packet(args.stage, args.size, args.ids.split(',') if args.ids else None, args.max_chars)
    elif args.command == 'next-pair': result = review.next_pair(args.size, args.prioritize_untouched, args.max_chars, args.ids.split(',') if args.ids else None, args.exclude_ids.split(',') if args.exclude_ids else None)
    elif args.command == 'retry-packet': result = review.retry_packet(args.packet)
    elif args.command == 'ingest': result = review.ingest(args.packet, args.output)
    elif args.command == 'validate-output': result = review.validate_output(args.packet, args.output)
    else: result = compare(review)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
