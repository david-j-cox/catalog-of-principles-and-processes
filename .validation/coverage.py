#!/usr/bin/env python3
"""Ledger, batch packets and import for the full-coverage coding run.

The ledger is the JSONL under reports/: a record has a first pass when a line for its
idx exists in reports/ai_first_pass/batch_*.jsonl (or it carries a legacy AI review in
data.json), and an audit when a line exists in reports/ai_first_pass_audit/audit_*.jsonl.
Nothing else is authoritative, so any session can stop at any point and the next one
resumes from the files.

  python3 .validation/coverage.py state
  python3 .validation/coverage.py batch --stage first --size 200 [--per-worker N] [--tier T]
  python3 .validation/coverage.py batch --stage audit --size 200
  python3 .validation/coverage.py import
"""
import argparse, glob, json, os, re, subprocess, sys, datetime
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FP_DIR = os.path.join(ROOT, 'reports/ai_first_pass')
AU_DIR = os.path.join(ROOT, 'reports/ai_first_pass_audit')
PACKETS = os.path.join(ROOT, 'evidence/packets')
APPLIED = os.path.join(ROOT, 'reports/applied.json')
RETRACTED = os.path.join(ROOT, 'reports/retracted.json')   # {idx: {reason, files}}: rows in those files are void
TIERS = ['full_text', 'ocr_text', 'verified_abstract', 'stored_abstract', 'title_only']
MAX_TEXT = 80000          # chars of evidence per record in a packet
INFLIGHT_HOURS = 12       # packets older than this with no rows landed are treated as abandoned
PER_WORKER = {'full_text': 10, 'ocr_text': 10, 'verified_abstract': 40, 'stored_abstract': 40, 'title_only': 60}


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')


def jload(p, default=None):
    return json.load(open(p)) if os.path.exists(p) else default


def rows(pattern):
    out = {}
    retracted = jload(RETRACTED, {})
    for path in sorted(glob.glob(pattern)):
        for ln, line in enumerate(open(path), 1):
            if line.strip():
                try:
                    r = json.loads(line)
                except json.JSONDecodeError:
                    print(f'WARNING: bad JSON at {os.path.relpath(path, ROOT)}:{ln}', file=sys.stderr)
                    continue
                r['_file'] = os.path.relpath(path, ROOT)
                if r['_file'] in retracted.get(str(r['idx']), {}).get('files', []):
                    continue               # evidence was wrong; the row is void
                out[r['idx']] = r          # later files win; duplicates are reported by `state`
    return out


def rows_by_uuid(pattern):
    """Return every non-retracted report row keyed by durable article identity."""
    out = {}
    retracted = jload(RETRACTED, {})
    for path in sorted(glob.glob(pattern)):
        rel = os.path.relpath(path, ROOT)
        for line in open(path):
            if not line.strip():
                continue
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue
            if rel in retracted.get(str(r.get('idx')), {}).get('files', []):
                continue
            if r.get('uuid'):
                r['_file'] = rel
                out[r['uuid']] = r
    return out


class Ledger:
    def __init__(self):
        self.data = json.load(open(os.path.join(ROOT, 'data.json')))
        self.ids = jload(os.path.join(ROOT, 'evidence/ids.json'), {})
        self.index = jload(os.path.join(ROOT, 'evidence/index.json'), {})
        self.first = rows(os.path.join(FP_DIR, 'batch_*.jsonl'))
        self.audit = rows(os.path.join(AU_DIR, 'audit_*.jsonl'))
        # idx is a location in today's data.json, not a durable article identity.  Weekly
        # ingestion may append, remove, or reorder rows, so coverage is credited by UUID.
        self.by_uuid = {r['id']: i for i, r in enumerate(self.data)}
        self.first_by_uuid = rows_by_uuid(os.path.join(FP_DIR, 'batch_*.jsonl'))
        self.audit_by_uuid = rows_by_uuid(os.path.join(AU_DIR, 'audit_*.jsonl'))
        self.kinds = json.load(open(os.path.join(ROOT, '.validation/label_kinds.json')))['kinds']

    def included(self):
        # Review article-kind exclusions as part of first-pass coverage.  Only ingestion
        # duplicates and journal front matter are not articles in the rolling denominator.
        return [i for i, r in enumerate(self.data)
                if r.get('excluded') not in ('duplicate', 'front-matter')]

    def tier(self, i):
        r = self.data[i]
        e = self.index.get(r['id'])
        if e:
            return e['tier']
        return 'stored_abstract' if (r.get('abstract') or '').strip() else 'title_only'

    def evidence_text(self, i):
        r = self.data[i]
        e = self.index.get(r['id'])
        if e:
            t = open(os.path.join(ROOT, e['text'])).read()
        else:
            t = r.get('abstract') or ''
        if len(t) > MAX_TEXT:
            t = t[:MAX_TEXT] + f'\n[... truncated at {MAX_TEXT} chars of {len(t)}]'
        return t

    def has_first(self, i):
        uuid = self.data[i]['id']
        if uuid in self.first_by_uuid:
            return True
        # a retracted record's legacy flag in data.json came from the voided rows
        if str(i) in jload(RETRACTED, {}):
            return False
        return bool(self.data[i].get('ai-reviewed'))

    def has_audit(self, i):
        return self.data[i]['id'] in self.audit_by_uuid

    def stage_of(self, i):
        if self.has_audit(i):
            return 'audited'
        if self.has_first(i):
            return 'first_pass'
        return 'untouched'


