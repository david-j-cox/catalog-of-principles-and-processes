#!/usr/bin/env python3
"""Evidence acquisition for the full-coverage coding run.

Every included record ends with an evidence tier so the coder knows what it is
looking at:
  full_text          identity-verified machine-readable article body
  ocr_text           identity-verified body recovered by OCR from a local scan
  verified_abstract  abstract from an identity-matched primary record (PubMed,
                     Crossref, OpenAlex, PMC) - the stored abstract, if any, agreed
  stored_abstract    only the unverified catalog abstract
  title_only         nothing beyond the citation

Only routes the source policies permit for automated use are implemented:
NCBI E-utilities (author manuscripts and OA articles return a body; everything
else returns metadata, which is logged as such), OpenAlex and Crossref metadata,
repository-hosted OA PDFs, and the author's own PDF library. The PMC web site is
never crawled. Nothing under evidence/text or evidence/raw is committed.

Layout (evidence/):
  ids.json            {uuid: {idx, doi, pmcid, pmid}}
  index.json          {uuid: {tier, source, identity, text, sha256, chars, at}}
  attempts.jsonl      append-only receipt of every retrieval attempt
  library-wanted.tsv  online-only library files whose name matches a record
  text/<uuid>.txt     evidence text (ignored by git)
  raw/<uuid>.*        raw responses/PDFs (ignored by git)

Usage: python3 .validation/evidence.py <stage> [--limit N] [--library DIR]
  stages: ids | pmc | local | meta | oa | report | all
All stages are resumable: a record with a result at or above the stage's tier is skipped.
"""
import hashlib, json, os, re, subprocess, sys, tempfile, time, datetime
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EV = os.path.join(ROOT, 'evidence')
IDS = os.path.join(EV, 'ids.json')
INDEX = os.path.join(EV, 'index.json')
ATTEMPTS = os.path.join(EV, 'attempts.jsonl')
WANTED = os.path.join(EV, 'library-wanted.tsv')
EMAIL = 'cox.david.j@gmail.com'
UA = f'behavioral-process-catalog/0.2 (mailto:{EMAIL})'
TIER_RANK = {'title_only': 0, 'stored_abstract': 1, 'verified_abstract': 2, 'ocr_text': 3, 'full_text': 4}
MIN_BODY_CHARS = 5000     # below this a "body" is a stub, not an article
MIN_ABSTRACT_CHARS = 200
_last = {}                # host -> last request time
PACE = {'eutils.ncbi.nlm.nih.gov': 1.0, 'pmc.ncbi.nlm.nih.gov': 1.0, 'www.ebi.ac.uk': 0.5,
        'api.crossref.org': 0.25, 'api.openalex.org': 0.15}


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')


def sha(b):
    return hashlib.sha256(b).hexdigest()


def log_attempt(uuid, stage, target, status, **extra):
    rec = {'uuid': uuid, 'stage': stage, 'target': target, 'status': status, 'at': now()}
    rec.update(extra)
    with open(ATTEMPTS, 'a') as f:
        f.write(json.dumps(rec, ensure_ascii=True) + '\n')


def curl(url, timeout=60, max_bytes=25_000_000):
    """System curl because this Python has no CA chain. Returns (http_code, bytes)."""
    host = re.sub(r'^https?://([^/]+).*', r'\1', url)
    wait = PACE.get(host, 0.5) - (time.time() - _last.get(host, 0))
    if wait > 0:
        time.sleep(wait)
    fd, tmp = tempfile.mkstemp(dir=EV)
    os.close(fd)
    try:
        r = subprocess.run(['curl', '-sL', '-A', UA, '--max-time', str(timeout), '--max-filesize', str(max_bytes),
                            '-o', tmp, '-w', '%{http_code}', url], capture_output=True, text=True)
        _last[host] = time.time()
        code = int(r.stdout.strip() or 0)
        body = open(tmp, 'rb').read()
    finally:
        os.unlink(tmp)
    return code, body


def load(path, default):
    return json.load(open(path)) if os.path.exists(path) else default


