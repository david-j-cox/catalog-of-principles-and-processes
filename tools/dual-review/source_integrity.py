"""Read-time source holds. Continuity metadata is never primary verification."""
import hashlib
import json
import math
import pathlib
import re
import urllib.parse

VERIFIED = {'verified_abstract', 'full_text', 'ocr_text'}
SPACE = re.compile('[\\u0009-\\u000d\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+')


class SourceIntegrityError(ValueError):
    def __init__(self, article_id, reason):
        self.article_id, self.reason = article_id, reason
        super().__init__(f'Source integrity hold {article_id}: {reason}')


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'))


def fingerprint(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def clean(value):
    return SPACE.sub(' ', value).strip(' ') if isinstance(value, str) else ''


def requested_identity(article, metadata=None):
    """Parity-tested port of corpus/pubmed.mjs requestedIdentity; no retrieval."""
    values = {'doi': [], 'pmid': [], 'pmcid': []}
    invalid = False

    def add(kind, value):
        nonlocal invalid
        if value is None or value == '':
            return
        if kind == 'pmid' and type(value) in (int, float) and value > 0 and value <= 9007199254740991 and math.isfinite(value) and int(value) == value:
            value = str(int(value))
        text = clean(value)
        if kind == 'doi':
            text = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', text, flags=re.I)
            text = re.sub(r'^doi:\s*', '', text, flags=re.I)
            normalized = text.lower() if len(text) <= 2048 and re.fullmatch(r'10\.[0-9]{4,9}/[^\s"<>?#]+', text, flags=re.I) else None
        elif kind == 'pmid':
            normalized = text if re.fullmatch(r'[1-9][0-9]{0,9}', text) else None
        else:
            normalized = text.upper() if re.fullmatch(r'PMC[1-9][0-9]{0,9}', text, flags=re.I) else None
        if normalized is None:
            invalid = True
        else:
            values[kind].append(normalized)

    for item in (article, metadata if metadata is not None else article.get('metadata')):
        if not isinstance(item, dict):
            continue
        for kind in values:
            add(kind, item.get(kind))
        try:
            if not isinstance(item.get('url', ''), str):
                continue
            url = urllib.parse.urlsplit(item.get('url', ''))
            if url.scheme.lower() not in ('http', 'https'):
                continue
            if re.search(r'%(?![0-9a-f]{2})', url.path, flags=re.I):
                continue
            path = urllib.parse.unquote_to_bytes(url.path).decode('utf8')
            host = url.hostname
            if host in ('doi.org', 'dx.doi.org'):
                add('doi', path[1:])
            elif host == 'pubmed.ncbi.nlm.nih.gov':
                add('pmid', re.sub(r'^/|/$', '', path))
            elif host in ('pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov'):
                match = re.fullmatch(r'/(?:pmc/)?articles/([^/]+)/?', path, flags=re.I)
                if match:
                    add('pmcid', match[1])
                match = re.fullmatch(r'/pubmed/([^/]+)/?', path, flags=re.I)
                if match:
                    add('pmid', match[1])
        except (ValueError, TypeError, UnicodeError):
            pass
    return {'title': clean(article.get('title')), **{k: v[0] if v else None for k, v in values.items()},
            'invalid_identifiers': invalid, 'conflicting_identifiers': any(len(set(v)) > 1 for v in values.values())}


def verify_indexed_source(root, article_id, article, item, metadata=None, legacy_baseline=None):
    """Return verified bytes decoded as UTF8, or a specific non-mutating hold."""
    root = pathlib.Path(root).resolve()

    def check(ok, reason):
        if not ok:
            raise SourceIntegrityError(article_id, reason)

    def read(relative, reason):
        check(isinstance(relative, str) and bool(relative), reason)
        file = (root / relative).resolve()
        check(file.is_relative_to(root), 'path_outside_repository')
        try:
            return file.read_bytes()
        except OSError:
            raise SourceIntegrityError(article_id, reason)

    raw = read(item.get('text'), 'indexed_file_missing_or_unreadable')
    check(isinstance(item.get('sha256'), str) and re.fullmatch('[0-9a-f]{64}', item['sha256']), 'missing_or_invalid_index_sha256')
    check(hashlib.sha256(raw).hexdigest() == item['sha256'], 'indexed_file_sha256_mismatch')
    try:
        text = raw.decode('utf8')
    except UnicodeError:
        raise SourceIntegrityError(article_id, 'indexed_file_not_utf8')
    identity = requested_identity(article, metadata)
    if 'identity_hash' in item:
        check(item['identity_hash'] == fingerprint(identity), 'current_identity_hash_mismatch')
    if item.get('acquisition_receipt'):
        try:
            receipt = json.loads(read(item['acquisition_receipt'], 'acquisition_receipt_missing_or_unreadable'))
        except (ValueError, TypeError) as error:
            if isinstance(error, SourceIntegrityError):
                raise
            raise SourceIntegrityError(article_id, 'acquisition_receipt_invalid_json')
        check(isinstance(receipt, dict) and receipt.get('uuid') == article_id, 'acquisition_receipt_uuid_mismatch')
        check(not identity['invalid_identifiers'] and not identity['conflicting_identifiers'], 'current_identity_invalid_or_conflicting')
        check(receipt.get('requested_identity') == identity, 'current_identity_differs_from_acquisition')
        check(receipt.get('new_index_entry') == item and receipt.get('promotion_prepared') is True, 'index_differs_from_acquisition_receipt')
        # Original v1 receipts predate optional providers; acquire.mjs already
        # explicitly interprets an absent provider as PubMed. Preserve those bytes.
        check(receipt.get('provider', 'pubmed') == item.get('source'), 'acquisition_provider_mismatch')
        check(isinstance(receipt.get('evidence'), dict), 'acquisition_sources_invalid')
        sources = receipt['evidence'].get('sources', [])
        check(isinstance(sources, list), 'acquisition_sources_invalid')
        matched = [s for s in sources if isinstance(s, dict) and s.get('evidence_basis') == item.get('tier') and s.get('content_hash') == item['sha256']
                   and isinstance(s.get('identity'), dict) and s['identity'].get('verified') is True and not s.get('truncated')]
        check(any(s.get('text') == text and s.get('url') == item.get('source_url') and hashlib.sha256(s['text'].encode()).hexdigest() == item['sha256'] for s in matched), 'verified_acquisition_source_mismatch')
    elif item.get('tier') in VERIFIED and legacy_baseline is not None:
        check(isinstance(legacy_baseline, dict) and legacy_baseline.get('purpose') == 'legacy_continuity_not_primary_verification' and legacy_baseline.get('schema_version') == 1, 'legacy_continuity_baseline_invalid')
        bound = legacy_baseline.get('entries', {}).get(article_id)
        check(isinstance(bound, dict), 'legacy_continuity_binding_missing')
        check(bound.get('index_hash') == fingerprint(item) and bound.get('file_sha256') == item['sha256'], 'legacy_source_differs_from_continuity_baseline')
        check(bound.get('requested_identity') == identity, 'legacy_identity_differs_from_continuity_baseline')
    return text.replace('\r\n', '\n').replace('\r', '\n')


def prepare_legacy_baseline(root, records, index, metadata):
    entries = {}
    for article_id, article in records.items():
        item = index.get(article_id, {})
        if item.get('tier') not in VERIFIED or item.get('acquisition_receipt'):
            continue
        verify_indexed_source(root, article_id, article, item, metadata.get(article_id, {}))
        entries[article_id] = {'index_hash': fingerprint(item), 'file_sha256': item['sha256'],
                               'requested_identity': requested_identity(article, metadata.get(article_id, {}))}
    return {'schema_version': 1, 'purpose': 'legacy_continuity_not_primary_verification', 'entries': entries}