# ----------------------------------------------------------------------------- state
def cmd_state(a):
    L = Ledger()
    inc = L.included()
    c = Counter((L.data[i]['journal'], L.tier(i), L.stage_of(i)) for i in inc)
    stages = ['untouched', 'first_pass', 'audited']
    print(f'canonical articles: {len(inc)}   first-pass UUIDs: {len(L.first_by_uuid)}   '
          f'audit UUIDs: {len(L.audit_by_uuid)}')
    print('journal    tier               ' + ''.join(s.rjust(12) for s in stages) + '   total')
    for j in sorted(set(L.data[i]['journal'] for i in inc)):
        for t in TIERS:
            row = [c[(j, t, s)] for s in stages]
            if sum(row):
                print(f'{j:10} {t:18} ' + ''.join(str(x).rjust(12) for x in row) + str(sum(row)).rjust(8))
    tot = [sum(v for (j, t, s), v in c.items() if s == st) for st in stages]
    print('all'.ljust(30) + ''.join(str(x).rjust(12) for x in tot) + str(sum(tot)).rjust(8))
    nh = sum(1 for i in inc if L.data[i].get('needs-human'))
    coded = sum(1 for i in inc if (L.data[i].get('processes') or L.data[i].get('principles')))
    print(f'\ncoded in data.json: {coded}   needs-human: {nh}   '
          f'unapplied report files: {len(unapplied()[0]) + len(unapplied()[1])}')
    # partial worker files are normal; report them so a resumed session knows
    for path in sorted(glob.glob(os.path.join(FP_DIR, 'batch_*_w*.jsonl')) + glob.glob(os.path.join(AU_DIR, 'audit_*_w*.jsonl'))):
        man = os.path.join(PACKETS, os.path.basename(path).rsplit('_w', 1)[0].replace('batch_', 'fp_').replace('audit_', 'au_'), 'manifest.json')
        m = jload(man)
        if m:
            w = os.path.basename(path).rsplit('_w', 1)[1][:-6]
            expected = len(m['workers'].get(w, []))
            got = sum(1 for l in open(path) if l.strip())
            if got < expected:
                print(f'partial: {os.path.relpath(path, ROOT)} {got}/{expected}')