def save(path, obj):
    tmp = path + '.tmp'
    json.dump(obj, open(tmp, 'w'), indent=1, ensure_ascii=True, sort_keys=True)
    os.replace(tmp, path)


def data():
    return json.load(open(os.path.join(ROOT, 'data.json')))


def norm_title(t):
    t = (t or '').lower()
    t = re.sub(r'<[^>]+>', ' ', t)
    t = re.sub(r'[^a-z0-9 ]+', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def doi_of(r):
    for s in (r.get('doi') or '', r.get('url') or ''):
        m = re.search(r'(10\.\d{4,9}/[^\s"<>]+)', s)
        if m:
            return m.group(1).rstrip('/.').lower()
    return None


def rank(index, uuid):
    return TIER_RANK.get(index.get(uuid, {}).get('tier'), -1)


def put(index, uuid, tier, source, identity, text, **extra):
    """Record evidence for a uuid if it beats what is already there."""
    if TIER_RANK[tier] <= rank(index, uuid):
        return False
    b = text.encode('utf-8')
    path = os.path.join(EV, 'text', uuid + '.txt')
    open(path, 'wb').write(b)
    entry = {'tier': tier, 'source': source, 'identity': identity, 'text': os.path.relpath(path, ROOT),
             'sha256': sha(b), 'chars': len(text), 'at': now()}
    entry.update(extra)
    index[uuid] = entry
    return True


# ----------------------------------------------------------------------------- ids
def stage_ids(args):
    d = data()
    ids = load(IDS, {})
    ft = load(os.path.join(ROOT, '.validation/fulltext_map.json'), {})
    for i, r in enumerate(d):
        if r.get('excluded'):
            continue
        e = ids.setdefault(r['id'], {'idx': i})
        e['idx'] = i
        e.setdefault('doi', doi_of(r))
        m = re.search(r'(PMC\d+)', r.get('url') or '')
        if m:
            e.setdefault('pmcid', m.group(1))
        if not e.get('pmcid') and ft.get(str(i), {}).get('pmcid'):
            e['pmcid'] = ft[str(i)]['pmcid']
    # NCBI ID converter: DOI -> PMCID/PMID and PMCID -> PMID, 180 per call
    todo = [e['doi'] for e in ids.values() if e.get('doi') and 'idconv' not in e]
    todo += [e['pmcid'] for e in ids.values() if e.get('pmcid') and not e.get('doi') and 'idconv' not in e]
    todo = sorted(set(todo))
    print(f'idconv: {len(todo)} identifiers to resolve', flush=True)
    by_doi = {e['doi']: e for e in ids.values() if e.get('doi')}
    by_pmc = {e['pmcid']: e for e in ids.values() if e.get('pmcid')}
    for k in range(0, len(todo), 180):
        chunk = todo[k:k + 180]
        url = ('https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?tool=catalog&email='
               + EMAIL.replace('@', '%40') + '&format=json&ids=' + ','.join(chunk))
        code, body = curl(url)
        try:
            recs = json.loads(body).get('records', [])
        except Exception:
            recs = []
            print(f'  idconv chunk {k}: http {code}, unparseable', flush=True)
        seen = {}
        for rec in recs:
            for key in (rec.get('doi', '').lower(), rec.get('pmcid')):
                if key:
                    seen[key] = rec
        for ident in chunk:
            e = by_doi.get(ident) or by_pmc.get(ident)
            if e is None:
                continue
            rec = seen.get(ident.lower()) or seen.get(ident)
            e['idconv'] = code
            if rec:
                if rec.get('pmcid'):
                    e['pmcid'] = rec['pmcid']
                if rec.get('pmid'):
                    e['pmid'] = rec['pmid']
        save(IDS, ids)
        print(f'  {min(k+180, len(todo))}/{len(todo)}', flush=True)
    n = len(ids)
    print(json.dumps({'records': n, 'doi': sum(1 for e in ids.values() if e.get('doi')),
                      'pmcid': sum(1 for e in ids.values() if e.get('pmcid')),
                      'pmid': sum(1 for e in ids.values() if e.get('pmid'))}))


# ----------------------------------------------------------------------------- pmc
def jats_text(xml_bytes):
    """(abstract, body, article_type) from a PMC efetch response; body '' when absent."""
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return '', '', None
    art = root.find('.//article')
    if art is None:
        return '', '', None
    def txt(el):
        parts = []
        for node in el.iter():
            if node.tag in ('p', 'title', 'td', 'th', 'label', 'caption'):
                s = ' '.join(t.strip() for t in node.itertext() if t.strip())
                if s:
                    parts.append(s)
        # de-duplicate nested captures while preserving order
        out, seen = [], set()
        for s in parts:
            if s not in seen:
                seen.add(s); out.append(s)
        return '\n'.join(out)
    abstract = ' '.join(t.strip() for a in art.findall('.//abstract') for t in a.itertext() if t.strip())
    body_el = art.find('.//body')
    body = txt(body_el) if body_el is not None else ''
    return abstract, body, art.get('article-type')


def stage_pmc(args):
    ids = load(IDS, {}); index = load(INDEX, {})
    d = data()
    todo = [(u, e) for u, e in ids.items() if e.get('pmcid') and rank(index, u) < TIER_RANK['full_text']
            and not e.get('pmc_checked')]
    # author manuscripts (non-SEAB DOIs) are the ones that actually return a body; do them first
    todo.sort(key=lambda ue: (0 if (ue[1].get('doi') or '').startswith(('10.1016', '10.1037')) else 1, ue[1]['idx']))
    if args.limit:
        todo = todo[:args.limit]
    print(f'pmc efetch: {len(todo)} records', flush=True)
    for n, (u, e) in enumerate(todo, 1):
        pmc = e['pmcid']
        url = (f'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id={pmc[3:]}'
               f'&tool=catalog&email={EMAIL.replace("@", "%40")}')
        code, body = curl(url)
        if code != 200 or not body:
            log_attempt(u, 'pmc', url, f'http {code}')
            if code in (429, 500, 502, 503):
                time.sleep(5)
            continue
        abstract, text, atype = jats_text(body)
        r = d[e['idx']]
        title_ok = norm_title(r['title'])[:50] and norm_title(r['title'])[:50] in norm_title(body.decode('utf-8', 'ignore'))
        if len(text) >= MIN_BODY_CHARS and title_ok:
            open(os.path.join(EV, 'raw', u + '.pmc.xml'), 'wb').write(body)
            put(index, u, 'full_text', f'pmc:{pmc}', 'pmcid+title', (abstract + '\n\n' + text).strip(),
                article_type=atype)
            log_attempt(u, 'pmc', url, 'body', chars=len(text))
        elif abstract and len(abstract) >= MIN_ABSTRACT_CHARS and title_ok:
            put(index, u, 'verified_abstract', f'pmc:{pmc}', 'pmcid+title', abstract)
            log_attempt(u, 'pmc', url, 'metadata-only', abstract_chars=len(abstract))
        else:
            log_attempt(u, 'pmc', url, 'metadata-only' if title_ok else 'title-mismatch', body_chars=len(text))
        e['pmc_checked'] = now()
        if n % 25 == 0:
            save(IDS, ids); save(INDEX, index)
            print(f'  {n}/{len(todo)}', flush=True)
    save(IDS, ids); save(INDEX, index)


# ----------------------------------------------------------------------------- local library
def pdf_text(path, first_pages=None):
    cmd = ['pdftotext', '-q']
    if first_pages:
        cmd += ['-l', str(first_pages)]
    cmd += [path, '-']
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=180, errors='ignore').stdout
    except Exception:
        return ''


