#!/usr/bin/env python3
"""Prepare an explicitly non-verifying legacy continuity candidate, never activate."""
import argparse
import json
import os
import pathlib
from review import Review, ROOT, load, require
from source_integrity import prepare_legacy_baseline, fingerprint


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, default=ROOT)
    parser.add_argument('--out', type=pathlib.Path, help='Exclusive private candidate; omitted means validation-only')
    parser.add_argument('--previous', type=pathlib.Path, help='Previously accepted continuity baseline; changed old bindings cannot be re-attested')
    args = parser.parse_args()
    review = Review(args.root, integrity=False)
    candidate = prepare_legacy_baseline(args.root, review.records, review.index, review.identity_metadata)
    if args.previous:
        previous = load(args.previous)
        require(previous and previous.get('purpose') == candidate['purpose'], 'Invalid previous continuity baseline')
        for aid, bound in candidate['entries'].items():
            require(aid not in previous['entries'] or previous['entries'][aid] == bound, f'Existing legacy continuity changed for {aid}; resolve using preserved primary identity proof, never re-attest changed metadata')
    if args.out:
        output = args.out.resolve()
        require(not output.is_relative_to((args.root / 'dist').resolve()), 'Private continuity candidates cannot enter release assets')
        with open(output, 'x', encoding='utf8', opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
            stream.write(json.dumps(candidate, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps({'purpose': candidate['purpose'], 'entries': len(candidate['entries']), 'candidate_hash': fingerprint(candidate), 'activated': False, 'primary_identity_verified': False}))


if __name__ == '__main__':
    main()