# ----------------------------------------------------------------------------- packets
FRAME = """You are an editor in the Experimental Analysis of Behavior (EAB) tradition coding entries of
a behavioral-research catalog. Journals: JEAB, JEP:ALC (J. Exp. Psych: Animal Learning and
Cognition / Animal Behavior Processes), BP (Behavioural Processes). You know the canonical
behavioral processes and schedules.

THE CATALOG SEPARATES TWO THINGS. Tag both for every empirical article.

PROCESS - the pattern of behaviour-environment interaction the study ARRANGED, which
reliably produces a phenomenon. "What happens when I run this?" Schedules, shaping,
matching-to-sample, extinction.

PRINCIPLE - the fundamental component interacting within that process which predicts the
output. Usually known through its output rather than observed directly, the way gravity
is. Reinforcement, discrimination, stimulus control.

RULES THE VOCABULARY WAS BUILT ON. Apply them; do not work around them.
1. BREADTH. A label naming a paradigm rather than a specific relation is useless even
   when true - "Classical Conditioning" is like tagging a physics paper "Quantum
   Physics". Such labels have been removed. Never reach for the broad parent when a
   specific child fits, and never propose a paradigm-level label.
2. AN INPUT IS A MEASURE, NOT A PRINCIPLE. Anything you set, present, or read off the
   apparatus - a delay, a magnitude, a stimulus, a response requirement - is a measure of
   a known input that drives a principle within a process. The principle is the invisible
   thing doing the work, never the dial.
3. A METHOD IS A PROCESS, NOT A PRINCIPLE. Differential, alternative and noncontingent
   reinforcement are ways of APPLYING reinforcement. The principle is reinforcement.
4. TIME IS A STIMULUS DIMENSION. A timing study is discrimination or generalization with
   time as the input, exactly as another study uses a light or a tone. Tag it
   Discrimination (principle) + Temporal Stimulus (measure) + the procedure (process).
   The same holds for visual, auditory, olfactory, gustatory, tactile, interoceptive and
   spatial stimuli.
5. PREFER THE MEASURED RELATION TO AN INTERPRETATION OF IT. "Delay Discounting" names
   what was measured; "self-control" and "impulsivity" are readings laid over the same
   data, and are not in the vocabulary.
6. A PRINCIPLE EXPLAINS; A PHENOMENON NEEDS EXPLAINING. If many processes produce it and
   it would itself have to be accounted for by something more foundational, it is a
   phenomenon, not a principle. Behavioural momentum and response strength are phenomena
   for exactly this reason: reinforcement rate, magnitude and delay are invoked to
   explain them. Reinforcement and discrimination explain other things and are not
   themselves explained here - those are principles.

Use ONLY labels from the lists below, copied EXACTLY, each in its own field. An empty
field is correct when the article genuinely does not support one - do not pad. If the
article's process or principle is genuinely absent from the vocabulary, set
proposes_new_label=true and needs_human=true rather than forcing a poor fit; a proposal
must pass rule 1 at both ends: not a paradigm, and not a one-off that would fit one paper.
"""

EVIDENCE_RULES = """EVIDENCE. Each record below carries an evidence_tier and the evidence text itself. Use
ONLY what is in this packet. Do not fetch, search, or draw on memory of the paper; if the
packet does not support a label, the label is not supported.
  full_text / ocr_text   Code from the methods and results. OCR text may substitute digits
                         for operators ('=' as '5', '+' as '1', '-' as '2') and break words.
  verified_abstract      Abstract from an identity-matched primary record. Only explicit
                         operations and relations support a label. Where two abstracts are
                         shown, they were both retrieved for this DOI; read both.
  stored_abstract        Unverified catalog text. Code it, but cap confidence at 0.7 and
                         say in notes that the abstract is unverified.
  title_only             Do not assert labels as reviewed. You may propose labels from the
                         title with low confidence, but set needs_human=true, reviewed=false.

IS THIS AN EMPIRICAL ARTICLE? Decide FIRST. A review, theoretical piece, biographical or
memorial article, book review, commentary, editorial, or apparatus/method note that reports
no behavioral data ARRANGES NOTHING, so it has no process in this catalog's sense. Set
non_empirical to review / biographical / other, leave processes, principles and other_tags
EMPTY. Set non_empirical="no" for an empirical report and continue. An empirical paper
with a long introduction is still empirical.

SIMULATION STUDIES. A paper whose data come from simulated organisms, neural-network or
robot models, or computational agents rather than live subjects is NOT non-empirical on
that account. Set non_empirical="no", code the procedure the simulation arranged and the
principle it instantiates exactly as for live subjects, and add "Simulation" to other_tags.
A paper that only derives a model analytically, with no simulated or live behavior, is
still non-empirical ("other").

EQUATIONS (full_text / ocr_text only; otherwise "unknown"). equation_in_text is "present"
when the article displays a set-off model equation mapping independent variables to
behavior; name it briefly in equation_note. Inline statistics and fit diagnostics do not
count. "none" only when you read the full body.
"""