def stage_local(args):
    ids = load(IDS, {}); index = load(INDEX, {}); d = data()
    lib = os.path.expanduser(args.library)
    by_doi = {e['doi']: u for u, e in ids.items() if e.get('doi')}
    by_title = {}
    for u, e in ids.items():
        t = norm_title(d[e['idx']]['title'])
        if len(t) >= 20:
            by_title.setdefault(t[:60], []).append(u)
    files = subprocess.run(['find', lib, '-iname', '*.pdf'], capture_output=True, text=True).stdout.split('\n')
    files = [f for f in files if f]
    print(f'local: {len(files)} PDFs under {lib}', flush=True)
    wanted = {}
    matched = 0
    for n, f in enumerate(files, 1):
        size = os.path.getsize(f)
        base = os.path.basename(f)[:-4]
        # filename shapes: "(2000) Title, Authors" and "J Exper Analysis Behavior - 2025 - Author - Title"
        m = re.match(r'\((\d{4})\)\s*(.+?),\s*[^,]+$', base) or re.match(r'.* - (\d{4}) - [^-]+ - (.+)$', base)
        fn_year, fn_title = (int(m.group(1)), norm_title(m.group(2))) if m else (None, norm_title(base))
        if size == 0:
            # Dropbox online-only placeholder: can only match by name, and only ask for it
            for u in by_title.get(fn_title[:60], []):
                if fn_year is None or abs((d[ids[u]['idx']].get('year') or 0) - fn_year) <= 1:
                    wanted[f] = u
            continue
        head = pdf_text(f, 2)
        m = re.search(r'(10\.\d{4,9}/[^\s"<>]+)', head)
        u = None; identity = None
        if m and m.group(1).rstrip('/.').lower() in by_doi:
            u, identity = by_doi[m.group(1).rstrip('/.').lower()], 'doi-in-text'
        if u is None:
            h = norm_title(head)
            for key, us in ((fn_title[:60], by_title.get(fn_title[:60], [])),):
                for cand in us:
                    r = d[ids[cand]['idx']]
                    if norm_title(r['title'])[:50] in h and (fn_year is None or abs((r.get('year') or 0) - fn_year) <= 1):
                        u, identity = cand, 'filename-title+first-page-title'
        if u is None:
            continue
        if rank(index, u) >= TIER_RANK['ocr_text']:
            continue
        text = pdf_text(f)
        tier = 'full_text'
        if len(text.strip()) < MIN_BODY_CHARS:
            out = os.path.join(EV, 'raw', u + '.ocr.pdf')
            r = subprocess.run(['ocrmypdf', '--skip-text', '-q', f, out], capture_output=True, text=True)
            if r.returncode == 0:
                text = pdf_text(out); tier = 'ocr_text'
        if len(text.strip()) < MIN_BODY_CHARS:
            log_attempt(u, 'local', f, 'unreadable', chars=len(text))
            continue
        put(index, u, tier, 'library', identity, text, file=os.path.relpath(f, lib),
            file_sha256=sha(open(f, 'rb').read()))
        log_attempt(u, 'local', f, tier, chars=len(text))
        matched += 1
        if n % 100 == 0:
            save(INDEX, index)
            print(f'  {n}/{len(files)} scanned, {matched} matched', flush=True)
    save(INDEX, index)
    with open(WANTED, 'w') as w:
        w.write('uuid\tidx\tfile\n')
        for f, u in sorted(wanted.items(), key=lambda kv: kv[1]):
            if rank(index, u) < TIER_RANK['ocr_text']:
                w.write(f'{u}\t{ids[u]["idx"]}\t{os.path.relpath(f, lib)}\n')
    print(f'local: matched {matched} readable PDFs; {len(wanted)} online-only name matches written to {os.path.relpath(WANTED, ROOT)}')


