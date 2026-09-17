#!/bin/sh
# Detached evidence acquisition; every stage is resumable, so rerunning is safe.
cd "$(dirname "$0")/.." || exit 1
python3 .validation/evidence.py pmc \
  && python3 .validation/evidence.py meta \
  && python3 .validation/evidence.py oa \
  && python3 .validation/evidence.py report