SCHEMA_FIRST = """OUTPUT. As soon as you finish EACH record, append exactly one line of JSON to the file named
at the top of this packet, using a Bash heredoc:
  cat >> <output file> <<'JSONEOF'
  {"idx": ..., ...}
  JSONEOF
One record per line, no blank lines, no markdown, no other output. Do this per record,
not at the end; a session can stop at any time and whatever is appended is kept.
Fields, all required:
  idx (integer, as given), uuid (string, as given), title (string, as given),
  evidence_tier (string, as given),
  non_empirical ("no" | "review" | "biographical" | "other"),
  processes (array of PROCESS labels), principles (array of PRINCIPLE labels),
  other_tags (array of PHENOMENON/MEASURE/MODEL labels),
  proposes_new_label (boolean), proposed_labels (array of strings, usually empty),
  reviewed (boolean), signoffs (0 or 1), needs_human (boolean),
  confidence (0-1), notes (string: the evidence for each label in one or two sentences),
  equation_in_text ("none" | "present" | "unknown"), equation_note (string).
reviewed=true and signoffs=1 only when non_empirical is decided from adequate evidence and
every label is supported by the text; otherwise reviewed=false, signoffs=0, needs_human=true.
needs_human=true also when confidence < 0.6 or you propose a new label.
"""

SCHEMA_AUDIT = """OUTPUT. As soon as you finish EACH record, append exactly one line of JSON to the file named
at the top of this packet, using a Bash heredoc:
  cat >> <output file> <<'JSONEOF'
  {"idx": ..., ...}
  JSONEOF
One record per line, no blank lines, no markdown, no other output. Do this per record,
not at the end.
Fields, all required:
  idx, uuid, title, evidence_tier (all as given),
  original_confidence (number, from the first pass), original_needs_human (boolean),
  audit_verdict ("accept" | "revise" | "needs_human"),
  revised_non_empirical ("no" | "review" | "biographical" | "other"),
  revised_processes, revised_principles, revised_other_tags (arrays; on "accept" repeat
  the first pass unchanged; on "revise" give the corrected full sets),
  reason (string: what the evidence shows and what, if anything, was wrong),
  audit_confidence (0-1).
"accept" means every first-pass label is supported by the evidence and nothing supported is
missing. "revise" when you can correct it from the evidence with confidence >= 0.7.
"needs_human" when the evidence cannot settle it, the first pass and your reading disagree
in a way the text does not resolve, a new label seems needed, or the tier is title_only.
You are auditing, not re-coding from scratch: name the specific label and the specific
evidence for every change.
"""


def vocab(kinds):
    by = defaultdict(list)
    for k, v in kinds.items():
        by[v].append(k)
    for v in by.values():
        v.sort()
    return (f"PROCESSES: {' | '.join(by['process'])}\n\n"
            f"PRINCIPLES: {' | '.join(by['principle'])}\n\n"
            f"PHENOMENA (goes in other_tags): {' | '.join(by['phenomenon'])}\n\n"
            f"MEASURES (goes in other_tags): {' | '.join(by['measure'])}\n\n"
            f"MODELS (goes in other_tags): {' | '.join(by['model'])}\n")


def record_block(L, i, first_row=None):
    r = L.data[i]
    hdr = (f"\n\n==================== RECORD idx={i} uuid={r['id']} ====================\n"
           f"title: {r['title']}\nauthors: {'; '.join(r.get('authors') or []) or '(missing)'}\n"
           f"year: {r.get('year')}   journal: {r['journal']}   volume: {r.get('volume')}   pages: {r.get('pages')}\n"
           f"evidence_tier: {L.tier(i)}   evidence_source: {L.index.get(r['id'], {}).get('source', 'catalog')}\n")
    if first_row is not None:
        fr = {k: first_row.get(k) for k in ('non_empirical', 'processes', 'principles', 'other_tags',
                                             'confidence', 'needs_human', 'notes', 'proposes_new_label')}
        hdr += f"FIRST PASS: {json.dumps(fr, ensure_ascii=True)}\n"
    return hdr + "--- evidence ---\n" + L.evidence_text(i) + "\n--- end evidence ---\n"


def legacy_first_row(L, i):
    r = L.data[i]
    return {'idx': i, 'non_empirical': r.get('excluded') or 'no', 'processes': r.get('processes') or [],
            'principles': r.get('principles') or [], 'other_tags': r.get('topics') or [],
            'confidence': None, 'needs_human': bool(r.get('needs-human')),
            'notes': '(legacy AI review; no first-pass line)', 'proposes_new_label': False}


def next_batch_number(prefix_dir, prefix):
    nums = [int(m.group(1)) for p in glob.glob(os.path.join(prefix_dir, prefix + '_*.jsonl'))
            for m in [re.match(prefix + r'_(\d+)', os.path.basename(p))] if m]
    nums += [int(m.group(1)) for p in glob.glob(os.path.join(PACKETS, ('fp' if prefix == 'batch' else 'au') + '_*'))
             for m in [re.match(r'(?:fp|au)_(\d+)', os.path.basename(p))] if m]
    return max(nums, default=0) + 1