# ----------------------------------------------------------------------------- metadata abstracts
def openalex_abstract(w):
    inv = w.get('abstract_inverted_index')
    if not inv:
        return ''
    pos = {}
    for word, idxs in inv.items():
        for i in idxs:
            pos[i] = word
    return ' '.join(pos[i] for i in sorted(pos))


def agree(a, b):
    A = set(norm_title(a).split()); B = set(norm_title(b).split())
    return len(A & B) / max(1, len(A | B)) if A and B else 0.0


def stage_meta(args):
    ids = load(IDS, {}); index = load(INDEX, {}); d = data()
    todo = [(u, e) for u, e in ids.items() if rank(index, u) < TIER_RANK['verified_abstract'] and not e.get('meta_checked')]
    todo.sort(key=lambda ue: ue[1]['idx'])
    if args.limit:
        todo = todo[:args.limit]
    print(f'meta: {len(todo)} records', flush=True)
    for n, (u, e) in enumerate(todo, 1):
        r = d[e['idx']]
        stored = r.get('abstract') or ''
        found = []   # (source, abstract); primary index first, then aggregators
        if e.get('pmid'):
            url = (f'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id={e["pmid"]}'
                   f'&retmode=xml&tool=catalog&email={EMAIL.replace("@", "%40")}')
            code, body = curl(url)
            if code == 200:
                try:
                    root = ET.fromstring(body)
                    t = ''.join(root.find('.//ArticleTitle').itertext()) if root.find('.//ArticleTitle') is not None else ''
                    a = ' '.join(' '.join(x.itertext()) for x in root.findall('.//AbstractText'))
                    if agree(t, r['title']) >= 0.6 and len(a) >= MIN_ABSTRACT_CHARS:
                        found.append(('pubmed', a))
                    elif agree(t, r['title']) < 0.6:
                        log_attempt(u, 'meta', 'pubmed', 'title-mismatch', their=t[:80])
                except Exception:
                    log_attempt(u, 'meta', 'pubmed', 'unparseable')
            else:
                log_attempt(u, 'meta', 'pubmed', f'http {code}')
        if e.get('doi'):
            code, body = curl(f'https://api.openalex.org/works/https://doi.org/{e["doi"]}?mailto={EMAIL}')
            if code == 200:
                try:
                    w = json.loads(body)
                    e['openalex'] = w.get('id')
                    if w.get('ids', {}).get('pmid') and not e.get('pmid'):
                        e['pmid'] = w['ids']['pmid'].rsplit('/', 1)[-1]
                    if w.get('ids', {}).get('pmcid') and not e.get('pmcid'):
                        e['pmcid'] = w['ids']['pmcid'].rsplit('/', 1)[-1].upper()
                    loc = w.get('best_oa_location') or {}
                    if loc.get('pdf_url') and (loc.get('source') or {}).get('type') == 'repository':
                        e['oa_pdf'] = loc['pdf_url']
                    if agree(w.get('title') or w.get('display_name') or '', r['title']) >= 0.6:
                        a = openalex_abstract(w)
                        if len(a) >= MIN_ABSTRACT_CHARS and not found:
                            found.append(('openalex', a))
                    else:
                        log_attempt(u, 'meta', 'openalex', 'title-mismatch', their=(w.get('title') or '')[:80])
                except Exception:
                    log_attempt(u, 'meta', 'openalex', 'unparseable')
            else:
                log_attempt(u, 'meta', 'openalex', f'http {code}')
            if not found:
                code, body = curl(f'https://api.crossref.org/works/{e["doi"]}?mailto={EMAIL}')
                if code == 200:
                    try:
                        w = json.loads(body)['message']
                        t = (w.get('title') or [''])[0]
                        a = re.sub(r'<[^>]+>', ' ', w.get('abstract') or '')
                        a = re.sub(r'\s+', ' ', a).strip()
                        if agree(t, r['title']) >= 0.6 and len(a) >= MIN_ABSTRACT_CHARS:
                            found.append(('crossref', a))
                    except Exception:
                        log_attempt(u, 'meta', 'crossref', 'unparseable')
                else:
                    log_attempt(u, 'meta', 'crossref', f'http {code}')
        if found:
            src, a = found[0]
            same = agree(a, stored) if stored else None
            # An aggregator's "abstract" for an old paper is often its first paragraph. When it
            # disagrees with a stored abstract, give the coder both rather than dropping either.
            text = a if same is None or same >= 0.5 or src == 'pubmed' else \
                f'[Catalog abstract, unverified]\n{stored}\n\n[{src} abstract, identity-matched by DOI and title]\n{a}'
            put(index, u, 'verified_abstract', src, 'doi/pmid+title', text, stored_agreement=same)
            log_attempt(u, 'meta', src, 'abstract', chars=len(a), stored_agreement=same)
        elif stored:
            put(index, u, 'stored_abstract', 'catalog', 'none', stored)
            log_attempt(u, 'meta', 'all', 'no-primary-abstract')
        else:
            put(index, u, 'title_only', 'catalog', 'none', r['title'])
            log_attempt(u, 'meta', 'all', 'nothing')
        e['meta_checked'] = now()
        if n % 50 == 0:
            save(IDS, ids); save(INDEX, index)
            print(f'  {n}/{len(todo)}', flush=True)
    save(IDS, ids); save(INDEX, index)


