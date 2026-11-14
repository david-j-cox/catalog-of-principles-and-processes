# Full-coverage coding: session procedure

**Execution retired November 14, 2026.** `coverage.py state` reports historical
coverage only. The old prompt and 80,000-character source truncation require
recoding; batch generation and automatic scientific import now stop explicitly.
Use `tools/dual-review/` for independent A/B proposals. Existing reports and
human contributions are preserved. An informed audit is not an independent B
coding. The growing article database remains live.

Goal: every canonical article in the growing `data.json` reaches a terminal state with
its evidence tier recorded: AI-coded and audited, non-empirical, or needs_human with a
reason. Weekly additions join the same queue. Ingestion duplicates and journal front
matter are not articles and are the only records outside the denominator.
Runs inside interactive Claude Code sessions on the subscription; usage limits end a
session at any point, so the ledger, not a counter, is the state.

## Ledger
- First pass done: a line for the UUID in `reports/ai_first_pass/batch_*.jsonl`
  (or a legacy `ai-reviewed: true` in data.json).
- Audit done: a line for the UUID in `reports/ai_first_pass_audit/audit_*.jsonl`.
- Workers append one JSON line per record as they finish it, so a partial worker file is
  normal after an interrupted session; `coverage.py state` lists them.
- Evidence: `evidence/index.json` (tier, source, identity, hash per uuid), text under
  `evidence/text/` (not committed), receipts in `evidence/attempts.jsonl`.
- Historical denominator and vocabulary hashes: `.validation/run-freeze.json`. The
  denominator is no longer frozen; UUIDs, rather than array positions, carry coverage
  forward as the catalog grows.

## Each session
1. `python3 .validation/coverage.py state`
2. If `evidence/run.log` shows an unfinished evidence stage, `sh .validation/evidence-run.sh`
   (detached, resumable) before generating full-text batches.
3. `python3 .validation/coverage.py batch --stage first --size 200` writes
   `evidence/packets/fp_NNN/worker_XX.md` (10 full-text or 40 abstract records each).
   Launch one subagent per packet: "Read <packet path> and do exactly what it says."
   Subagents may not fetch anything; the packet is the evidence.
4. `python3 .validation/coverage.py batch --stage audit --size 200` for records with a
   first pass and no audit; same launch pattern.
5. `python3 .validation/coverage.py import` applies new report files through
   `apply_ai_first_pass_jsonl.py` / `apply_ai_first_pass_audit.py`, stamps `evidence-tier`,
   records the files in `reports/applied.json`.
6. `npm run validate && npm run test:integrity`
7. Commit data and reports only: `git add data.json reports .validation/progress.json
   .validation/followup.jsonl evidence/index.json evidence/attempts.jsonl` then commit
   as `coverage: batch fp_NNN/au_NNN, <n> first pass, <m> audits`.
8. On a usage-limit hit: `python3 .validation/set_cooldown.py "<reset time>"`, then
   import and commit whatever lines exist. Nothing else is needed to resume.

## Order of work
Full text first (library, PMC author manuscripts, repository OA), then OCR, verified
abstracts, stored abstracts, title-only. Vocabulary v2 (2026-09-21, 72 labels added for
BP/JEP:ALC procedures and Free-Operant Avoidance) unblocks BP and JEP:ALC; rows coded
under v1 are noted by date in `.validation/run-freeze.json`. `evidence/library-wanted.tsv` lists online-only
Dropbox files whose names match records; making `~/Dropbox/Articles` available offline
and rerunning `evidence.py local` promotes them to full text.

## Not done here
No PMC web crawling (NCBI permits only E-utilities/OAI/BioC/cloud for automated
retrieval; those return bodies only for OA and author-manuscript articles). No publisher
scraping. Human gold standard and adversarial review of disagreements are separate
phases and are not started by this procedure.
