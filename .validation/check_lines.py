#!/usr/bin/env python3
"""Check worker JSONL lines before import: schema, label kinds, idx/uuid agreement with
data.json, and coverage against the packet manifest. Usage: check_lines.py <batch id>"""
import glob, json, os, sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bid = sys.argv[1]
stage = 'first' if bid.startswith('fp_') else 'audit'
man = json.load(open(os.path.join(ROOT, 'evidence/packets', bid, 'manifest.json')))
data = json.load(open(os.path.join(ROOT, 'data.json')))
kinds = json.load(open(os.path.join(ROOT, '.validation/label_kinds.json')))['kinds']
n = bid.split('_')[1]
pattern = os.path.join(ROOT, 'reports/ai_first_pass' if stage == 'first' else 'reports/ai_first_pass_audit',
                       f"{'batch' if stage == 'first' else 'audit'}_{n}_w*.jsonl")
REQ_FIRST = ['idx', 'uuid', 'title', 'evidence_tier', 'non_empirical', 'processes', 'principles', 'other_tags',
             'proposes_new_label', 'reviewed', 'signoffs', 'needs_human', 'confidence', 'notes', 'equation_in_text', 'equation_note']
REQ_AUDIT = ['idx', 'uuid', 'title', 'evidence_tier', 'original_confidence', 'original_needs_human', 'audit_verdict',
             'revised_non_empirical', 'revised_processes', 'revised_principles', 'revised_other_tags', 'reason', 'audit_confidence']
errors, seen = [], Counter()
stats = Counter()
for path in sorted(glob.glob(pattern)):
    for ln, line in enumerate(open(path), 1):
        if not line.strip():
            continue
        where = f'{os.path.basename(path)}:{ln}'
        try:
            r = json.loads(line)
        except json.JSONDecodeError as e:
            errors.append(f'{where}: bad JSON ({e})'); continue
        seen[r.get('idx')] += 1
        for k in (REQ_FIRST if stage == 'first' else REQ_AUDIT):
            if k not in r:
                errors.append(f'{where}: missing {k}')
        i = r.get('idx')
        if not isinstance(i, int) or i >= len(data):
            errors.append(f'{where}: bad idx {i!r}'); continue
        if data[i]['id'] != r.get('uuid'):
            errors.append(f'{where}: uuid does not match idx {i}')
        p = 'revised_' if stage == 'audit' else ''
        for field, kind in ((p + 'processes', 'process'), (p + 'principles', 'principle')):
            for lab in r.get(field) or []:
                if kinds.get(lab) != kind:
                    errors.append(f'{where}: {lab!r} is not a {kind}')
        for lab in r.get(p + 'other_tags') or []:
            if kinds.get(lab) not in ('phenomenon', 'measure', 'model'):
                errors.append(f'{where}: {lab!r} is not a phenomenon/measure/model')
        if stage == 'first':
            stats['non_empirical:' + str(r.get('non_empirical'))] += 1
            stats['needs_human'] += bool(r.get('needs_human'))
            stats['signoff'] += int(r.get('signoffs') or 0)
            stats['equation:' + str(r.get('equation_in_text'))] += 1
            stats['labels'] += len(r.get('processes') or []) + len(r.get('principles') or []) + len(r.get('other_tags') or [])
        else:
            stats['verdict:' + str(r.get('audit_verdict'))] += 1
expected = [i for g in man['workers'].values() for i in g]
missing = [i for i in expected if i not in seen]
dupes = [i for i, c in seen.items() if c > 1]
print(json.dumps({'batch': bid, 'expected': len(expected), 'written': len(seen), 'missing': missing[:20],
                  'duplicates': dupes, 'errors': len(errors), 'stats': dict(stats)}, indent=1))
for e in errors[:40]:
    print(' ', e)
sys.exit(1 if errors or dupes else 0)