# ----------------------------------------------------------------------------- repository OA PDFs
def stage_oa(args):
    ids = load(IDS, {}); index = load(INDEX, {}); d = data()
    todo = [(u, e) for u, e in ids.items() if e.get('oa_pdf') and rank(index, u) < TIER_RANK['ocr_text'] and not e.get('oa_checked')]
    if args.limit:
        todo = todo[:args.limit]
    print(f'oa: {len(todo)} repository PDFs', flush=True)
    for n, (u, e) in enumerate(todo, 1):
        code, body = curl(e['oa_pdf'], timeout=120)
        e['oa_checked'] = now()
        if code != 200 or not body.startswith(b'%PDF'):
            log_attempt(u, 'oa', e['oa_pdf'], f'http {code}' if code != 200 else 'not-pdf')
            continue
        raw = os.path.join(EV, 'raw', u + '.oa.pdf')
        open(raw, 'wb').write(body)
        text = pdf_text(raw)
        r = d[e['idx']]
        ok = (e.get('doi') and e['doi'] in text.lower()) or norm_title(r['title'])[:50] in norm_title(text[:6000])
        if ok and len(text.strip()) >= MIN_BODY_CHARS:
            put(index, u, 'full_text', 'repository', 'doi-or-title-in-text', text, url=e['oa_pdf'], file_sha256=sha(body))
            log_attempt(u, 'oa', e['oa_pdf'], 'full_text', chars=len(text))
        else:
            log_attempt(u, 'oa', e['oa_pdf'], 'identity-or-length-failed', chars=len(text))
        if n % 25 == 0:
            save(IDS, ids); save(INDEX, index)
    save(IDS, ids); save(INDEX, index)