def cmd_batch(a):
    raise SystemExit('Legacy packet execution retired 2026-11-14: prompts and full-text truncation '
                     'require recoding. Use tools/dual-review for independent A/B coding; '
                     'coverage.py state remains historical coverage only.')
    # Historical generator retained for reproducing old packets, not new dispatch.
    L = Ledger()
    inc = L.included()
    if a.stage == 'first':
        todo = [i for i in inc if not L.has_first(i)]
    else:
        # every first pass gets audited, including ones that excluded the record as
        # non-empirical: that decision removes it from the catalog and needs a second look
        todo = sorted(set(i for i in inc if L.has_first(i)) |
                      set(L.by_uuid[u] for u in L.first_by_uuid if u in L.by_uuid))
        todo = [i for i in todo if not L.has_audit(i)]
    # never re-assign a record already handed to a packet, even if its line has not landed
    # yet; a retraction dated after the packet reopens it, and --idx overrides explicitly.
    # Packets older than INFLIGHT_HOURS whose rows never landed were abandoned at a usage
    # limit, so their records re-enter the queue.
    if not a.idx:
        retracted = jload(RETRACTED, {})
        assigned = set()
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=INFLIGHT_HOURS)).isoformat(timespec='seconds')
        for man in glob.glob(os.path.join(PACKETS, ('fp' if a.stage == 'first' else 'au') + '_*', 'manifest.json')):
            m = jload(man, {})
            if m.get('created', '') < cutoff:
                continue
            worker_uuids = m.get('worker_uuids', {})
            for worker, g in m.get('workers', {}).items():
                identities = worker_uuids.get(worker)
                current = ([L.by_uuid[u] for u in identities if u in L.by_uuid]
                           if identities else g)
                for i in current:
                    r = retracted.get(str(i))
                    if not r or r['at'] < m.get('created', ''):
                        assigned.add(i)
        todo = [i for i in todo if i not in assigned]
    if a.tier:
        todo = [i for i in todo if L.tier(i) == a.tier]
    if a.journal:
        todo = [i for i in todo if L.data[i]['journal'] in a.journal.split(',')]
    if a.idx:
        want = {int(x) for x in a.idx.split(',')}
        todo = [i for i in todo if i in want]
    todo.sort(key=lambda i: (TIERS.index(L.tier(i)), i))
    todo = todo[:a.size]
    if not todo:
        print('nothing to do'); return
    n = next_batch_number(FP_DIR if a.stage == 'first' else AU_DIR, 'batch' if a.stage == 'first' else 'audit')
    bid = f"{'fp' if a.stage == 'first' else 'au'}_{n:03d}"
    out_dir = os.path.join(PACKETS, bid)
    os.makedirs(out_dir, exist_ok=True)
    # group by tier so a worker's per-record cost is predictable
    groups, cur, cur_tier = [], [], None
    for i in todo:
        t = L.tier(i)
        cap = a.per_worker or PER_WORKER[t]
        if cur and (t != cur_tier or len(cur) >= cap):
            groups.append(cur); cur = []
        cur.append(i); cur_tier = t
    if cur:
        groups.append(cur)
    manifest = {'batch': bid, 'stage': a.stage, 'created': now(),
                'workers': {}, 'worker_uuids': {}}
    head = FRAME + '\n' + vocab(L.kinds) + '\n' + EVIDENCE_RULES + '\n' + (SCHEMA_FIRST if a.stage == 'first' else SCHEMA_AUDIT)
    for w, g in enumerate(groups, 1):
        out_file = os.path.join(FP_DIR if a.stage == 'first' else AU_DIR,
                                f"{'batch' if a.stage == 'first' else 'audit'}_{n:03d}_w{w:02d}.jsonl")
        packet = os.path.join(out_dir, f'worker_{w:02d}.md')
        with open(packet, 'w') as f:
            f.write(f"# {'First-pass coding' if a.stage == 'first' else 'Audit'} packet {bid} worker {w:02d}\n\n"
                    f"OUTPUT FILE (append one JSON line per record, immediately after each record):\n"
                    f"  {out_file}\n"
                    f"Records in this packet: {len(g)} ({L.tier(g[0])})\n\n")
            f.write(head)
            for i in g:
                fr = None
                if a.stage == 'audit':
                    fr = L.first_by_uuid.get(L.data[i]['id']) or legacy_first_row(L, i)
                f.write(record_block(L, i, fr))
        manifest['workers'][f'{w:02d}'] = g
        manifest['worker_uuids'][f'{w:02d}'] = [L.data[i]['id'] for i in g]
    json.dump(manifest, open(os.path.join(out_dir, 'manifest.json'), 'w'), indent=1)
    sizes = [os.path.getsize(os.path.join(out_dir, f'worker_{w:02d}.md')) for w in range(1, len(groups) + 1)]
    print(json.dumps({'batch': bid, 'stage': a.stage, 'records': len(todo), 'workers': len(groups),
                      'tiers': dict(Counter(L.tier(i) for i in todo)),
                      'packet_kchars': [s // 1000 for s in sizes], 'dir': os.path.relpath(out_dir, ROOT)}))


# ----------------------------------------------------------------------------- import
IMPORTS = os.path.join(ROOT, 'reports/imports')


def applied_sets():
    a = jload(APPLIED, {})
    if isinstance(a, list):          # first version tracked whole files; those were the pilot
        a = {'files': a, 'first': [], 'audit': []}
    return a


def unapplied():
    """Rows not yet imported, per stage. Worker files may still be growing, so the unit
    of import is the row (keyed by idx), never the file."""
    a = applied_sets()
    pilot = set(a.get('files', []))
    fp = {i: r for i, r in rows(os.path.join(FP_DIR, 'batch_*.jsonl')).items()
          if r['_file'] not in pilot and i not in set(a['first'])}
    au = {i: r for i, r in rows(os.path.join(AU_DIR, 'audit_*.jsonl')).items()
          if r['_file'] not in pilot and i not in set(a['audit'])}
    return fp, au


def cmd_import(a):
    """Stage new rows into reports/imports/, run the existing importers on the staged
    file, stamp evidence tiers, and record the idx as applied."""
    raise SystemExit('Legacy automatic scientific import retired 2026-11-14. Preserve old '
                     'reports; stage independent judgments with tools/dual-review instead.')
    fp, au = unapplied()
    if not fp and not au:
        print('nothing to import'); return
    applied = applied_sets()
    os.makedirs(IMPORTS, exist_ok=True)
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    for stage, new, script in (('first', fp, '.validation/apply_ai_first_pass_jsonl.py'),
                               ('audit', au, '.validation/apply_ai_first_pass_audit.py')):
        if not new:
            continue
        staged = os.path.join(IMPORTS, f'{stamp}_{stage}.jsonl')
        with open(staged, 'w') as f:
            for i in sorted(new):
                r = dict(new[i]); r['source_report'] = r.pop('_file')
                f.write(json.dumps(r, ensure_ascii=True) + '\n')
        r = subprocess.run([sys.executable, os.path.join(ROOT, script), os.path.relpath(staged, ROOT)],
                           cwd=ROOT, capture_output=True, text=True)
        print(r.stdout.strip())
        if r.returncode != 0:
            print(r.stderr.strip()); os.unlink(staged); sys.exit(1)
        applied[stage] = sorted(set(applied[stage]) | set(new))
    # evidence tier on the record
    data_path = os.path.join(ROOT, 'data.json')
    data = json.load(open(data_path))
    stamped = 0
    for new in (fp, au):
        for i, row in new.items():
            rec = data[i]
            if row.get('uuid') and rec['id'] != row['uuid']:
                print(f"UUID mismatch at idx {i} in {row['_file']}"); sys.exit(1)
            if row.get('evidence_tier'):
                rec['evidence-tier'] = row['evidence_tier']; stamped += 1
    open(data_path, 'w').write(json.dumps(data, indent=2, ensure_ascii=True) + '\n')
    json.dump(applied, open(APPLIED, 'w'), indent=1)
    print(json.dumps({'first_rows': len(fp), 'audit_rows': len(au), 'tier_stamped': stamped, 'staged_as': stamp}))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('state')
    b = sub.add_parser('batch')
    b.add_argument('--stage', choices=['first', 'audit'], required=True)
    b.add_argument('--size', type=int, default=200)
    b.add_argument('--per-worker', type=int, default=0)
    b.add_argument('--tier', choices=TIERS)
    b.add_argument('--journal', help='comma-separated journal codes, e.g. JEAB')
    b.add_argument('--idx', help='comma-separated record indices to restrict the batch to')
    sub.add_parser('import')
    a = ap.parse_args()
    globals()['cmd_' + a.cmd](a)
