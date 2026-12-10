#!/usr/bin/env python3
"""Private, offline human/AI reproducibility reports. Never changes source records."""
import argparse
import collections
import datetime
import hashlib
import json
import os
import pathlib
import uuid
import re
import urllib.parse

from review import BINDINGS, ROOT, Review, digest, require

EXPORT_TYPE = 'private_owner_coding_comparison'
TABLES = ('coding_items', 'coding_ai', 'coding_tasks', 'coding_human', 'articles')
LIMITED = ('stored_abstract', 'title_only', 'unavailable')
READABLE = ('full_text', 'ocr_text', 'verified_abstract')


def read_json(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            require(key not in result, 'Duplicate JSON object key')
            result[key] = value
        return result
    raw = pathlib.Path(path).read_bytes()
    require(len(raw) <= 64 * 1024 * 1024, 'Private input exceeds 64 MiB')
    value = json.loads(raw, object_pairs_hook=unique,
                       parse_constant=lambda _: (_ for _ in ()).throw(ValueError('Non-finite JSON number')))
    return value, hashlib.sha256(raw).hexdigest()


def instant(value):
    require(isinstance(value, str), 'Timestamp required')
    parsed = datetime.datetime.fromisoformat(value.replace('Z', '+00:00'))
    require(parsed.tzinfo is not None, 'Timezone required')
    return parsed


def identity(value):
    require(isinstance(value, str) and str(uuid.UUID(value)) == value, 'Actual canonical UUID required')
    return value


def hash_value(value):
    require(isinstance(value, str) and len(value) == 64 and all(c in '0123456789abcdef' for c in value), 'Invalid hash')
    return value


def text(value):
    require(isinstance(value, str) and value.strip(), 'Nonempty text required')
    return value


def pinned_method(payload, bindings):
    result = {}
    for field in ('protocol', 'codebook', 'vocabulary'):
        raw = payload['method_bytes'][field]
        require(isinstance(raw, str) and digest(raw.encode()) == bindings[field + '_hash'], 'Pinned method bytes/hash mismatch')
        result[field] = json.loads(raw)
    require(isinstance(result['protocol'], str) and isinstance(result['codebook'], dict)
            and isinstance(result['vocabulary'], dict), 'Invalid pinned method')
    require(all(isinstance(k, str) and v in ('process', 'principle', 'measure', 'phenomenon', 'model')
                for k, v in result['vocabulary'].items()), 'Invalid pinned vocabulary')
    return result


def term_set(labels, vocab, full=True):
    require(isinstance(labels, list), 'Labels must be an array')
    terms = []
    for label in labels:
        require(isinstance(label, dict) and isinstance(label.get('term'), str)
                and vocab.get(label['term']) == label.get('kind'), 'Label outside pinned term/kind vocabulary')
        if full:
            require(set(label) == {'term', 'kind', 'role', 'finding', 'locator', 'support'}, 'Invalid label fields')
            require(label['role'] in ('focal', 'comparison', 'training')
                    and label['finding'] in ('observed', 'implemented'), 'Invalid label role/finding')
            text(label['locator']); text(label['support'])
        terms.append(label['term'])
    require(len(set(terms)) == len(terms), 'Duplicate affirmative label')
    return set(terms)


def safe_evidence_url(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 2048:
        return False
    try:
        parsed = urllib.parse.urlsplit(value)
        host = parsed.hostname or ''
        return (parsed.scheme in ('http', 'https') and bool(host) and '.' in host
                and not parsed.username and not parsed.password and ':' not in host
                and not re.fullmatch(r'[0-9.]+', host) and not re.search(r'(?:^|\.)(?:localhost|local)$', host))
    except ValueError:
        return False


def permits_missing_evidence_url(assessment, payload):
    def absent(value):
        return value is None or isinstance(value, str) and not value.strip()
    return (assessment['evidence']['source_url'] is None
            and assessment['evidence']['basis'] in ('metadata', 'not_accessed')
            and assessment['source_alignment'] == 'not_accessed'
            and assessment['article_kind'] == 'undetermined' and assessment['disposition'] == 'insufficient_source'
            and assessment['labels'] == [] and assessment['candidates'] == [] and bool(assessment['gaps'])
            and len(assessment['evidence']['locator']) <= 2000 and len(assessment['evidence']['rationale']) <= 10000
            and len(json.dumps(assessment['evidence'], ensure_ascii=False).encode()) <= 24000
            and absent(payload['source'].get('url')) and absent(payload['citation'].get('url'))
            and absent(payload['citation'].get('doi')))


def pair_rows(rows, bindings, method):
    require(len(rows) == 2, 'Exactly two original AI rows required')
    pair = {}
    validator = object.__new__(Review)
    validator.vocab, validator.codebook = method['vocabulary'], method['codebook']
    for entry in rows:
        raw = entry['review_bytes']
        require(isinstance(raw, str) and digest(raw.encode()) == entry['review_hash'], 'Original AI byte hash mismatch')
        row = json.loads(raw)
        stage = row['pass']
        require(stage in ('A', 'B') and stage not in pair, 'Duplicate or invalid AI pass')
        require(entry['pass'] == stage, 'AI table/original pass mismatch')
        require(entry['reviewer_id'] == row['reviewer_id'] and text(entry['thread_id']), 'Original AI identity mismatch')
        identity(row['assignment_id'])
        require(bindings['uuid'] in entry['assignment']['uuids'] and all(entry['assignment'][k] == bindings[k]
                for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')), 'Original assignment/method mismatch')
        validator.validate(row, entry['assignment'], source=bindings)
        pair[stage] = {'row': row, 'review_hash': entry['review_hash'], 'thread_id': entry['thread_id'],
                       'reviewer_id': row['reviewer_id'], 'assignment_id': row['assignment_id']}
    for field in ('thread_id', 'reviewer_id', 'assignment_id'):
        require(pair['A'][field] != pair['B'][field], 'AI contexts are not distinct')
    return pair


def duplicate_keys(rows, key):
    count = collections.Counter(key(row) for row in rows)
    return {k for k, n in count.items() if n > 1}


def new_record(origin, ref):
    return {'origin': origin, 'reference': ref, 'hold_reasons': [], 'exclusion_reasons': [],
            'comparison_eligible': False}


def finish_record(record, human, pair, vocab):
    record['human_labels'] = sorted(human)
    record['AI'] = {stage: {k: entry[k] for k in ('review_hash', 'thread_id', 'reviewer_id', 'assignment_id')}
                    | {'labels': sorted(x['term'] for x in entry['row']['labels']),
                       'disposition': entry['row']['disposition'], 'article_kind': entry['row']['article_kind'],
                       'inspected_coverage': entry['row']['inspected_coverage'], 'gaps': entry['row']['gaps']}
                    for stage, entry in pair.items()}
    record['_vocabulary'] = sorted(vocab)
    if record['hold_reasons']:
        record['stratum'] = 'structural_hold_no_metrics'
    elif 'stale_snapshot' in record['exclusion_reasons']:
        record['stratum'] = 'stale_historical_descriptive'
    elif 'source_limited' in record['exclusion_reasons']:
        record['stratum'] = 'source_limited_descriptive'
    elif record['phase'] == 'assisted':
        record['stratum'] = 'assisted_descriptive'
    elif 'prior_label_exposure' in record['exclusion_reasons']:
        record['stratum'] = 'exposed_baseline_descriptive'
    elif 'source_alignment_unrecorded' in record['exclusion_reasons']:
        record['stratum'] = 'local_coverage_unconfirmed_descriptive'
    elif 'different_or_unconfirmed_source_coverage' in record['exclusion_reasons']:
        record['stratum'] = 'external_or_unaccessed_descriptive'
    else:
        record['stratum'] = 'baseline_aligned_no_declared_prior_exposure'
        record['comparison_eligible'] = True
    return record


def analyze_owner_export(data, reference):
    """Read an explicit owner copy of actual private table rows, not a public API dump."""
    require(isinstance(data, dict) and data.get('schema_version') == 1
            and data.get('export_type') == EXPORT_TYPE, 'Unsupported private owner export')
    snapshot_at = instant(data['snapshot_at'])
    tables = data['tables']
    require(isinstance(tables, dict) and set(tables) == set(TABLES)
            and all(isinstance(tables[k], list) and all(isinstance(row, dict) for row in tables[k]) for k in TABLES), 'Invalid table export')
    # A duplicate join identity is ambiguous even when its two rows look identical.
    for table, keys in [('coding_items', ('binding_key',)), ('coding_ai', ('binding_key', 'pass')),
                        ('coding_tasks', ('id',)), ('coding_human', ('id',)), ('articles', ('id',))]:
        require(not duplicate_keys(tables[table], lambda row: tuple(row[k] for k in keys)), 'Duplicate exported ' + table + ' identity')
    items = {r['binding_key']: r for r in tables['coding_items']}
    tasks = {r['id']: r for r in tables['coding_tasks']}
    articles = {r['id']: r for r in tables['articles']}
    duplicate_phases = duplicate_keys(tables['coding_human'], lambda row: (row.get('task_id'), row.get('phase')))
    duplicate_requests = duplicate_keys(tables['coding_human'], lambda row: (row.get('user_id'), row.get('request_id')))
    duplicate_assignments = duplicate_keys(tables['coding_tasks'], lambda row: (row['binding_key'], row['user_id']))
    current_articles = duplicate_keys([r for r in tables['coding_items'] if r['current'] is True], lambda row: row['article_id'])
    output = []
    for human in tables['coding_human']:
        record = new_record('private_owner_export', {'input': reference, 'human_record_id': human.get('id'),
                                                    'snapshot_at': data['snapshot_at'], 'human_record_hash': digest(human)})
        output.append(record)
        try:
            identity(human['id']); identity(human['task_id']); identity(human['request_id']); identity(human['user_id'])
            task = tasks[human['task_id']]
            identity(task['id']); identity(task['user_id'])
            require(human['user_id'] == task['user_id'], 'Human/task owner mismatch')
            item = items[task['binding_key']]
            payload = item['payload']
            bindings = json.loads(payload['binding_bytes'])
            require(set(bindings) == set(BINDINGS) | {'article_version'}, 'Invalid exact binding fields')
            hash_value(item['binding_key'])
            require(digest(payload['binding_bytes'].encode()) == item['binding_key'] == payload['binding_key'], 'Item binding byte hash mismatch')
            aid = identity(item['article_id'])
            version = item['article_version']
            require(type(version) is int and version > 0 and bindings['uuid'] == payload['article_id'] == aid
                    and bindings['article_version'] == payload['article_version'] == version, 'Article/version binding mismatch')
            for field in ('evidence_hash', 'citation_hash', 'vocabulary_hash', 'protocol_hash', 'codebook_hash'):
                hash_value(bindings[field])
            require(digest(payload['citation']) == bindings['citation_hash'] and payload['citation']['id'] == aid
                    and payload['citation']['title'] == bindings['title'], 'Pinned citation mismatch')
            method = pinned_method(payload, bindings)
            ai_rows = [r for r in tables['coding_ai'] if r['binding_key'] == item['binding_key']]
            pair = pair_rows(ai_rows, bindings, method)
            require(len(payload['assessments']) == 2, 'Missing pinned importer pair')
            for original in payload['assessments']:
                match = [r for r in ai_rows if r['review_hash'] == original['review_hash']]
                require(len(match) == 1 and all(match[0][k] == original[k] for k in ('review_bytes', 'assignment', 'reviewer_id', 'thread_id')), 'AI table/import payload differs')
            assessment = human['assessment']
            require(isinstance(assessment, dict) and set(assessment) == {'labels', 'candidates', 'article_kind', 'disposition',
                    'empty_reasons', 'gaps', 'inspected_coverage', 'evidence', 'prior_exposure', 'source_alignment', 'ai_feedback'}, 'Invalid human assessment fields')
            terms = term_set(assessment['labels'], method['vocabulary'])
            require(assessment['article_kind'] in ('empirical', 'simulation', 'mixed', 'review', 'biographical', 'other', 'undetermined')
                    and assessment['disposition'] in ('supported', 'provisional', 'insufficient_source', 'needs_human'), 'Invalid human kind/disposition')
            for field in ('candidates', 'gaps'):
                require(isinstance(assessment[field], list) and all(isinstance(v, str) and v.strip() for v in assessment[field]), 'Invalid human ' + field)
            require(isinstance(assessment['empty_reasons'], dict) and set(assessment['empty_reasons']) == {'processes', 'principles', 'other_tags'}
                    and all(isinstance(v, str) for v in assessment['empty_reasons'].values()), 'Invalid human empty reasons')
            evidence = assessment['evidence']
            require(isinstance(evidence, dict) and set(evidence) == {'basis', 'locator', 'source_url', 'rationale'}
                    and evidence['basis'] in ('full_text', 'abstract', 'metadata', 'not_accessed')
                    and isinstance(evidence['locator'], str), 'Invalid human evidence')
            text(evidence['rationale'])
            if evidence['source_url'] is None:
                require(permits_missing_evidence_url(assessment, payload), 'Null source URL requires a pinned unlinked insufficient-source assessment')
            else:
                require(safe_evidence_url(evidence['source_url']), 'A safe actual evidence URL is required')
            require(human['phase'] in ('baseline', 'assisted'), 'Unknown human phase')
            phase = human['phase']
            exposure = assessment['prior_exposure']
            require(isinstance(exposure, dict) and set(exposure) == {'canonical', 'ai'}
                    and all(type(v) is bool for v in exposure.values()), 'Explicit prior exposure required')
            alignment = assessment['source_alignment']
            require(alignment in ('packet_text', 'external_source', 'not_accessed'), 'Invalid source alignment')
            text(assessment['inspected_coverage'])
            created = instant(human['created_at'])
            task_created = instant(task['created_at'])
            require(task_created <= created <= snapshot_at, 'Human timestamp outside task/export interval')
            revealed = instant(task['revealed_at']) if task['revealed_at'] is not None else None
            if revealed is not None:
                require(task_created <= revealed <= snapshot_at, 'Reveal timestamp outside task/export interval')
            if phase == 'baseline':
                require(assessment['ai_feedback'] == [] and (revealed is None or created <= revealed), 'Baseline phase/reveal ordering mismatch')
            else:
                baselines = [r for r in tables['coding_human'] if r['task_id'] == task['id'] and r['phase'] == 'baseline']
                require(len(baselines) == 1 and baselines[0]['user_id'] == task['user_id']
                        and revealed is not None and instant(baselines[0]['created_at']) <= revealed <= created
                        and exposure['ai'], 'Assisted phase requires owned baseline then reveal')
                feedback = assessment['ai_feedback']
                require(isinstance(feedback, list) and len(feedback) == 2
                        and {x['pass'] for x in feedback} == {'A', 'B'}, 'Assisted feedback requires both passes')
                for value in feedback:
                    require(value['review_hash'] == pair[value['pass']]['review_hash']
                            and value['outcome'] in ('agree', 'disagree', 'insufficient'), 'Feedback/pinned AI mismatch')
                    text(value['rationale'])
            source = payload['source']
            require(source['tier'] == bindings['evidence_tier'], 'Source tier mismatch')
            permitted_text = source.get('text')
            if alignment == 'packet_text':
                access = source['redistribution']
                require(access['allowed'] is True and isinstance(permitted_text, str) and permitted_text.strip()
                        and text(access['license']) and access['evidence_hash'] == bindings['evidence_hash'], 'Packet alignment lacks pinned authorized text')
                raw_source = payload['source_evidence_bytes']
                decoded = json.loads(raw_source)
                require(digest(raw_source.encode()) == bindings['evidence_hash'] and decoded['text'] == permitted_text
                        and decoded['tier'] == source['tier'], 'Human text differs from exact AI evidence')
                expected_basis = 'full_text' if source['tier'] in ('full_text', 'ocr_text') else 'abstract' if source['tier'] == 'verified_abstract' else 'metadata'
                require(evidence['basis'] == expected_basis, 'Human evidence basis conflicts with pinned packet alignment')
            require(alignment != 'not_accessed' or not terms, 'Unaccessed source cannot carry labels')
            article = articles[aid]
            require(type(article['version']) is int and type(article['excluded']) is bool and type(item['current']) is bool,
                    'Currentness snapshot required')
            record.update({'human_identity': {'basis': 'owner_export_actual_user_id_not_reauthenticated', 'value': human['user_id']},
                           'task_id': task['id'], 'phase': phase, 'article_id': aid, 'bindings': bindings,
                           'binding_key': item['binding_key'], 'source_tier': source['tier'], 'prior_exposure': exposure,
                           'source_alignment': alignment, 'human_evidence_source_url': evidence['source_url'], 'human_inspected_coverage': assessment['inspected_coverage'],
                           'source_coverage': source['coverage'], 'human_article_kind': assessment['article_kind'],
                           'human_disposition': assessment['disposition'], 'freshness': 'as_of_owner_export_not_live_verified'})
            if not item['current'] or article['excluded'] or article['version'] != version:
                record['exclusion_reasons'].append('stale_snapshot')
            if aid in current_articles:
                record['hold_reasons'].append('multiple_current_items_for_article')
            if (task['binding_key'], task['user_id']) in duplicate_assignments:
                record['hold_reasons'].append('duplicate_binding_owner_task')
            if (human['task_id'], phase) in duplicate_phases or (human['user_id'], human['request_id']) in duplicate_requests:
                record['hold_reasons'].append('duplicate_phase_or_request')
            if phase == 'assisted': record['exclusion_reasons'].append('assisted_after_AI_reveal')
            if any(exposure.values()): record['exclusion_reasons'].append('prior_label_exposure')
            if alignment != 'packet_text': record['exclusion_reasons'].append('different_or_unconfirmed_source_coverage')
            if evidence['source_url'] is None: record['exclusion_reasons'].append('no_recorded_source_url')
            if source['tier'] in LIMITED or assessment['disposition'] == 'insufficient_source' or any(x['row']['disposition'] == 'insufficient_source' for x in pair.values()):
                record['exclusion_reasons'].append('source_limited')
            finish_record(record, terms, pair, method['vocabulary'])
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            record['hold_reasons'].append(str(error))
            record['stratum'] = 'structural_hold_no_metrics'
    return output


def analyze_local(review, directory):
    """Read genuine bridge records. Its v1 instrument does not assert same coverage."""
    from local_review import INSTRUMENT, Workspace
    rows, invalid = review.assessments()
    workspace = Workspace(review.root)
    output = []
    for path in sorted(pathlib.Path(directory).glob('*/*/baseline.json')):
        record = new_record('local_bridge', {'input': str(path)})
        output.append(record)
        try:
            value, file_hash = read_json(path)
            record['reference']['file_sha256'] = file_hash
            require(value['instrument'] == INSTRUMENT and value['local_only'] is True and value['authenticated'] is False
                    and value['before_current_run_reveal'] is True and value['reviewer_identity_basis'] == 'self_identified_local_name', 'Not an original local bridge baseline')
            identity(value['id']); saved = instant(value['saved_at'])
            draft, raw = value['draft'], value['raw_submission']
            require(draft == raw | {'labels': [{'term': t, 'kind': review.vocab.get(t)} for t in raw['labels']]}, 'Local raw submission/draft mismatch')
            name = workspace.reviewer(draft['reviewer'])
            aid = workspace.article_id(draft['uuid'])
            require(set(draft['bindings']) == set(BINDINGS), 'Invalid local bindings')
            record.update({'record_id': value['id'], 'human_identity': {'basis': 'self_identified_local_name_not_authenticated', 'value': name},
                           'article_id': aid, 'bindings': draft['bindings'], 'phase': 'baseline',
                           'source_tier': draft['bindings']['evidence_tier'], 'human_inspected_coverage': draft['inspected_coverage'],
                           'prior_exposure': draft['prior_label_exposure'], 'source_alignment': 'not_recorded_by_local_instrument_v1',
                           'human_article_kind': draft['article_kind'], 'human_disposition': draft['outcome'],
                           'freshness': 'checked_against_local_repository_snapshot'})
            source = review.source(aid)
            if draft['bindings'] != {k: source[k] for k in BINDINGS}:
                record['exclusion_reasons'].append('stale_snapshot')
            require(draft['bindings'] == {k: source[k] for k in BINDINGS}, 'Local baseline source/method changed; historical records preserved')
            expected = workspace.paths(name, source)[1]
            require(path.resolve() == expected.resolve(), 'Local baseline path/identity binding mismatch')
            require(aid in rows['A'] and aid in rows['B'], 'Current validated original pair unavailable')
            pair = {}
            for stage in ('A', 'B'):
                row = rows[stage][aid]
                artifact_path = review.runtime / 'reviews' / stage / f'{aid}-{digest(row)[:16]}.json'
                artifact, artifact_hash = read_json(artifact_path)
                require(artifact['review'] == row and artifact['review_hash'] == digest(row), 'Original local AI artifact mismatch')
                packet_dir = review.runtime / 'packets' / row['assignment_id']
                assignment = read_json(packet_dir / 'assignment.json')[0]
                packet = read_json(packet_dir / 'packet.json')[0]
                seal = read_json(packet_dir / 'packet-seal.json')[0]
                require(assignment == artifact['assignment'] == packet['assignment'] and seal['sha256'] == digest(packet), 'Original packet/assignment seal mismatch')
                require([s for s in packet['records'] if s['uuid'] == aid] == [source], 'Original packet source mismatch')
                require(all(digest(packet[k]) == source[k + '_hash'] == assignment[k + '_hash']
                        for k in ('vocabulary', 'protocol', 'codebook')), 'Original packet method mismatch')
                receipt, receipt_hash = read_json(review.runtime / 'executions' / row['assignment_id'] / 'receipt.json')
                require(receipt['reviewer_id'] == row['reviewer_id'] and receipt['status'] in ('complete', 'partial_rejected')
                        and len(receipt['thread_ids']) == 1, 'Original AI execution identity unavailable')
                pair[stage] = {'row': row, 'review_hash': digest(row), 'reviewer_id': row['reviewer_id'],
                               'assignment_id': row['assignment_id'], 'thread_id': text(receipt['thread_ids'][0])}
                record.setdefault('original_AI_artifacts', {})[stage] = {'path': str(artifact_path), 'sha256': artifact_hash,
                                                                        'execution_receipt_sha256': receipt_hash,
                                                                        'packet_seal': seal['sha256']}
            require(all(pair['A'][key] != pair['B'][key] for key in ('reviewer_id', 'assignment_id', 'thread_id')), 'AI contexts not distinct')
            terms = term_set(draft['labels'], review.vocab, full=False)
            require(draft['prior_label_exposure'] in ('not_seen', 'seen_or_unsure'), 'Prior exposure missing')
            if draft['prior_label_exposure'] != 'not_seen': record['exclusion_reasons'].append('prior_label_exposure')
            record['exclusion_reasons'].append('source_alignment_unrecorded')
            if source['evidence_tier'] in LIMITED or draft['outcome'] == 'insufficient_source' or any(x['row']['disposition'] == 'insufficient_source' for x in pair.values()):
                record['exclusion_reasons'].append('source_limited')
            reveal = path.parent / 'reveal.json'
            if reveal.exists():
                event, event_hash = read_json(reveal)
                require(event['baseline_id'] == value['id'] and event['baseline_hash'] == digest(value)
                        and event['bindings'] == draft['bindings'] and event['reviewer'] == name
                        and saved <= instant(event['revealed_at'])
                        and event['AI_review_hashes'] == {s: p['review_hash'] for s, p in pair.items()}, 'Local reveal/baseline binding mismatch')
                record['local_reveal'] = {'id': event['id'], 'file_sha256': event_hash, 'revealed_at': event['revealed_at']}
            # Notes are not a second label assessment; retain references, never infer labels.
            record['post_reveal_notes'] = []
            for note_path in sorted((path.parent / 'notes').glob('*.json')):
                note, note_hash = read_json(note_path)
                require(reveal.exists() and note['submission']['baseline_id'] == value['id']
                        and note['submission']['reveal_id'] == event['id']
                        and note['submission']['bindings'] == draft['bindings'] and note['submission']['reviewer'] == name
                        and note['submission']['uuid'] == aid and note['id'] == note['submission']['request_id']
                        and note['local_only'] is True and note['authenticated'] is False
                        and instant(note['saved_at']) >= instant(event['revealed_at'])
                        and note['phase'] == 'after_AI_reveal', 'Local notes binding mismatch')
                record['post_reveal_notes'].append({'file': str(note_path), 'sha256': note_hash, 'id': note['id'],
                                                   'interpretation': 'Free text only; no assisted label set exists'})
            finish_record(record, terms, pair, review.vocab)
        except (ValueError, KeyError, TypeError, AttributeError, OSError) as error:
            record['hold_reasons'].append(str(error))
            record['stratum'] = 'structural_hold_no_metrics'
    return output, invalid


def metrics(pairs, vocabulary):
    n = len(pairs)
    exact = sum(a == b for a, b in pairs)
    informative = [(a, b) for a, b in pairs if a or b]
    per_label = {}
    for term in sorted(vocabulary):
        aa = sum(term in a for a, _ in pairs)
        bb = sum(term in b for _, b in pairs)
        agree = sum((term in a) == (term in b) for a, b in pairs)
        observed = agree / n if n else None
        expected = (aa * bb + (n-aa) * (n-bb)) / (n*n) if n else None
        per_label[term] = {'n': n, 'human_positive_n': aa, 'AI_positive_n': bb, 'agreement_n': agree,
                           'agreement': observed, 'kappa': (observed-expected)/(1-expected) if n and expected < 1 else None}
    return {'n': n, 'exact_set_agreement_n': exact, 'exact_set_agreement': exact/n if n else None,
            'both_empty_n': n-len(informative), 'nonempty_union_n': len(informative),
            'mean_jaccard_nonempty_union': sum(len(a & b)/len(a | b) for a, b in informative)/len(informative) if informative else None,
            'per_label': per_label}


def source_sufficiency(record):
    """Report-only diagnostics; empty labels alone do not mean abstention."""
    pair = record.get('AI')
    validated = (isinstance(pair, dict) and set(pair) == {'A', 'B'}
                 and all(isinstance(v, dict) for v in pair.values())
                 and '_vocabulary' in record)
    tier = record.get('source_tier') if validated else None
    tier_class = 'readable' if tier in READABLE else 'limited' if tier in LIMITED else 'unknown'
    dispositions = ('supported', 'provisional', 'insufficient_source', 'needs_human')
    def abstention(value):
        return value == 'insufficient_source' if value in dispositions else None
    return {'source_tier_class': tier_class,
            'physical_limited_tier': tier in LIMITED if tier_class != 'unknown' else None,
            'human_insufficient_source': abstention(record.get('human_disposition')) if validated else None,
            'AI_insufficient_source': {stage: abstention(pair[stage].get('disposition')) if validated else None
                                       for stage in ('A', 'B')}}


def readable_baseline_eligible(record):
    """Only remove sufficiency outcome conditioning, never another guard.

    Called after both report-level duplicate sweeps. A successful owner-export
    record with packet_text has already passed the unchanged permission/license,
    exact source bytes/hash/basis, ownership, phase, source and method checks.
    """
    diagnostics = record['source_sufficiency']
    return (not record['hold_reasons'] and record['origin'] == 'private_owner_export'
            and 'AI' in record and record.get('phase') == 'baseline'
            and record.get('source_tier') in READABLE and diagnostics['source_tier_class'] == 'readable'
            and type(diagnostics['human_insufficient_source']) is bool
            and all(type(value) is bool for value in diagnostics['AI_insufficient_source'].values())
            and record.get('source_alignment') == 'packet_text'
            and record.get('prior_exposure') == {'canonical': False, 'ai': False}
            and set(record['exclusion_reasons']) <= {'source_limited'})


def report(records, inputs, invalid_local=None):
    # Never allow duplicated export files/phase records to manufacture observations.
    keys, ids = collections.defaultdict(list), collections.defaultdict(list)
    for record in records:
        rid = record.get('record_id') if record['origin'] == 'local_bridge' else record['reference'].get('human_record_id')
        if rid:
            ids[(record['origin'], rid)].append(record)
        if 'human_identity' in record:
            key = (digest(record['human_identity']), record['article_id'], record['phase'])
            keys[key].append(record)
    for duplicates in keys.values():
        if len(duplicates) > 1:
            for record in duplicates:
                record['hold_reasons'].append('duplicate_or_repeated_version_human_article_phase_across_inputs')
                record['stratum'], record['comparison_eligible'] = 'structural_hold_no_metrics', False
    for duplicates in ids.values():
        if len(duplicates) > 1:
            for record in duplicates:
                record['hold_reasons'].append('repeated_original_human_record_id')
                record['stratum'], record['comparison_eligible'] = 'structural_hold_no_metrics', False
    # These flags are computed only after BOTH duplicate sweeps above.
    for record in records:
        record['source_sufficiency'] = source_sufficiency(record)
        record['readable_source_baseline_eligible'] = readable_baseline_eligible(record)
    groups = collections.defaultdict(list)
    for record in records:
        if record['hold_reasons'] or 'AI' not in record:
            continue
        method = {k: record['bindings'][k] for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')}
        key = (digest(record['human_identity']), record['phase'], record['stratum'], record['source_tier'], digest(method))
        groups[key].append(record)
    comparisons = []
    for group in groups.values():
        first = group[0]
        comparisons.append({'human_identity': first['human_identity'], 'phase': first['phase'], 'stratum': first['stratum'],
                            'source_tier': first['source_tier'],
                            'method_hashes': {k: first['bindings'][k] for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')},
                            'interpretation': 'reproducibility, not accuracy or gold standard; declaration does not prove participant-wide independence',
                            'item_bindings': [{'article_id': r['article_id'], 'bindings': r['bindings'], 'reference': r['reference']} for r in group],
                            'baseline_vs_AI' if first['phase'] == 'baseline' else 'assisted_vs_AI_descriptive': {
                                stage: metrics([(set(r['human_labels']), set(r['AI'][stage]['labels'])) for r in group], first['_vocabulary'])
                                for stage in ('A', 'B')}})
    readable_groups = collections.defaultdict(list)
    for record in records:
        if record['readable_source_baseline_eligible']:
            method = {k: record['bindings'][k] for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')}
            key = (digest(record['human_identity']), record['source_tier'], digest(method))
            readable_groups[key].append(record)
    readable_comparisons = []
    for group in readable_groups.values():
        first = group[0]
        readable_comparisons.append({
            'human_identity': first['human_identity'], 'phase': 'baseline',
            'comparison_scope': 'readable_source_baseline_aligned_no_declared_prior_exposure',
            'source_tier': first['source_tier'],
            'method_hashes': {k: first['bindings'][k] for k in ('vocabulary_hash', 'protocol_hash', 'codebook_hash')},
            'interpretation': 'Supplementary same-evidence baseline reproducibility retaining sufficiency disagreements; not scientific adequacy, accuracy, gold standard or proof of blinding.',
            'item_bindings': [{'article_id': r['article_id'], 'bindings': r['bindings'], 'reference': r['reference']} for r in group],
            'baseline_vs_AI': {stage: metrics([(set(r['human_labels']), set(r['AI'][stage]['labels'])) for r in group], first['_vocabulary'])
                               for stage in ('A', 'B')},
            'abstention_breakdown': {
                'n': len(group),
                'human_insufficient_source_n': sum(r['source_sufficiency']['human_insufficient_source'] for r in group),
                'AI_insufficient_source_n': {stage: sum(r['source_sufficiency']['AI_insufficient_source'][stage] for r in group) for stage in ('A', 'B')},
                'any_insufficient_source_n': sum(r['source_sufficiency']['human_insufficient_source'] or any(r['source_sufficiency']['AI_insufficient_source'].values()) for r in group),
                'all_three_insufficient_source_n': sum(r['source_sufficiency']['human_insufficient_source'] and all(r['source_sufficiency']['AI_insufficient_source'].values()) for r in group)}})
    for record in records:
        record.pop('_vocabulary', None)
    eligible = [r for r in records if r['comparison_eligible'] and not r['hold_reasons']]
    return {'schema_version': 1, 'artifact_type': 'private_offline_human_AI_comparison',
            'created_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            'inputs': inputs, 'read_only_originals_preserved': True, 'hosted_actions_performed': False,
            'interpretation': ['No human or AI rating is treated as ground truth or an accuracy estimate.',
                               'Eligible baseline means source-aligned, current-as-snapshot, no declared prior canonical/AI exposure; not proof of participant-wide blinding.',
                               'Source alignment and inspected coverage are participant declarations, not independent proof of reading or extraction completeness.',
                               'Each actual human identity is separate. Local names are self-identified, never Auth IDs.',
                               'Full vocabulary binary kappa includes negatives, with explicit denominators; undefined kappa is null.',
                               'Exact sets use affirmative canonical terms only; support quality, candidates, role/finding and omissions require adjudication.',
                               'Assisted/exposed/external/stale/local-unconfirmed comparisons are descriptive, never independent IRR.',
                               'No pooling of source tiers or method versions. Repeated versions/phases are not independent observations.',
                               'An empty assessment is not substantive tagging. Source-limited strata are excluded from primary comparisons.'],
            'comparison_scope': {
                'historical_eligible_baseline': 'Existing eligibility excludes physical limited tiers OR an insufficient_source judgment by the human, A or B; all historical strata and metrics are retained unchanged.',
                'readable_source_baseline': 'Additional private-owner baseline cohort: authorized exact packet text, readable tier, current snapshot, unexposed, no holds or other exclusion reasons; retains sufficiency disagreements. Tier alone is not scientific adequacy or accuracy.'},
            'readable_source_baseline_comparisons': readable_comparisons,
            'summary': {'human_records_n': len(records), 'eligible_baseline_n': len(eligible),
                        'distinct_eligible_human_identities_n': len({digest(r['human_identity']) for r in eligible}),
                        'structural_holds_n': sum(bool(r['hold_reasons']) for r in records),
                        'strata_counts': dict(collections.Counter(r['stratum'] for r in records)),
                        'no_human_data': not records,
                        'readable_source_baseline_n': sum(r['readable_source_baseline_eligible'] for r in records),
                        'distinct_readable_source_baseline_human_identities_n': len({digest(r['human_identity']) for r in records if r['readable_source_baseline_eligible']})},
            'local_invalid_or_stale_AI_artifacts': invalid_local or [], 'comparisons': comparisons, 'records': records}


def write_private(path, value, root=ROOT):
    original = pathlib.Path(path).expanduser().absolute()
    require(not original.is_symlink(), 'Output symlink is invalid')
    path = original.resolve()
    require(not path.is_relative_to((pathlib.Path(root) / 'dist').resolve()), 'Private report must stay outside dist')
    require(path.parent.is_dir(), 'Create an explicit private output directory first')
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    with os.fdopen(descriptor, 'w') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write('\n'); stream.flush(); os.fsync(stream.fileno())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, default=ROOT)
    parser.add_argument('--runtime', type=pathlib.Path)
    parser.add_argument('--legacy-baseline', type=pathlib.Path)
    parser.add_argument('--owner-export', type=pathlib.Path, action='append', default=[])
    parser.add_argument('--no-local', action='store_true', help='Do not read local bridge records')
    parser.add_argument('--out', type=pathlib.Path, help='Exclusive 0600 report; omitted prints counts only')
    args = parser.parse_args()
    records, inputs, invalid = [], [], []
    for path in args.owner_export:
        data, file_hash = read_json(path)
        records.extend(analyze_owner_export(data, str(path.resolve())))
        inputs.append({'path': str(path.resolve()), 'sha256': file_hash, 'type': 'private_owner_table_export'})
    runtime = args.runtime or args.root / 'evidence/dual-review'
    local = runtime / 'human'
    if not args.no_local and local.exists():
        baseline = read_json(args.legacy_baseline)[0] if args.legacy_baseline else None
        review = Review(args.root, runtime, integrity=True, legacy_baseline=baseline)
        local_records, invalid = analyze_local(review, local)
        # Source/method updates reopen local records, including a mid-report change.
        latest = Review(args.root, runtime, integrity=True, legacy_baseline=baseline)
        for record in local_records:
            if 'bindings' in record:
                try:
                    source = latest.source(record['article_id'])
                    require(record['bindings'] == {k: source[k] for k in BINDINGS}, 'Local source changed during report')
                except (KeyError, ValueError, OSError) as error:
                    record['hold_reasons'].append(str(error))
                    record['comparison_eligible'], record['stratum'] = False, 'structural_hold_no_metrics'
        records.extend(local_records)
        inputs.append({'path': str(local.resolve()), 'type': 'immutable_local_bridge_records', 'baseline_files_n': len(local_records)})
    result = report(records, inputs, invalid)
    if args.out: write_private(args.out, result, args.root)
    print(json.dumps(result['summary'], sort_keys=True))


if __name__ == '__main__':
    main()