# ----------------------------------------------------------------------------- dropbox
def stage_dropbox(args):
    """Download the online-only library files named in library-wanted.tsv through the
    Dropbox API, extract their text, and delete the PDF. Token from DROPBOX_TOKEN or
    .dev.vars; it is never logged. Root defaults to /Articles."""
    import csv
    token = os.environ.get('DROPBOX_TOKEN')
    if not token and os.path.exists(os.path.join(ROOT, '.dev.vars')):
        for line in open(os.path.join(ROOT, '.dev.vars')):
            if line.startswith('DROPBOX_TOKEN='):
                token = line.split('=', 1)[1].strip().strip('"\'')
    if not token:
        sys.exit('DROPBOX_TOKEN is not set (export it, or add DROPBOX_TOKEN=... to .dev.vars)')
    ids = load(IDS, {}); index = load(INDEX, {}); d = data()
    rows = list(csv.DictReader(open(WANTED), delimiter='\t'))
    rows = [r for r in rows if rank(index, r['uuid']) < TIER_RANK['ocr_text']]
    if args.limit:
        rows = rows[:args.limit]
    print(f'dropbox: {len(rows)} files to fetch', flush=True)
    ok = 0
    for n, row in enumerate(rows, 1):
        u = row['uuid']; rec = d[ids[u]['idx']]
        path = args.dropbox_root.rstrip('/') + '/' + row['file']
        raw = os.path.join(EV, 'raw', u + '.dropbox.pdf')
        arg = json.dumps({'path': path}, ensure_ascii=True)
        r = subprocess.run(['curl', '-s', '--max-time', '180', '-o', raw, '-w', '%{http_code}',
                            '-H', 'Authorization: Bearer ' + token, '-H', 'Dropbox-API-Arg: ' + arg,
                            'https://content.dropboxapi.com/2/files/download'], capture_output=True, text=True)
        code = r.stdout.strip()
        if code != '200' or not os.path.exists(raw) or open(raw, 'rb').read(5) != b'%PDF-':
            note = open(raw, 'r', errors='ignore').read(600) if os.path.exists(raw) else ''
            log_attempt(u, 'dropbox', path, f'http {code}', note=note)
            if n == 1:
                print(f'first failure: http {code}\n  path: {path}\n  response: {note}', flush=True)
            if os.path.exists(raw):
                os.unlink(raw)
            if code == '401':
                sys.exit('token rejected or expired (401); generate a new one')
            if code == '429':
                time.sleep(10)
            continue
        text = pdf_text(raw); tier = 'full_text'
        if len(text.strip()) < MIN_BODY_CHARS:
            out = raw[:-4] + '.ocr.pdf'
            rr = subprocess.run(['ocrmypdf', '--skip-text', '-q', raw, out], capture_output=True, text=True)
            if rr.returncode == 0:
                text = pdf_text(out); tier = 'ocr_text'
                os.unlink(out)
        head = norm_title(text[:6000])
        ident = None
        if ids[u].get('doi') and ids[u]['doi'] in text.lower():
            ident = 'doi-in-text'
        elif norm_title(rec['title'])[:50] in head:
            ident = 'filename-title+first-page-title'
        file_hash = sha(open(raw, 'rb').read())
        os.unlink(raw)
        if ident and len(text.strip()) >= MIN_BODY_CHARS:
            put(index, u, tier, 'library-dropbox', ident, text, file=row['file'], file_sha256=file_hash)
            log_attempt(u, 'dropbox', path, tier, chars=len(text), file_sha256=file_hash)
            ok += 1
        else:
            log_attempt(u, 'dropbox', path, 'identity-or-length-failed', chars=len(text), file_sha256=file_hash)
        if n % 25 == 0:
            save(INDEX, index)
            print(f'  {n}/{len(rows)}, {ok} added', flush=True)
        time.sleep(0.3)
    save(INDEX, index)
    print(f'dropbox: {ok} records promoted to full text; PDFs deleted, text under evidence/text/')


# ----------------------------------------------------------------------------- report
def stage_report(args):
    ids = load(IDS, {}); index = load(INDEX, {}); d = data()
    from collections import Counter
    c = Counter()
    for u, e in ids.items():
        r = d[e['idx']]
        tier = index.get(u, {}).get('tier') or ('stored_abstract' if r.get('abstract') else 'title_only')
        c[(r['journal'], tier)] += 1
    tiers = ['full_text', 'ocr_text', 'verified_abstract', 'stored_abstract', 'title_only']
    js = sorted(set(j for j, _ in c))
    print('journal'.ljust(10) + ''.join(t.rjust(19) for t in tiers) + 'total'.rjust(8))
    for j in js:
        row = [c[(j, t)] for t in tiers]
        print(j.ljust(10) + ''.join(str(x).rjust(19) for x in row) + str(sum(row)).rjust(8))
    tot = [sum(c[(j, t)] for j in js) for t in tiers]
    print('all'.ljust(10) + ''.join(str(x).rjust(19) for x in tot) + str(sum(tot)).rjust(8))


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('stage', choices=['ids', 'pmc', 'local', 'meta', 'oa', 'dropbox', 'report', 'all'])
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--library', default='~/Dropbox/Articles')
    ap.add_argument('--dropbox-root', default='/Articles', help='Dropbox path of the Articles folder')
    a = ap.parse_args()
    stages = ['ids', 'pmc', 'local', 'meta', 'oa', 'report'] if a.stage == 'all' else [a.stage]
    for s in stages:
        globals()['stage_' + s](a)
