# Restart Handoff

## December16 — launch outreach scheduled

David scheduled the LinkedIn post (video attached, drafted via Chrome, posted/scheduled by
David) and the listserv emails for the weekend of Dec 19-20. Final text: docs/outreach/
launch-posts.md (expert-curated framing; explicit that the catalog does not host or provide
access to articles; David's own wording for the LLM paragraph). Video: ~/Desktop/
catalog-walkthrough-narrated.mp4 (2:14, first 0.8 s trimmed). Next: after the posts go out,
check new sign-ups, saved reviews and pending moderator applications (read-only).

## December16 — human reviews on catalog article pages; privacy page

Article panel (Catalog Database / map) now lists each saved review: display name only with
public credit (else "Community reviewer"), month, outcome, labels, added/removed vs the AI
pass, agreement marks, Research Grade. Visitors see all; signed-in people see individual
reviews only after reviewing that article (David chose option B by accepting the
recommendation). Label types shown as currently defined (Radial-Arm Maze = apparatus).
Processes/Principles fall back to agreed or both-AI labels; citation shows "Article N";
old contradictory review-status lines removed. Privacy page: reviews public as described,
notes private, registration open. Migration 20261216100000 installed after rollback
rehearsal, hash 1415aa51...; live read-only check OK (BP article: 2 reviews, 1 unnamed,
no leaks). LIVE: David deployed version f228dcc5; article-popup/community/styles/privacy
match dist; signed-out browser check of the BP article: 2 reviews (1 named, 1 Community
reviewer), Article 104103, Radial-Arm Maze = Equipment or Apparatus, old lines gone, public
profile opens, no page errors. Found: profile top lists used stored label types; fix
migration 20261216120000 (current_kind in contributor_profile_data) written and tested
locally; installed (David approved) after rollback rehearsal, hash e39c9150...; live public
profile now lists Radial-Arm Maze under apparatus. Map/article badges renamed from
"N agreements" to "N human reviews" (they count reviewers, not matching labels). LIVE:
David deployed version a4d110d2; script.js matches dist; live legend and article badge show
the new wording, no page errors. The walkthrough video's map scene still shows the old
"agreements" legend; its narration audio was in /tmp and was cleared (re-render needed).
Supabase CLI v2.117.0 now lives at ~/Documents/campus-worktrees/supabase-cli-2.117.0/bin/
(archive SHA c8a29806...209b re-verified; /private/tmp copy was cleared by macOS).

## December15 — contributor profiles; walkthrough video

Contributor profiles (David approved build + install): My account opens with "Your
contributions" (reviews, Research Grade articles, accepted additions, confirmed/changed/
couldn't-assess, top 10 processes and principles, first review month). Public profile only
for people with public credit and a display name, opened from their name on Contributors.
Counts only; no email, user id or article list. Migration 20261215100000 installed after
rollback rehearsal, hash 2524de2f...; live read-only check: expected fields, no leaks.
Worker routes /api/profile/summary (signed in) and /api/contributors/:id (public).
Tests: 21 DB assertions, worker test, full unit + browser suites pass. Needs David's deploy.
Catalog has no automatic article intake (scheduled checks stay deleted); refresh is
on request. Walkthrough video and outreach drafts: docs/outreach/.

## December14 — moderators, volunteer button, Pages forward, pre-share fixes

Pre-share fixes (David approved, via Chrome): Supabase leaked-password protection ON
(reopened to confirm); Cloudflare RUM/Web Analytics disabled for the .org zone (beacon gone
from live HTML ~30 s later). Volunteer as a moderator button on Contributors + About
(096b3b1). Moderators may now review/decide term proposals and definition changes, never
their own (operator may): migration 20261214090000 installed after rollback rehearsal, hash
462768e8...; Worker/UI allow moderator role (6585c81). GitHub Pages copy now forwards to the
.org (verified: Pages ?terms=1 lands on the .org ?terms=1). LIVE: David deployed version
87c1bb4a; live index/script/community/validation-workspace match dist; volunteer buttons
present; no analytics beacon; smoke test (all tabs, 228 terms, 11,320 map cells, Validate) no
page errors. Site cleared for public sharing.

## December14 — site name, link previews, contact address (LIVE)

One name everywhere: "Catalog of Behavioral Principles and Processes" (header, tab, footer,
privacy page, link previews); og:url + canonical -> the .org domain; contact@bpcatalog.org
replaces David's Gmail on the privacy page and moderator-decision message (7f37f90).
Cloudflare Email Routing for bpcatalog.org set up by David: destination Gmail verified,
rule contact@ -> Gmail active, catch-all disabled (drop), MX route1/2/3.mx.cloudflare.net,
SPF include:_spf.mx.cloudflare.net, DKIM cf2024-1; Resend records and DMARC unchanged.
Deployed by David, version 6457a81f. Supabase (David approved, via Chrome): SMTP sender name
now 'Catalog of Behavioral Principles and Processes' (sender no-reply@bpcatalog.org, host and
stored key unchanged); Magic link and Confirm sign-up templates renamed, code placeholder intact.

## December13 — load every reviewable article into the validation pool (prepared, local only)

Only the 20 pilot articles were in the pool, so each reviewer could do at most 20.
David approved loading everything reviewable. Tools (60a00eb): prepare_online.build_item
(unchanged per-article sealed-artifact checks), tools/coding-review/prepare_pool_import.py,
pool_import_fixture.py + tests/database/run-pool-import-local.sh (local rehearsal),
run_pool_import.sh (hosted runner; one transaction per batch, stops on error, resumes via
done.txt). Read-only hosted snapshot (11,920 articles, 560 excluded, 20 loaded, all v1) at
/private/tmp/catalog-hosted-20261204/pool/hosted-snapshot.json. Prepared (rollback mode)
in /private/tmp/catalog-hosted-20261204/pool/full: 8,955 articles, 522 batches <=3 MB, links
only, no tasks. Held: title_only 1,715; stored_abstract 593; excluded 194; citation differs
31; already loaded 20; no successful reviewer receipt 6 (total 11,514 with both passes).
Baseline env CATALOG_LEGACY_SOURCE_BASELINE=evidence/dual-review/source-continuity-candidates/
4a1e6635-...json (sha fcb3e3c2...). Full local rehearsal PASSED: 522 batches committed,
8,955 items, 17,910 AI rows, pool enabled, test reviewer claimed an imported article
(logs /tmp/catalog-pool-db.VqpBzN, ~1.2 GB local).
HOSTED LOAD DONE Dec 13 with David's approval. 3 MB requests are rejected (HTTP 413);
2 MB batches pass (rollback tests left hosted unchanged). Re-prepared the same 8,955
articles as 800 batches (/private/tmp/catalog-hosted-20261204/pool/full2, done.txt lists
all 800). One transport error on batch 8 (not committed, verified) stopped the first run;
runner now retries network errors after checking the batch did not commit (66f3bb7); 21
retries, 0 duplicates. Hosted totals: 8,975 current items, 17,950 AI rows, 0 without a pair,
8,975 enabled pool, 0 text copies, 0 tasks, 8 saved reviews unchanged; DB 733 MB. Existing
accounts have 8,969-8,975 articles still available each.
ALL REVIEWABLE ARTICLES LOADED (David: "need to get all the articles loaded"). Migration
20261213170000_human_labels_any_source_tier installed (hash 5b8fee7f...): human labels no
longer depend on the AI packet tier; labels still need empirical/simulation/mixed. Loaded
2,308 title_only/stored_abstract articles (193 batches, 7 network retries; AI suggested no
labels for any of them). Corrected 31 hosted citations (28 titles with scan damage, 3 page
typos) to the catalog-file values: version 2 + 'edit' revision each, proposal_id null; list
in evidence/citation-corrections-20261213.json (private); then loaded those 31. Hosted:
11,314 current items = pool, 22,628 AI rows, 0 unpaired, 0 text copies, 8 saved reviews,
DB 892 MB. Visible catalog 11,360; not loadable without new AI runs: 40 lacking both AI
passes, 6 with an AI run missing its receipt.
Dec 14 (David): the 40 were catalog duplicates (data.json excluded='duplicate', hosted not);
originals all in the pool. Marked the 40 excluded on hosted after a rollback rehearsal (ids
in evidence/duplicates-excluded-20261214.json, private); hosted excluded 560 -> 600. The 6:
two Nov 14 runs (A 88037284..., B cc7e4bad...) were marked failed at ingest by OTHER
articles' invalid answers; these 6 answers (11 passes) are present unchanged in each run's
output.jsonl and validate. prepare_online.build_item now accepts a 'failed' receipt only
in that case (ingest ValueError, this answer unchanged in output and valid, another answer
invalid) and marks the assessment recovered_from_failed_run; receipts untouched. Loaded the
6. FINAL: every visible article (11,320) is in the pool; 22,640 AI rows, 0 unpaired.

## December13 — domain and email (in progress)

David chose catalog-of-behavioral-principles-and-processes.org (RDAP: unregistered on
Dec 12-13; .com/.net also unregistered) plus a short forwarding domain, bought by David
in Cloudflare (same account as the Worker). Email via David's existing Resend account;
SMTP credentials are entered by David in Supabase, never handled here. Prepared: Worker
redirect, opt-in and inert until configured: REDIRECT_FROM_HOSTS (comma-separated old
hostnames) -> 301 to APP_ORIGIN with path and query (tests/worker/redirect.test.mjs).
Switch plan after purchase: pilot vars APP_ORIGIN=https://<domain>,
REDIRECT_FROM_HOSTS=<workers.dev host>; custom domain attached in Cloudflare; Supabase
Site URL and redirect allowlist; Google OAuth settings if prompted; deploy; everyone
signs in once on the new address.
DONE Dec 13: both domains registered by David in Cloudflare (expire 2027-12-13, Cloudflare
nameservers). Step 1 (version cec3a095) attached four custom domains; step 2 (version
9962949b) set APP_ORIGIN=https://catalog-of-behavioral-principles-and-processes.org and
REDIRECT_FROM_HOSTS (workers.dev pilot host, www.<main>, bpcatalog.org, www.bpcatalog.org).
David set Supabase Site URL to the new origin and added <new>/api/auth/callback** to the
redirect list (old entry kept). Verified: /api/config live; all four old/short hosts 301 to
the new origin with path and query; Google sign-in start -> Supabase -> accounts.google.com
with redirect_to=<new>/api/auth/callback. Next: Resend domain (bpcatalog.org sender),
Supabase SMTP, email templates, test; then decide on email confirmation.
EMAIL Dec 13: Resend domain bpcatalog.org verified (DKIM TXT resend._domainkey, CNAME send,
CNAME rsend added by Resend auto-configure; DMARC TXT _dmarc "v=DMARC1; p=none;" added by
David). David created a sending-only Resend key and entered Supabase custom SMTP
(smtp.resend.com:465, user resend, sender Behavioral Process Catalog <no-reply@bpcatalog.org>);
the key was never seen here. Checked in the Supabase dashboard (browser, at David's request):
Magic link/OTP and Confirm sign-up templates already show {{ .Token }} with catalog wording;
email rate limit already 30/h; nothing changed. Next: David requests a code to his own
address on the new site; then decide whether to turn Confirm email back on.
Test Dec 13: code email reached David's Endicott inbox via spam ([EXTERNAL] filter);
code signed him in. Sign-in box now shows password or email-code view one at a time
(version b9e9f877, live files match dist). Suggested: Endicott IT allowlist for
bpcatalog.org (David sent the request); DMARC to quarantine after a few weeks.
Confirm email turned ON in Supabase at David's request (public settings:
mailer_autoconfirm=false). Create account now switches straight to the 8-digit code box
(version bf07e5c2, live community.js matches dist). Branch then fast-forwarded into main.
main CI (first run) failed at the database step: data.json has carried evidence-tier since
Sept 17 and seed_catalog/prepare-import rejected it. Fixed in 4fc5a18 (migration
20261213150000_import_evidence_tier: stored with public AI-review fields; values
full_text/verified_abstract/stored_abstract/title_only/unavailable). main CI now green
(run 49154252197). Hosted DB: migration installed with David's approval after rollback
rehearsal; hash 6e01d59b... matches; seed_catalog stays private; 11920 articles unchanged.

## December12 — contributed definitions (built, local preview only)

Terms page "From the literature" section and "Add a definition from the literature"
form. A DOI (Crossref) or ISBN (Open Library) fills citation fields only, via the
Worker route /api/citation (signed-in; generic User-Agent, no email); the contributor
types the definition: quotation <=50 words with page, or paraphrase <=150 words.
Public only after moderator acceptance (/api/definitions/accepted); name shown only
with public credit; moderators cannot decide their own (operator may). Moderator
queue sits at the top of the Terms page. Migration 20261212140000 written and tested
locally (22 assertions). Installed with David's approval after rollback rehearsal;
hash 03473d46... matches; row security on; anon may read accepted only. LIVE: David
deployed version 14bf1841-cb93-4793-ac5e-bc1a08967f87; terms.js, community.js, styles.css
match dist; /api/definitions/accepted returns []; /api/citation returns 401 signed out.
Signed-in submission not yet tried live.

## December12 — tab order LIVE; class-review names skipped

Tabs: About Project (opens by default), Map of Articles, Catalog Database, Terms,
Statistics, Contributors, Validate Articles. Deployed by David, version
75f550bd-5d39-4961-a4b3-ee9d76e87a8b. Last year's 651 class reviews cannot be
credited by name (only counts were ever recorded); David chose to skip naming them.

## December12 — Terms page (built, local preview only)

New "Terms" tab (terms.js; data in terms-data.json, generated by
tools/terms/build-terms-data.mjs from codebook.json, term-types.tsv,
textbook-characterizations.tsv and supabase/vocabulary-updates.json; AI counts =
articles where both AI passes used the term, from the private local reviews via
CATALOG_AI_REVIEWS). 228 terms: catalog definition and rules, the Catania and CHH
descriptions with page citations (side by side, not merged or ranked), other names,
type filter, search, deep links (?terms=1&term=NAME), type descriptions, and a
"Suggest a change" form. FRONTEND_FILES gains terms.js and terms-data.json; the
dev build accepts the previous ten-asset dist as 'previous-ten'.
Migration 20261212120000 (suggestions without an article) installed with David's
approval after rollback rehearsal; hash 20c21a14... matches; authenticated may
execute, anon may not. LIVE: David deployed version 45d05588-3ecc-4cf2-969d-20d6d96ec082;
live terms.js, terms-data.json, script.js and styles.css match dist; the homepage has the
Terms tab; headless check on the live site: 228 terms, search, aliases, type filter, deep
links, no page errors. Next: contributed definitions (DOI auto-fill, moderator approval).

## December12 — Equipment or Apparatus type and random schedules

David approved the type name "Equipment or Apparatus" (key: apparatus) and adding
Schedule: Random Ratio / Random Interval / Random Time (distinct from VR/VI/VT).
The four maze terms (Elevated Plus, Radial-Arm, T-, Water) moved to the new type.
Pinned per-article method copies are not edited: catalog_private.vocabulary_updates
and kind_rule_updates are layered over them by public.validation_task (the original
view is kept as private catalog_private.validation_task_pinned), and by
save_validation_decision and propose_definition_change. Saved labels record the type
in effect at review. Migration 20261212100000 installed after rollback rehearsal;
hash 16d8ccd0... matches; 3 existing assessments unchanged. DB tests 17 new
assertions pass; npm 345 pass; all browser suites pass. Preview copy of the updates:
supabase/vocabulary-updates.json (test checks it matches the SQL).
LIVE: David deployed version b2444997-d2fd-4ac1-9a47-fae5330540c1; live
validation-workspace.js and community.js match dist (SHA256). Research Grade display
verified live (version 975da60f). David: Open Field Test and Light-Dark Test stay
Processes.

## December12 — textbook characterizations (public) and changed goal

David changed the goal: do not merge definitions. Show our existing codebook
definitions and the Catania and CHH positions side by side, plus community
contributions; no judging. Textbook wording must be paraphrased, never reproduced.
The first close paraphrases (para-in source_summary) were rejected as too near the
books and stay private. The replacements are short characterizations of each book's
position (at most 18 words, hyphenated words counted as two, no quotation marks,
no 3-word run shared with the private summary except technical terms such as
"three-term contingency"). 327 items (165 Catania, 162 CHH) covering 144 terms were
checked and saved to reports/vocabulary-review/textbook-characterizations.tsv with
page citations. The draft_definition columns in term-types.tsv are set aside.
Next: build the Terms page from these. Open questions to David: the name of the
equipment/apparatus category, and whether to add random-ratio/interval/time terms.

## December12 — draft definitions for the 100 process terms

First drafts were lost when /tmp was cleared by a restart; regenerated into
evidence/vocabulary-review/drafts/ (git-ignored, persistent). Merged into
term-types.tsv as draft_definition, draft_confidence, draft_catania_note,
draft_chh_note, draft_review_note (our own words; <=40-word definitions).
Confidence: 50 high, 36 medium, 14 low. 76 terms carry a decision note. Next:
David reviews (YOUR_ columns); then measures, phenomena, principles, models.
Research Grade display still needs David's deploy.

## December11 — Terms page and contributed definitions: decisions

David approved: a Terms page where each term shows the catalog definition (used for
tagging), citations to Catania, Learning (2013) and Cooper, Heron & Heward, Applied
Behavior Analysis, 3rd ed. (2020) with our difference notes, usage counts, and
discussion. Signed-in users may add definitions from the literature: structured
citation (DOI auto-fill from the public DOI registry; ISBN lookup for books), quoted
(max 50 words, page required) or paraphrased; visible only after moderator approval;
contributor credit; removal contact. Order: (1) draft catalog definitions for the
225 terms in our own words (Catania wins over CHH where they differ), batched by
category, starting with Processes; (2) Terms page; (3) contributed definitions.

## December11 — definitions policy (David's decision)

Where sources differ, our definitions and Catania (Learning) take precedence;
Cooper, Heron & Heward is shown as a reference alongside each term. Our
definitions are to be derived from the research literature, Catania and CHH, in
our own words with page citations (no textbook text on the site). David is
considering a browsable Terms page where people read and debate definitions and
labels, in addition to tagging articles.

## December11 — vocabulary compared with Cooper, Heron & Heward glossary

David photographed CHH glossary pp. 786-803 (18 pages). Three agents compared
entries with our 225 terms (paraphrases only; first attempt hit the usage limit
and was resumed). Private (git-ignored): evidence/vocabulary-review/chh-comparison.tsv
(164 records) and chh-not-in-our-vocabulary.tsv (144 headwords). Public
term-types.tsv gains chh_page and chh_verdict. 89/225 terms have a CHH entry: 41
match, 28 ours broader, 5 ours narrower, 7 conflict (Behavioral Momentum, Behavioral
Variability, Omission Training, Overshadowing, Response Rate, Schedule:
Interdependent, Stimulus Classes), 8 no rules. 82 terms in both glossaries, 74 in
neither. Re-check estimate given to David: 5,510 articles / 10,376 article-term
pairs touch Catania-differing terms; full pass ~143M evidence tokens; targeted
re-check ~1/4 of that. Awaiting David's choice of order.

## December11 — vocabulary compared with Catania's Learning glossary

David photographed glossary pp. 428-472 (45 pages) of his copy of Catania,
Learning. Five agents compared entries with our 225 terms (paraphrases only).
Private results (git-ignored): evidence/vocabulary-review/catania-learning-
comparison.tsv (259 records) and catania-not-in-our-vocabulary.tsv (234 headwords).
Public term-types.tsv gains only catania_page and catania_verdict columns.
144/225 terms have a Catania entry: 64 match, 23 ours narrower, 18 ours broader,
2 conflict (Bias p.430, Response Cost p.462), 29 have no coding rules to compare,
8 cross-reference only; 81 not in the glossary. Photos converted in /tmp only.
Cooper, Heron & Heward not yet provided.

## December11 — Research Grade (David's definition) installed; display needs deploy

David: Research Grade = two or more humans agree on all labels. Implemented as
review_map_research_grade(): articles where >=2 distinct people saved identical
label-term sets (article type, notes and type placements ignored; "can't assess"
and empty reviews excluded; class reviews have no per-rater labels and cannot take
part). Migration 20261211090000 installed after rollback rehearsal; hash matches;
0 articles qualify yet (3 saves). Page shows a "Research Grade N" legend count and a
detail badge after David's deploy. Open: definitions vs. textbooks (needs David's
copies); domain and email service next.

## December11 — class-review label LIVE

Version a954510a-6ea8-40d9-9f94-a4044bf3f0ea. Live script.js/article-popup.js match
dist; /api/review-map?part=class returns 651. Live: 1 agreement 654, Human-coded
entries 654, details show "Human reviews: 1 (including 1 class review from 2025)",
Validate Articles tab present, no page errors.

## December10 — tab deploy live; class-review label still needs a deploy

Version 16fb58c5-3a45-4f35-b18b-460a0449c102 is live with the Validate Articles
tab, but it was built before the class-review page/API changes (live script.js
69,101 bytes vs local 69,295; /api/review-map?part=class rejected). Live legend
already reads 1 agreement 654 and Human-coded entries 654 (counts come from the
database). Redeploy needed for the "including 1 class review from 2025" label.

## December10 — last year's 651 class reviews counted (David approved)

Migration 20261210130000_count_class_reviews (SHA256 dc819e6f...0f38b1) installed
after rollback rehearsal: review_map_reviewers adds articles.legacy_review_count
(one unattributed class review on 651 visible articles) to new reviewers;
review_map_class_reviews lists them for labelling. Result: 654 human-reviewed
articles (651 class + 3 new, no overlap). Live map counts change immediately; the
"Human reviews: N (including 1 class review from 2025)" detail label needs deploy.

## December10 — Validate Articles is now a main-page tab (built; needs deploy)

David: validation should not load a separate page. "Validate Articles" is a tab
after Contributors (hidden when validation is disabled). The header "Validate
articles" button and ?validate=1 links open the tab in place; the URL tracks the
tab. The workspace starts the first time the tab opens; it no longer re-initializes
the session or removes the navigation. Google sign-in from the tab returns to it.
The standalone takeover mode remains in code but is no longer reached from the page.
Tests: four browser suites (updated for the tab), npm pass, pilot preflight pass.
Pending question to David: count the 651 earlier class reviews on the map.

## December10 — homepage AI ratings LIVE (deployed by David)

Version `7d83c921-d998-412b-ae0a-883568465fb1`, snapshot
`sha256-6fa6b599a8c3238f6c27f047a2399540ad7dd1f65ebe7c65d77c6919265c6b67`. Live JS/CSS
hashes match dist. Live legend: No AI 3, AI review recorded 11,354, 1 agreement 3
(student demo saves), 2/3+ 0 (total 11,360). 37 of the 40 visible articles outside
the AI run still count as AI-reviewed via the older static ai-reviewed flag.
Article details show AI A/B labels; no page errors.

## December10 — AI label summaries INSTALLED and uploaded (David approved)

Rehearsal (migration + batch 1, rolled back; 1,500/1,500 rows matched catalog
articles). Installed 20261210120000 with history row (hash matches) and loaded all
16 batches (checksums verified against manifest first). Read-only result: 23,028
rows (11,514 A + 11,514 B), 61,885 labels; review_map_ai lists 11,320 of 11,360
visible articles (40 visible articles have no AI review; 194 reviewed articles
are excluded); table private (direct REST read returns not found), RPCs public.
Reviewer counts live: 3 saved reviews on 3 articles (student demo). Homepage
change needs David's deploy. Research Grade deferred to David's future criteria.

## December10 — homepage AI ratings and live review map (built; upload pending)

David approved publishing AI-suggested labels (terms and types only) for all
articles and chose map colors = number of people who saved a review (existing
legend/colors kept). Built: migration `20261210120000_add_ai_label_summaries.sql`
(SHA256 9cd16825dd83588817b08428deeb36a19a218a8ae7b2449e3e0ba17960961409): private table ai_label_summaries plus public read-only
RPCs review_map_ai, review_map_reviewers, article_ai_labels. Upload tool
`tools/release/prepare-ai-labels.mjs` (terms/types/article kind/review hash only):
23,028 rows, 11,514 articles, all paired, all in catalog, 61,885 labels, 16
batches <= 400 KB. Worker routes /api/review-map?part=ai|reviewers and
/api/articles/:id/ai; homepage loads AI list once, polls reviewer counts every
60 s; article details show AI A/B labels. Tests: DB 11 new assertions, Worker
100/100, npm pass, four browser suites, preview shows 0 without AI / 10,973 with.
NOT yet installed or uploaded to hosted Supabase; awaiting David's go-ahead.

## December10 — first real human review saved (acceptance complete)

Read-only check: one saved review by David (Google sign-in, linked to his original
account, operator role intact) at 2026-12-10T14:22:03Z on "Low cognitive competence
as a vulnerability factor for behavioral despair in rats": labels Aversive Stimuli
(measure, a formerly held term), Radial-Arm Maze, Spatial Memory; outcome changed;
AI A labels unchanged (Radial-Arm Maze; Spatial Memory); no held marker; 1 save,
2 tasks. Real account -> save -> credit on the live site is now verified.
David is demoing to a student; resume when he returns. Open items: research-grade
(3 agreeing reviewers) status, SMTP/domain, vocabulary TSV edits, commit decision.

## December10 — held-terms form change LIVE

David deployed version `8466c57c-3ab6-458f-aa7c-915d03b5750e`, snapshot
`sha256-8cf3458accee2cd85ec4ccf38bc4e124f27589332034dc8847bed9031ad5fa38`. Live
validation-workspace.js hash matches dist; it contains no hold block or tag.

## December10 — held terms: no flag (David's decision)

David: allow held terms with no flag. Quality comes from multiple reviewers
agreeing over time (like iNaturalist "research grade" at 3 agreeing humans).
Migration `20261210110000_remove_held_term_marker.sql` (SHA256
8c8f188e9b570dbe84530ebecad2925c359ba1817a6b09390a54e454aca7a0e4) replaces
save_validation_decision without held_terms; installed and verified (history hash
matches, no hold block, kind_overrides kept, grants unchanged, 0 saves). Form
shows no "on hold" tag or note. Tests: DB suites pass, npm 339/0, four browser
suites. Needs David's publish for the form change.

## December10 — held terms allowed for human reviewers (David's decision)

David: reviewers must be able to use the 32 codebook terms marked
unresolved_boundary. Migration `20261210100000_allow_held_terms_for_reviewers.sql`
(SHA256 dc2a0fc26dd7fb37a34805bd7339b3355e2241740ee18764222b04099ec628f8) replaces
save_validation_decision: held terms are accepted and listed in `held_terms` on the
saved assessment; unknown terms still rejected; saves without held terms unchanged.
Rollback rehearsal, install with history row, read-only verification passed. Form
shows an "on hold" tag and the hold reason in the pop-up. 7 new DB assertions,
Worker 99/99, npm 339 pass/0 fail, four browser suites pass. Needs David's publish
for the form change. Same check showed David's Google sign-in linked to his
existing account (1 account, 1 Google identity), so operator role is preserved.

## December10 — decision: keep password sign-up

David decided (Dec 10) to keep email/password account creation alongside Google:
some people may not have or want to use Google. Do not disable password sign-ups.
Known residual risk while email confirmation is off: an address can be
pre-registered by someone else before its owner signs in with Google. Planned
mitigation: turn email confirmation back on once a sending domain and SMTP exist.
Open question to David: held (unresolved_boundary) terms for human reviewers:
allow with a "held" marker (recommended) or keep blocked with clear labelling.

## December10 — Google sign-in LIVE (deployed by David)

David configured the Google OAuth client and Supabase (Google provider on, Site URL
and redirect `<pilot>/api/auth/callback**`; verified read-only via config diff and
/auth/v1/settings) and deployed version `1cdbc214-744a-4a91-9dd9-2d912b06fd47`,
snapshot `sha256-5d1067fbd98946021c4786c0b9633aa80a166940042a0221177132dd81949873`.
Live checks: config googleEnabled true; JS/CSS hashes match dist; privacy names
Google; same-origin start 303 to Supabase authorize, cross-site start 403; a real
browser reached accounts.google.com from the dialog. No Google sign-in completed
by the assistant. Pending: David's own Google sign-in (verify account linking and
operator role); decision on disabling new password sign-ups.

## December10 — Google sign-in built (local); needs David's Google/Supabase setup

- Worker: `ENABLE_GOOGLE_AUTH`, route `/api/auth/google` reusing the existing PKCE
  provider flow (same-origin start, verifier cookie, fixed callback). Optional
  `?next=validate` returns to `/?validate=1`; any other value is ignored. Callback
  works when GitHub or Google is enabled.
- Dialog: "Continue with Google" first (also on the review page), email/password
  below. Landing and privacy text updated. `pilot` env sets ENABLE_GOOGLE_AUTH=true;
  pilot-local keeps it false.
- Checks: Worker 98/98 (new Google test), npm 338 pass/0 fail, four browser suites,
  pilot preflight passed. NOT deployed.
- Before deploying, David must: create a Google OAuth web client (redirect URI
  https://xwnyfpzepbwqnghsjqwm.supabase.co/auth/v1/callback), enable Google in
  Supabase with that client ID/secret, set Site URL to the pilot origin and add
  redirect URL <pilot origin>/api/auth/callback** . Deploying first would show a
  Google button that fails.
- Risk to discuss: with email confirmation off, someone could pre-register a
  student's address with a password before that student uses Google. Recommend
  disabling new password sign-ups once Google works.

## December8 — PILOT SITE LIVE (deployed by David)

David ran `deploy.mjs --execute --env pilot`. Live at
https://catalog-of-behavioral-principles-and-processes-pilot.behavioral-process-catalog.workers.dev
Worker version `ba1ea78d-08f7-4d61-8486-0844c9c1648f`, snapshot
`sha256-dbbbb98df9aaebaafe4d9167a493f4487add61f11bd8bc6b89bf90ee8c34f422`,
manifest `98c0d85a6c7e074e2ddb118d0020be34dfd8a23adcc784789894c435abec5b7d`.
Read-only checks after deploy: pages 200 (privacy.html 307 -> /privacy, normal),
/api/config live with validation on, health 200, security headers present (CSP,
HSTS, COOP same-origin-allow-popups, nosniff, DENY framing, no-referrer); live
JS/CSS/privacy hashes match local dist; unauthenticated validation 401;
cross-origin auth POST 403; browser load of review page and sign-in dialog with
no page errors. No account created by the assistant.
Post-deploy local fix not yet live: landing text now says "email and a password"
instead of "email code"; goes out with the next deploy.
Next: David's first real review on the live site; then the assistant verifies the
receipt/credit read-only.

## December8 — hosted migrations installed; pilot release ready for David to run

- With David's approval, installed 20261208150000 (reviewer type changes) and
  20261208170000 (definition disputes): rollback rehearsal of both, then each
  migration with its history row in one transaction. Read-only check: history
  SHA256 matches both files; grants correct; pool 20/tasks 1/saves 0/proposals 0.
  `hosted-migration-map.json` now lists 9 migrations.
- Privacy notice updated for password sign-in, unverified pilot emails and the
  reader-window preference in local storage.
- Release candidate: `deploy.mjs --check --env pilot` passed; Wrangler dry run
  bundled 854.55 KiB with expected bindings. npm 337 pass/0 fail; four browser
  suites pass. NOT deployed: campus rules forbid the assistant from publishing.
  David runs `node tools/release/deploy.mjs --execute --env pilot` from this
  worktree. Target: https://catalog-of-behavioral-principles-and-processes-pilot.behavioral-process-catalog.workers.dev
- Known pilot limits: no email delivery (forgotten passwords need manual help),
  no email verification, Supabase leaked-password protection still off, and no
  real human save yet.

## December8 — definition pop-ups and definition disputes

- Definitions show as a pop-up: hover/focus an "i" (category or term) to preview;
  click to pin. Pinned pop-ups offer "Put this term under" (selected terms) and
  "Suggest a change to this definition" (problem required, 20+ chars; suggested
  wording optional). Escape, Close or an outside click dismisses.
- Disputes go to the same operator queue as new terms ("Definition change: ...").
  Accepting records a decision only; the codebook is not changed.
- DB: `supabase/definition-disputes.sql` = migration
  `20261208170000_add_definition_disputes.sql`, SHA256
  `61187bcdb0012792385182af30dcc687839abfc5b86476f61bdd9d9cefc1b480`. Adds
  `proposal_type` to term_proposals, relaxes definition/rationale checks only for
  definition changes, and adds `propose_definition_change`. 13 new DB assertions;
  the 24 term-proposal assertions still pass. NOT installed in hosted Supabase.
- Pending hosted installs awaiting David: 20261208150000 (reviewer type changes)
  and 20261208170000 (definition disputes). Install in that order.

## December8 — term info, reviewer type changes, vocabulary review file

- `reports/vocabulary-review/term-types.tsv`: all 225 pilot vocabulary terms with
  current type, batch (152 Aug 27 reviewed set, 72 v2 Sep 21, 1 v2.1 Sep 22),
  codebook use-when/not-when/confusions, and blank YOUR_type/definition/notes
  columns for David. 73 terms (all September additions) have no coding rules; no
  plain-language definitions exist anywhere in the project.
- Review form: "i" button on each selected term and AI suggestion opens the
  codebook rules (or "No definition has been written for this term yet") and, for
  selected terms, "Put this term under" any of the five types. Moved terms show
  dashed under the new type; the review then counts as changed.
- Saved as optional `kind_overrides` (term -> type) beside the unchanged labels,
  which keep the vocabulary type. Saves without moves are byte-identical to before.
- DB: `supabase/validation-kind-overrides.sql` = migration
  `20261208150000_add_validation_kind_overrides.sql`, SHA256 `bfe09d6fcca36870c2910b072d37addeb26899b2cdebcd2b3d2765ea9a028373`;
  replaces save_validation_decision (same signature/grants). 11 new DB assertions
  plus existing 16 quick-save assertions pass. NOT installed in hosted Supabase;
  awaiting David's approval. Until then, moving a term on the real pilot is
  rejected by the hosted save function; the preview fully works.

## December8 — article windows piling up (PubMed Central)

PMC/Europe PMC send `Cross-Origin-Opener-Policy: same-origin`; Chrome then cuts
the article window off from the review page, so it can be neither reused nor
closed. Live run before fix: 4 windows after 3 confirms. Now: non-PMC windows are
reused; after a PMC article, Confirm does not open another window and the bar
asks the reviewer to close the PMC window, then open the next article. Live run
after fix: never more than 2 windows. Publisher headers untouched.

## December8 — reviewer term proposals (local; hosted migration NOT installed)

David asked for a controlled way to suggest new vocabulary terms.

- Review form: "Term not in the list? Propose a new term" (term, type, definition,
  closest existing terms from the vocabulary, required rationale of 30+ chars).
  Existing terms are rejected client-side; Enter never submits the review; the
  proposal never adds a label to the review.
- Operator: "Term proposals to review (N)" button on the review page header and
  "Review term proposals" in My account; Pending/Accepted/Declined tabs; accept or
  decline with an optional note. Contributors see their proposals and decisions in
  My account. Accepting records a decision only; vocabulary, AI records and saved
  reviews are unchanged (asserted in DB test).
- DB: `supabase/term-proposals.sql` = migration
  `20261208120000_add_term_proposals.sql`, SHA256
  `109a4e5fd88ba0294bf03cfc1a14fce6cb1d5a866a3a7b9a8a7a303ca2d62e89`. Private RLS
  table, no direct grants, 4 authenticated RPCs (`propose_term`,
  `my_term_proposals`, operator-only `term_proposals`, `decide_term_proposal`),
  idempotent request IDs, one pending copy per user/term, 20 pending cap.
- INSTALLED in hosted Supabase Dec 8 with David's approval: rollback rehearsal
  (table + 4 functions created, then nothing left), then migration plus history
  row in one transaction. Read-only check: history SHA256 matches the file, RLS on,
  no direct table access, anon denied, pool 20/tasks 1/human saves 0/operators 1
  unchanged. Added to `supabase/hosted-migration-map.json`.
- Tagging form now groups selected labels by type (Processes, Principles,
  Measures, Phenomena, Models; empty types show None); search list and other-AI
  suggestions show each term's type. Display only; saved values unchanged.
- Checks: DB 24 new assertions plus existing suites pass (run with
  `LC_ALL=en_US.UTF-8`; the older coding-concurrency script needs `rg`, which is
  not installed here, and fails for that reason). Worker 48/48, npm 335 pass/0 fail,
  four browser suites pass.

## December7 (later) — auto-advance and remembered article window

- Confirm, Save changes and Can't assess now load the next article directly
  ("Saved and credited. Here is your next article."). No receipt screen.
- Links-only articles: a compact bar offers "Beside this form" (side window, left
  half of screen) or "In a new tab". The choice is remembered in localStorage
  (`catalog-article-reader`, only that key) and the same window/tab is reused, so
  each next article loads there automatically.
- Reuse required changing `Cross-Origin-Opener-Policy` from `same-origin` to
  `same-origin-allow-popups`; `same-origin` severed the page's handle once the
  window loaded a publisher page. Tradeoff: an opened publisher page can see
  `window.opener` and could navigate this tab (reverse tabnabbing). Pages opened
  are only the pinned publisher/DOI/PMC links.
- Checks: npm 336/334/0 fail/2 skips; four browser suites pass; reuse verified
  in both modes against the local preview with real pilot links (stubbed pages).

## December7 (later) — passwords and a no-login local preview

David asked for passwords instead of email codes, and a local view without login.

- `npm run demo` (tools/demo-local.mjs) serves the built site at
  `http://127.0.0.1:54198/?validate=1` with no sign-in, no hosted database and
  in-memory saves only. It uses the 20 pilot articles and original A/B
  suggestions from the private local manifest. A banner states nothing is saved.
- Email + password sign-in and Create account are now the main dialog. The email
  code flow remains under "No password yet, or forgot it?". My account has a
  "Set password" form. Routes: `/api/auth/password`, `/api/auth/password/set`;
  password 8-72 characters; tokens never returned. pilot-local restricts the new
  route to the same approved address and was restarted (PID 14083) on 54197.
- With David's approval, David ran `supabase config push` from the one-line
  config `/tmp/aa041c1b-authcfg` (declares only `auth.email.enable_confirmations
  = false`). A read-only `config diff` afterward shows 0 updates; the 12
  undeclared hosted values are unchanged (OTP length 8, max frequency 1m, site
  URL, MFA, pooler, storage). Password signups now get a session with no email.
  Tradeoff accepted for the pilot: signup does not prove address ownership.
  Turn confirmations back on once a sending domain and SMTP provider exist.
- Checks: npm 336/334 pass/0 fail/2 skips; four browser suites passed.

## December7 — links-only reader fix, backup check, pilot release candidate

Work done in worktree `campus-worktrees/aa041c1b` (branch `campus-agent/aa041c1b`),
which mirrors the main checkout's uncommitted state; the main checkout was not
modified. Patch of these changes: `docs/launch/dec7-changes.patch`.

Demo restarted on the same origin `http://127.0.0.1:54197/?validate=1` (it was
not running after reboot). The pinned Supabase CLI v2.117.0 was restored from the
official release; archive SHA256 matched GitHub's published digest
`c8a298065b374836a42945f5d78ab9348d328bcfd099c14d3e5b0b537791209b`. Saved CLI
login reused; no new login, inbox access or code request.

Reader defect fixed: every pilot article is links-only, and the publisher hosts
refuse framing (checked by response headers: PMC `X-Frame-Options: DENY`; Europe
PMC and ScienceDirect `SAMEORIGIN`; doi.apa.org 403). The embedded frame showed
only an error for all 20 pilot items. For links-only articles the form now shows
an "Open article beside this form" button that opens the publisher page in a
separate window on the left half of the screen (noopener, noreferrer), plus a
new-tab link. Licensed source text is still shown inline. No proxying or header
changes. Also fixed singular/plural totals and grouped the header buttons.

Hosted read-only check (read-only transaction): 20 pool items, 1 task, 0 human
saves, 1 account, last sign-in 2026-12-05T01:31:46Z. Real save/credit acceptance
is still pending David.

Provider recovery: `supabase backups list` shows daily physical backups, 7 kept
(2026-11-30 to 2026-12-06), PITR disabled. The privacy notice now states daily
backups kept about seven days. No restoration was performed: a logical dump needs
the database password, and a physical restore targets the live project or a new
paid project. Operational log retention (Supabase, Cloudflare) is not yet verified.

Release candidate: new Wrangler env `pilot` (workers.dev, live mode, validation on,
coding and GitHub off, PRIVACY_READY=true as a pending operator attestation, new
AUTH_LIMITER namespace 29120903). `deploy.mjs --check --env pilot` passed; nothing
was released. Student signup still requires custom SMTP (the built-in Supabase
sender only reaches project team members, about 2 per hour).

Checks: npm 334 total/332 pass/0 fail/2 optional skips; all four browser suites
passed, including a popup test confirming the article URL and a null opener.

## December6 — simple confirmation flow installed and demo running

David's latest request supersedes the detailed validation questionnaire below.
The current assisted data-entry UI shows an article reader beside editable,
prefilled labels and article type, optional notes, **Confirm / Save changes**, and
**Can’t assess this article**. The A/B chooser, support/limits panels, mandatory
source questions, individual AI feedback and rationale/exposure questions are gone.
Exact original A supplies the initial values; other AI label suggestions can be
added individually. Original A/B bytes are retained, not merged or rewritten.

Quick decisions use a separate `quick_validation_v1` JSON shape and RPC
`save_validation_decision`. They record AI exposure and `source_access=not_reported`
for ordinary saves, never invented reading/coverage, full-text evidence or A/B
scientific evaluations. Confirmed/changed compares label terms and article kind
with A only. Existing detailed assessment APIs/validators/history remain intact.
Private ownership, source/version binding, immutable history, idempotency, one
credit per task and withdrawal guards remain enforced. These are assisted human
label decisions, not new independent AI assessments or scientific gold labels.

Migration20261205183816 was rollback-rehearsed and committed Dec5, independently
verified again Dec6. Exact SHA256
`1fec47c9d7e618d2d9108f1e1a72132f9d54c7b1fa3aaecda97282b42861ef9b`.
Hosted20 items/40 unchanged originals/20 enabled pool bindings/one resumable task/
zero human saves. Canonical article fingerprint unchanged
`0561ad95f8cf1adc20f694de289647b25f72369952f5f608d1fa41856be542e7`;
raw AI aggregate (concatenated review_bytes ordered binding/pass) unchanged
`b4ba6467429c7093df757403c4f7f16153861e87c3628f2a30efc8b353ef72b8`.
Authenticated-only new RPC grants and exact migration-history bytes verified.
Private receipt: `evidence/quick-validation-20261206.json`. Its rollback/commit
summaries are reconstructed from observed Dec5 results; Dec6 native verification
and advisor findings are retained. Temporary Dec5 scripts were cleared on restart.

Current demo: `http://127.0.0.1:54197/?validate=1`. Native Node PID1983/session77498
started Dec6 after proving the old port idle. The temporary pinned Supabase CLI
had been cleared; restored the same official v2.117.0 binary, without new login,
key creation, inbox/browser access or extension. Frontend assets hash-match dist;
HEAD on new decision route returns405/Allow:POST, proving new backend loaded.
Preserve this origin/cookies. No public deployment or registration change.

Source text displays only with recorded redistribution permission. Otherwise a
sandboxed HTTPS article frame is offered with a new-tab fallback; publisher
CSP/X-Frame-Options and browser third-party restrictions remain enforced. No proxy,
header stripping, source identity edits or fabricated source text. Actual pilot
items are links-only; not every publisher will permit same-window display.

Checks: full npm334/332pass/0fail/2 optional skips on Dec5; Dec6 focused Worker58/58
and all four browser suites passed. Quick PostgreSQL16 assertions plus existing
39 validation/26 moderator/44 coding/15 missing-URL and concurrency checks passed.
Final desktop screenshot inspected. Manifest file SHA256
`72ee80837dbb8d914cb21ffedbb0722724cd8e3635be4f7cd622c578385697e6`;
snapshot `sha256-3b725ab67576aac7d78e4a964b509cad1e16efb8dfe3e109f76f4b07671403e3`.
Security advisor returned30WARN (4 anonymous public read RPCs,25 authenticated
RPCs,1 preexisting leaked-password protection setting). This is not a zero-warning
claim; prior INFO private-RLS findings are not included in that returned set.

Public staging remains the old read-only deployment. General student email/SMTP,
provider recovery/retention checks and real human acceptance remain public-launch
gates. No assistant-submitted human judgment. No schedules or completed runners
restarted. Developer transfer notes: `docs/launch/developer-handoff.md`.

## December5 — direct reviewer form and readable article links fixed

David rejected the AI starting-proposal chooser and reported that source opening
showed raw PubMed XML. The chooser is removed: article/AI suggestions and an
editable **Your decision** form render immediately. A remains an unchanged
automatic edit/comparison reference for the existing save contract; no reviewer
selection is inferred, no A/B originals merged/repaired, and both original
suggestions/disagreements and explicit human A/B evaluations remain visible.
Saved reference metadata is retained in detailed history, not the main workflow.
Scientific validators, source-access requirements, immutable receipts and credit
semantics are unchanged. No hosted DB changes or human judgments were made.

The exact reported article000740ed-5afd-41c2-b5fd-196c176c8c8e had both the valid
citation DOI10.1016/j.beproc.2020.104103 and a collected efetch XML URL containing
PMID32165180. The UI incorrectly prioritized the collection URL. Reader navigation
now prefers the pinned citation/publisher/DOI link. Source-only unambiguous NIH
efetch/esummary IDs map to the matching readable PubMed/PMC record. Multi-ID,
duplicated-parameter or unknown database queries are not guessed. Original raw
source URLs, evidence hashes, citation IDs and imported scientific bindings remain
unchanged. Ordinary article popup navigation uses the same reader-link helper.

Checks: five new navigation unit cases plus ten integrity checks passed; npm332
total /330pass /0fail /2 optional network checks skipped. First browser run caught
the auto-rendered editor being created while the load flag was still busy (caption
remained "Save my validation"); load flag timing was fixed, rebuilt, and all four
browser suites passed, including desktop/mobile direct form, safe source popup,
PubMed fallback, original-byte confirmation, five label kinds, saves/credit,
stale/withdrawn tasks, source rights, session races, XSS and moderator workflows.
Latest mobile screenshot inspected in `test-results/validation/`.

Final local manifest
`af6c052c6e5e7c48266927f8d0332688f0e61432c84857c74eb81fb537719648`,
snapshot `sha256-408af47d4074a2fb4d347ca2437c92b4c8bfc822685125a4f23ecdfffd1a9a4f`.
The existing live loopback server's three updated frontend assets were fetched
and byte-hash matched to dist. No server restart/origin change, browser access,
extension, inbox access, new login or code request. David should refresh the same
pilot tab after preserving any unsaved notes. Public staging remains unchanged.

## December4 — verified pilot account, operator role and20-article pool ready

David had already completed the pilot sign-in before closing his tab. A fresh
read confirmed one nonanonymous, email-confirmed Auth account and a real sign-in
at2026-12-05T01:31:46Z. No new code or sign-in is needed solely because the tab
closed. Use the same Chrome profile and existing loopback URL below. Inbox access
and extension reconnection remain prohibited by David's explicit correction.

Hosted moderator migration20261205010618 is now committed and independently
verified, exact source SHA256
`8d7b08a2c09c32f2ac693f378f472c9970d678f0269fdb97bb1eb3a3554701cd`.
The independently read, actually confirmed Auth UUID was bootstrapped as the sole
operator, per David's decision. Original history mapping is preserved in
`supabase/hosted-migration-map.json`. Schema rollback rehearsal and independent
restoration check passed before commit. Private RLS table/client grants, five
authenticated RPCs, fixed search paths and operator identity were independently
checked. No email/name/metadata-based client role inference was added.

Twenty pilot items/40 unchanged independent original A/B assessments are imported
and20 pool bindings enabled. The combined6.75MB rehearsal was rejected HTTP413
before execution; exact attempts remain preserved. Recovered via a small schema
transaction, a bounded three-item rollback rehearsal, and seven serial private
import commits (3,3,3,3,3,3,2), keeping the pool closed until all20 were verified.
No judgment/identity/source/method bytes were altered to fit request limits.
Native byte-hash proof for all40 originals:
`dcb9c6ef840a248ab9a090f3ba0e35885ea789ab8afba4bf3a81020fec16b3b9`.
Canonical article fingerprint remains
`0561ad95f8cf1adc20f694de289647b25f72369952f5f608d1fa41856be542e7`.
Zero source-text copies, assigned research tasks or human assessments fabricated.
Complete native receipts: `evidence/pilot-activation-20261204.json`.

Security advisors completed:46 findings,17INFO private-RLS/no-policy,28WARN
intentional public/authenticated SECURITY DEFINER boundaries and one WARN for
disabled leaked-password protection. The latter is a provider configuration
follow-up, not a zero-warning/security-complete result. Email OTP is the pilot
flow; no password-protection setting was weakened or silently changed.

Next human action: reopen `http://127.0.0.1:54197/?validate=1` in the same Chrome
profile, review one article with truthful source access, then save/check credit.
The account should retain its cookie session. Do not request inbox access, new
connections or another code unless a real session failure requires it. Native
server session98283 remains active; do not restart/change its origin during this
pilot. Real first review/save/credit is still pending; the assistant must not
claim source inspection or submit a human judgment on David's behalf.

Public staging remains the old read-only deployment; no production/public
registration activation. Broader student email delivery requires approved custom
SMTP (built-in service is team-only), provider backup/log retention verification,
the password-protection follow-up, real reviewer acceptance and a reviewed release.
Do not recreate schedules or restart completed corpus runners.

## December4 — email templates saved; user enters pilot code; no inbox access

IMPORTANT: David objected to the attempted Gmail connection/browser access and
removed the Chrome extension. Do not access Gmail/inboxes, request another Gmail
connection, reinstall/reconnect the extension, or retrieve his authentication code.
The connector returned no mailbox data; browser inbox access was denied. No email
messages were read. David will enter the code directly in the pilot page.

After David signed into the correct Supabase browser account, target project
access was verified. Both Magic link/OTP and Confirm sign up templates were saved
with the prepared `{{ .Token }}` email-code body and provider success notices.
Original observed template values and changes:
`evidence/auth-template-setup-20261204.json`. OTP length8/expiry3600 seconds,
confirmation on, anonymous sign-in off, custom SMTP off; no such flags changed.
Built-in SMTP only delivers to project-team addresses and is not production-ready.
No custom provider purchase/account or SMTP credentials were configured.

Temporary loopback pilot `node tools/pilot-local.mjs` is running in native exec
session98283 at `http://127.0.0.1:54197/?validate=1`. It reads only the existing
modern publishable key through the working CLI without printing credentials,
binds127.0.0.1 only, uses the real Worker/Supabase SDK and local rate limiter, and
restricts OTP requests/verification to cox.david.j@gmail.com. This is a temporary
acceptance harness, not a Cloudflare-runtime emulation or public deployment.
Server was freshly verified alive with HTTP200 after the extension removal.
Do not overlap/restart it while the user's sign-in page is active.

One code request was submitted through the actual UI; the app displayed "Check
your email for the sign-in code." Account-specific rejection is intentionally
indistinguishable, so this does NOT prove delivery. No OTP has been entered, no
verified account/session observed, no live reviewer assessment saved. Ask David
to enter the code directly and report success or non-delivery, without requesting
inbox access or repeatedly sending codes. Public staging remains closed/unchanged.
Hosted moderator migration, verified-UUID operator bootstrap and20-article pilot
import/release remain unperformed. Do not manufacture human source-access claims
or save an assistant-generated judgment as David's human review.

## December4, later evening — operator decisions and moderator applications tested locally

David answered the five launch questions: he is operator/initial moderator; he
wants to appoint moderators and accept applications; live account/profile/public
attribution removal with scientific records retained under private audit IDs;
indefinite labeling/audit retention. Use cox.david.j@gmail.com for the pilot, one
of his expressly supplied test addresses. `operator-decisions.md` records the
decisions without publishing his other addresses. Earlier unresolved-operator
questions below are superseded. Indefinite retention does not mean forever
retention of account credentials/logs or that private audit IDs are anonymous.

Implemented locally: private operator roles; applicant-owned submission/status;
paged operator application queue; operator-only appointment/decline/revocation;
immutable minimal role audit. No self-promotion, appointment by moderators,
Auth-metadata roles or inferred email-to-UUID grants. Existing self-approval
prohibition and original scientific judgments remain intact. Account deletion
cascades application details; minimal role audit survives under private UUIDs.
The account UI exposes application/status or operator management as appropriate.

New CLI-generated migration `20261205010618_add_moderator_applications.sql` (UTC
filename; December4 New York) exactly matches `supabase/moderator-applications.sql`,
SHA256 `8d7b08a2c09c32f2ac693f378f472c9970d678f0269fdb97bb1eb3a3554701cd`.
It is a LOCAL candidate, not applied remotely and not added to the hosted map.
It starts with no operator and requires independently verified Auth UUID bootstrap.
Do not blanket-push migrations or invent an identity from email/display name.

Tests finished: npm327 total /325 pass /0 fail /2 optional network skips;
45 focused Worker tests passed;26 new actual local SQL assertions plus existing
39 validation/44 coding/15 missing-URL and concurrency/history passed. Database
logs `/tmp/catalog-coding-db.4E7IRI`. Built portal tests passed desktop/mobile
application, appointment/revocation, role controls and XSS plus all existing
catalog/coding/validation flows. Phone screenshot visually inspected under
`test-results/moderators/`. Local candidate manifest
`16945d9b9a553699f16914d40d9b4f0d0bcf6dc724c08110005eea64a48d383d`;
snapshot `sha256-38b227aa708a70d4661e2ba5c2a5c34a12e1b6f6beda7d3e1e263dcc8382852f`.
This candidate is not deployed; the prior verified read-only staging remains live.

Provider blocker is specific: Chrome's existing saved sign-in succeeded, but its
Optimized Self LLC account received "You do not have access to this project" for
`xwnyfpzepbwqnghsjqwm`. Do not repeat that sign-in or reset a working CLI login.
The target catalog belongs to the previously verified Principles and Processes
organization. A browser account switch to that project's authorized owner is
needed for email template/sender/retention settings and a real OTP pilot.
No provider settings, hosted moderator schema, account grants, pilot imports or
emails changed in this continuation. No test sign-in code has been sent yet.
Browser handoff tab1765489583 was marked for continuation; re-inventory if stale.
Public registration stays closed; no automatic schedules or old corpus runners.

## December4, evening — catalog comparison and real pilot import prepared

David asked to keep moving toward reviewer readiness ASAP. The read-only hosted
comparison is complete: all11,920 UUIDs present on both sides;11,888 citations
exactly equal,32 different;387 exclusion differences;10,942 exact-citation visible
articles eligible for further import review. Counts overlap and do not measure
scientific agreement. Native read-only receipt/source hash are preserved in
`evidence/hosted-catalog-comparison-20261204.json`. No hosted articles changed.

Prepared20 compatible articles with40 unchanged original validated A/B assessments,
actual reviewer/thread receipts and sealed current method/source bindings. Five
AI packets are full text and15 verified abstracts; pilot is links-only with no
source-text grant asserted, no assigned users and disabled pool. Current integrity
checks use the exact reviewed continuity baseline (not new primary verification).
Private durable manifest and summary:
`evidence/validation-pilot-20261204-manifest.json`,
`evidence/validation-pilot-20261204-summary.json`. These and the comparison receipt
are Git-ignored and excluded from public assets. Manifest canonical SHA256
`8d1e2f058549205e553bdf5e29d151c78c6d1e7ec1c40d883367dcedb45d23d6`.
Original rollback SQL SHA256
`e072eaef40e21a57b20a501e7dd8d507a5b695df4cf712bd976e24670932e956`
is in `/private/tmp/catalog-hosted-20261204/validation-pilot-import-rollback.sql`;
regenerate from the durable exact manifest if temporary files disappear.

Actual local pilot import/disabled-pool/rollback succeeded with zero accounts,
assignments or source copies; logs `/tmp/catalog-coding-db.2MlUa2`. The disposable
test harness supports `--pilot-only PRIVATE_MANIFEST`; it never connects remotely.
Three comparison unit tests and actual PostgreSQL Unicode/array/null formatting
checks passed. Full local coding/validation regression passed before the focused
real-pilot rehearsal; logs `/tmp/catalog-coding-db.Y7DEPn`.

Email OTP template prepared at `supabase/email-code-template.html`, not uploaded.
The provider dashboard required sign-in during read-only inspection; no browser
login was repeated and no Auth settings/email changed. Existing CLI authorization
still worked for the comparison. Provider template/sender/delivery/expiry and a
real account save/receipt/credit pilot remain unverified. One bundled question
asks David for actual operator/moderator and account/review deletion-retention
policy; no answer has been received at this checkpoint. Do not infer those facts
or set PRIVACY_READY=true. Staging and public registration remain unchanged/closed.
No hosted article import, pool release, real account or invitation occurred.

## December 4, 2026 — approved hosted setup and read-only staging verified

This entry supersedes the pending-deployment status below. David approved the
hosted setup and staging release with public registration closed. The approved
Cloudflare authorization was refreshed successfully with the same narrow
Workers Scripts scope; no further sign-in is needed for this completed release.
`node tools/release/deploy.mjs --execute --env staging --allow-readonly` exited0.
Staging URL:
https://catalog-of-behavioral-principles-and-processes-staging.behavioral-process-catalog.workers.dev
Worker version `cd086870-b396-4626-b1e9-539aa8290ed5`; manifest
`55a7e0fd35f8969c5486fb8773fa07ea9227dbdac8e03be673b9d09af87495ed`.
The source-matched snapshot publishes10,973 of11,920 source records,947 excluded.

`tests/hosted-preview.cjs` passed against that exact origin: byte-matched index
and detail, private/excluded paths unavailable, blocked account/contribution/
validation routes, desktop1440 and touch-phone390 rendering, map zoom/pan,
search, popups, closed validation UI and no page errors/overflow. Screenshots in
`test-results/hosted-preview/`; map desktop and closed-validation mobile inspected.
Evidence and observed native completion receipts:
`evidence/hosted-setup-20261204.json`. The initial sandbox DNS failure is recorded
separately from the successful approved network/browser run.

Hosted migration20261204121946 is installed and independently verified as recorded
below. No Supabase credentials are bound to staging: READONLY_PREVIEW=true,
PRIVACY_READY=false, GitHub/coding/validation false. Production and the older
preview were not deployed. No real accounts, emails, review-pool release, article
overwrite or human credit occurred. Public map markers remain the legacy snapshot
metadata, not an import or display of the completed private dual-review ledger.

Next: resolve operator/privacy/retention/moderation/rights decisions, reconcile
current article versions with the preserved hosted catalog, review specific pool
bindings, verify numeric-code email delivery and perform a real authenticated
reviewer pilot under separately authorized activation. Do not reopen public signup
or publish owner A/B/C ledgers merely because schema/staging checks passed.
Scheduled checks remain deleted; completed corpus work remains preserved.

## December 4, later — hosted schemas installed; staging awaiting deployment authorization

David explicitly approved hosted database setup and a staging deployment while
keeping public registration closed. Supabase CLI2.117.0 was restored from the
official checksum-verified release and reused its saved login; no Supabase login
was repeated. Target `xwnyfpzepbwqnghsjqwm` and the three old hosted migration
versions were verified against the exact local source hashes. Preserve the mapping
in `supabase/hosted-migration-map.json`; do not replay/repair those older versions.

New CLI-generated migration `20261204121946_add_review_workspaces.sql` is committed
and independently verified, SHA256
`27fecfa046fed0b8b0b4c8984ea606a5f1edefd1111fb76759fe292ce0a0170f`.
The exact reviewed DDL first passed a hosted ROLLBACK rehearsal and independent
restoration check. Eight new private RLS tables, nine authenticated-only review
RPCs, no client table grants, empty review items/pool, zero Auth users. Existing
11,920 articles/revisions /560 exclusions and content fingerprint
`0561ad95f8cf1adc20f694de289647b25f72369952f5f608d1fa41856be542e7`
are unchanged. Full proof: `evidence/hosted-setup-20261204.json`.

Security advisors returned14 private-RLS/no-policy INFO notices and23 warnings
for intentionally callable SECURITY DEFINER RPCs (four anonymous public reads,
19 authenticated-callable functions including those same public reads). Actual
grants, fixed search paths and identity guards were checked; this is not a claim
of comprehensive security or hosted Auth acceptance.

The separate `staging` environment in `wrangler.jsonc` is prepared with
READONLY_PREVIEW=true, PRIVACY_READY=false, coding/validation/GitHub false and no
Supabase binding. Preflight, ten focused deployment tests and Wrangler dry-run
packaging passed. Staging is NOT DEPLOYED yet. Cloudflare's expired login was
reauthorized, but the narrow legacy `workers:write` token cannot read deployment
resources; the API requires Workers Scripts permission. Complete that specific
authorization before deploying through the verified wrapper. Do not broaden to
unrelated provider scopes, enable registration or reset working logins.

The older hosted catalog and newer local catalog differ; no canonical overwrite,
AI import, validation-pool release or human credit occurred. Privacy/operator/
retention/rights decisions and actual hosted email/reviewer acceptance remain
pending. Scheduled checks remain deleted. Preserve completed corpus reviews.

## December 4, 2026 — account and AI-assisted validation workspace, local candidate

David requested easy account creation/sign-in and one-article-at-a-time AI-first
confirm/edit validation with labeling credit. Read
[validation-workspace.md](validation-workspace.md) and the newest verification
entry before continuing. `?validate=1` is implemented in the existing portal,
with email-code onboarding, explicit A/B starting proposals, editable scientific
assessments, truthful human evidence, next-article selection, immutable save
receipts, personal credit and optional public attribution. Saved work does not
automatically change canonical labels or become a gold/independent rating.

The new `supabase/validation-review.sql` remains a LOCAL candidate after the base
schema and `supabase/coding-review.sql`; no remote migration was applied. Its
owner-approved binding pool starts empty. Private owner A/B/C ledgers/residual
exports must not become student assets. Pool withdrawal or article exclusion
withholds citation/source/method/AI content even through old task links, retaining
only the account's own saved work/receipt. Source text still requires pinned
redistribution permission. Cross-workflow AI exposure is recorded before release;
later research baselines must disclose it without modifying older judgments.

Recorded checks: 324 automated passes (two optional network checks skipped),
39 validation SQL assertions, existing 44 coding +15 missing-URL assertions,
four new actual concurrency scenarios, existing coding concurrency/history tests,
and the built portal's desktop/mobile account/validation/research browser checks.
The final local snapshot digest and exact results are in verification.md.

`ENABLE_VALIDATION` defaults off. Existing privacy/read-only gates, operator and
rights decisions, live catalog-version reconciliation, reviewed import/pool
release, real email delivery and hosted authenticated acceptance remain pending.
No deployment, hosted writes, account enabling, real emails or push occurred.
Scheduled checks remain deleted. Preserve the completed December 3 corpus and
owner residual checkpoint below; do not restart old coding/supervisor runs.

## December 3, 2026 — C complete; human residual prepared locally

Read [disagreement-handoff.md](disagreement-handoff.md), whose newest entry supersedes
every older live-run, pending-count or supervisor instruction below. Fresh integrity
state: all 11,514 canonical articles have both current A/B assessments (23,028
originals); zero pending, stale artifacts or source-integrity holds. The blind third
pass is complete at 4,879 / 4,879, zero pending. Parent observed actual native exit0
and all recorded groups absent; no runner needs restarting for that completed
snapshot. Recount if new UUIDs or source/method versions arrive; do not freeze data.

Owner-only local export: 6,246 readable human-review cases (4,332 after C plus
1,914 other A/B concerns), 2,487 separate physical source-access cases and 547
provisional-match sampling cases. No canonical resolution or human/gold credit.
Durable exact artifact/verification checkpoint:
`evidence/dual-review/third-review/parent-checks/final-20261203/README.md`.
All original judgments, failures, native identities and source/method bindings are
preserved. The legacy baseline remains continuity only; source-access and student
operator/privacy/rights/actual identity/hosted E2E gates remain explicit limits.
Scheduled checks were deleted at David's request. Do not recreate them, revive old
supervisor HOLD/budgets, request routine escalated health checks, deploy, write
hosted data, enable accounts, send invitations or push. No such hosted action has
occurred. The local owner queue is not a student payload.

## December 2, 2026 — current blind C disagreement review

The A/B coverage milestone is complete; the active work is the separately authorized
blind third AI assessment and later human residual review. Read
[disagreement-handoff.md](disagreement-handoff.md) before acting on any older live
PID, supervisor recovery, pending-count or scheduled-check instruction below.
Scheduled checks were deleted at David's request. Preserve old supervisor HOLD and
budgets; do not restart monitoring or overlap a healthy C runner. The last closed
C snapshot was 891 of 4,879 selected assessments, with the queue continuing; recount
actual current state. Original A/B judgments and scientific criteria remain intact.

## December 1, 2026 — stable recovery from the stopped queue

This entry supersedes every earlier live-target recovery instruction. Reviewed
supervisor SHA256 `6d4e1fe129c2fe1bb90591db60c2704bfe342a867b4c2aaf33fe60bb5a7f1680`. The v6 acknowledgment is explicitly
IDLE ONLY: it does not depend on a reviewer remaining alive during an approval.
Read the actual native health/status before declaring monitoring active.

V4 installed successfully, but its exact live98203 target had exited before
activation returned, so it refused before changing old HOLD/budgets. V5 passed
review/tests but was never installed or activated. Runner31123 then completed19
contexts before two further hard timeouts. Native exit1 was observed December1
09:50:28UTC, after the final saved receipt; this is an observed upper bound,
not an invented exact process-exit timestamp. Both manual histories are preserved.

Parent freshly proved98203/all15 groups and31123/all21 groups absent and both
locks idle. The reconstructed histories identify14 complete+1 failed and19
complete+2 failed contexts, with280+380 unchanged valid final originals. Every
packet/source/method/seal and native-final/staged row was checked; failed drafts
remain uncredited. These reconstructed inventories are not raw final-owner
snapshots. Only the first owner's inode observations were preserved; the second
uses its actually observed PID/token/start, with no invented inode metadata.

The exact two private descriptors and old64-context HOLD/source/proof set are
required for one-time version3 acknowledgment `9e8c3823-dc60-40d8-a0a2-8f2733c65912.json`.
It archives the original HOLD/state/status/event plus both descriptor bytes,
charges historical starts10:08:17.844UTC and22:58:52.721UTC once each, and then
lets the normal reviewed monitor revalidate the last closed generic history and
reserve the THIRD charge immediately before its fresh normal runner launch.
Resource deferral does not consume that third charge. No manual bare restart is
needed. Lifetimetotal3 remains the limit; another failure after launch must HOLD,
not reset budgets or create a fourth unrecorded continuation.

CLI `--adopt-pid 31123 --adopt-token 13fe1036-5aff-4ef1-820d-e0cec7ae98be`
selects the exact LAST CLOSED identity only for this explicit idle acknowledgment;
it is not a claim that31123 is alive. Normal live monitoring uses actual current
owner identity, not those historic flags. Success is recorded by fresh native
`--health`, `supervisor-status.json`, immutable events and
`watchdog/hold-history/9e8c3823-dc60-40d8-a0a2-8f2733c65912/migration-receipt.json`.
Private accepted installation inputs: `evidence/dual-review/parent-checks/supervisor-20261201-v6`.
Never replay the acknowledgment, clear a HOLD or delete/reset retry history.

Fixed09:50 integrity counts:10,793A/10,773B/10,773actual UUID pairs of11,514;
741 articles still lack a pair, with721 A and741 B assessments missing. No stale
rows or source-integrity holds. Recount current state. Source-limited paired
empties2,218 and continuity-only readable sources2,893 remain explicit limits.
The exact legacy baseline is unchanged and is not new primary-source verification.
Student operator/privacy/source-rights and hosted auth/E2E gates remain pending.
No new source phase, scientific-method change, model/account change, deployment,
hosted writes, publication, account activation, OS service or push was authorized.

## November 30, 2026 — reviewed warning recovery and preserved HOLD

This entry supersedes the November29 supervisor code pin. Parent accepted
supervisor SHA256 `12bffae5aa1aced815f909a2c3eaeb0c46a06bd6a23ad9fe0bfccb2ee51bc992` after independent review,
synthetic tests and read-only checks against the actual closed64-context run.
Read actual native `--health` and current guarded owners before dispatch or
reporting live supervision; installation inputs are not liveness proof.

Supervisor76101 held at00:59UTC after runner70622 exited. The trigger was an exact
native stream-retry warning in completed context b246b897, whose20 unchanged
original rows still validate. Two other contexts really hit hard timeouts with
zero-byte answers and no final output. All64 packets were rechecked against
current source/method/seals;62 completed contexts preserve1,240 valid originals.
All66 old watchdog/owner/group probes returned ESRCH. No judgment was repaired.

The only general diagnostic exception accepts that exact recovered warning on an
otherwise fully validated COMPLETE context. Unknown/auth/capacity diagnostics and
the same warning on a failed context still HOLD. An explicit one-time operator
acknowledgment pins original state/status/HOLD event/budget, archived raw bytes,
three individually reviewed historical command/progress witnesses and the exact
new owner98203/token96a1779e-577f-40ac-949f-4c6461d95734/start10:08:17.844Z.
These witnesses never apply to future contexts, alter/stage drafts or provide hints.
The acknowledgment charges one failure continuation and retains lifetime/window
history; do not delete state, reset budgets or replay acknowledgments.

The final subprocess checks reuse only an already strictly validated prior-review
mapping for repeated conflict lookups, then restore a fresh global assessment scan
and clear source cache. All individual source/row/seal checks remain. A parent
read-only diagnostic was interrupted after redundant full scans; its original
helper/error is preserved. Actual64 validation completed within the unchanged20s
bound. No scientific validator, runner, model/account or method was changed.

Private installation/review inputs are under `evidence/dual-review/parent-checks/supervisor-20261130-v4`.
The acknowledgment is `15d369fd-7499-44a1-aa92-9a8ffc2c41fe.json` in `watchdog/acknowledgements/`;
its immutable activation history/receipt is under `watchdog/hold-history/15d369fd-7499-44a1-aa92-9a8ffc2c41fe/`.
Only a successful native activation receipt plus fresh coherent health establishes
adoption. Preserve failed activation artifacts and inspect rather than force retry.

The fixed10:29UTC integrity count was10,493A/10,493B/10,493actualpairs of11,514,
with1,021 pending in each pass, no invalid/stale rows or source-integrity holds.
Recount current state. Source-limited empty pairs2,218 and legacy continuity-only
readable sources2,893 remain distinct limits; no substantive or whole-corpus
completion claim. No new source phase, hosted writes/deployment/publication/push,
account/privacy/source-sharing activation or OS service was authorized.

## November 29, 2026 — bounded supervision repair

### November29, 22:43UTC — verified 10,033-pair checkpoint

The accepted fixed selection contains20,066 unchanged original A/B rows and
10,033 actual UUID-intersection pairs of11,514 canonical articles (1,481 still
awaiting a pair at this cutoff). Exact selected row/path/hash sets match between
the22:17:18 metrics capture and22:17:26 native-provenance capture. Later queue
work remains outside this audit and continues normally; recount current state.

Parent revalidated every selected row against current source/method bindings,
recomputed all225 per-label kappas and exact-set/Jaccard statistics independently,
and traversed1,146 target rows/85 closed native contexts, including the full1,142
new-original delta from the accepted18,924-row/1,558-context rebuild. All573
affected A/B pairs have distinct actual native threads and reviewer identities.
The earlier78-row proof was not used as an unaccepted chain. Rehashed59,779
base entries:59,776 bytes/hash bindings stayed unchanged; the other three are
only documented supervisor handoff/README/verification updates with preserved
before/after bytes. All37,054 delta input pins stayed unchanged. No scientific,
source, original-judgment or method mutation was excused as documentation drift.

Readable pairs n7,815: exact3,645/7,815; mean Jaccard378281937283/515480325360
(0.7338435992) across6,643 nonempty unions;1,172 both-empty sets. All225 kappas
retain n7,815. Actual readable abstentions increased from53 to59 (51 one-sided,
8 both,12 label disagreements); all59 remain in that denominator. Physical
source-limited empty pairs2,218 remain separate and are not fully tagged. Global
physical-source gaps2,487 and legacy continuity-only readable sources2,893 remain
unsolved access/provenance limits. Agreement is not accuracy or human validation.

Preserved305 valid originals from noncomplete contexts (294 partial/11 failed),
four unselected rejected originals, and five new closed zero-credit failed
attempts. Their nine raw JSON messages contain180 object occurrences/78 canonical
objects, not180 independent assessments. Seventy-three unique objects contain
affirmative arrays; five empty objects are not automatically progress placeholders.
Originals, serialization distinctions, failures and actual identities are retained.

The local supervisor76101 adopted executor70622 without stopping it; actual native
health was coherent/live at22:19UTC and fresh status continued at22:31UTC. These
are dated observations, not proof of current liveness. Read --health before any
dispatch. Its startup/ownership checks, persistent budgets and HOLD policy remain
active; the existing15-minute automation now also checks supervisor health. No
OS service/global setting was installed.

Private durable checkpoint: `evidence/dual-review/parent-checks/postreboot-20261129-224205`. It preserves exact current temporary
artifact bytes and their original-path/hash map, including reader failures and
corrections. It does not resurrect the lost November26 directory or historical236
FILE ephemeral copies; saved stdin/local flushing is not consumption proof.
The archive is owner-only, never a public/served/student payload. Operational,
native and rejected diagnostics never go to students/fresh coders even after
gates. Curated informed questions remain hidden until BOTH saved blind baseline
AND separate AI-only assisted judgment, plus source-rights/privacy gates.

New informed source-access case1565d5f0 uses the complete2,035-character mixed
unverified catalog paragraph/truncated identity-matched prior-work fragment.
Parent read both originals, full supplied text and six relevant codebook entries.
Five unresolved questions preserve source-span/target attribution, food/FI-role,
suppression comparison, count/time and duration boundaries. No tag/kind/source
repair, new primary verification, independent rating, human/gold or adjudication
credit was added. Parent qualifications avoid inventing a universal formal-ratio
requirement or inferring an absent procedure from missing excerpt parameters.


This section supersedes older live-run/watchdog instructions below. Lock safety
had been repaired, but a recovery watchdog was not active. A bare runner stopped
at15:34UTC after two hard timeouts; it was detected at18:17UTC. Its34 completed
contexts and all failed artifacts remain. A later bare continuation also timed
out; all recorded owners/groups were freshly proved absent before each resume.
Neither a watchdog implementation nor its preserved owner metadata proves a
live supervisor.

Use the reviewed `tools/dual-review/supervisor.mjs` and its README runbook.
Reviewed supervisorSHA256 `66c6c0020d7ecab54a896fefb99bc695f0b435a0e349141a071bc8f708902f95`. It can
adopt the exact existing healthy PID/token without interruption, then perform
bounded continuation for proved no-answer timeouts. It retains immutable events,
a ten-second status heartbeat, persisted lifetime/window retry limits and explicit
HOLDs. The source-only fresh A/B contexts, strict validators, methods, account and
model remain unchanged. The legacy baseline path remains
`evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json`,
rawSHA256 `fcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3`.
It is continuity-only, not fresh primary-source verification.

Read `evidence/dual-review/watchdog/supervisor-status.json`, `supervisor-state.json`
and the guarded executor/watchdog owners before dispatch. Use the pinned
supervisor's read-only `--health` inspection; do not overlap a live supervisor,
restart while it has a launch pending, infer absence from EPERM, or clear HOLDs
and retry budgets. A new or unclassified failure requires preserved diagnostics
and inspection. The scheduled task must flag stale/stopped monitoring as well as
failed coding. No boot service, sleep prevention or global setting was installed.

The entire former `/private/tmp/catalog-check-20261126` audit directory was lost
at reboot. Fresh November29 provenance was rebuilt from surviving canonical
packets/native execution/review ledgers: accepted cutoff13:02:16UTC covered18,924
original ratings/1,558 contexts/9,460 distinct native A/B pairs. Later private
incremental audits have separate cutoffs and acceptance status; do not pretend the
lost files survived, merge snapshot denominators, or infer scientific accuracy
from mechanical provenance or agreement. All temporary reports can be lost again.
Whole-corpus counts must be freshly recounted with integrity and the exact baseline.
Source-limited empty assessments are not fully tagged;2,218 paired physical-source
limitations and2,893 legacy continuity-only readable sources remain explicit limits.

No new source collector phase was authorized by this repair. Exhausted provider
lookups, identity conflicts, student operator/privacy/retention/rights/moderation
and hosted-authentication/E2E gates remain as documented. No deployment, hosted
writes, publication, account enabling, source sharing, global setting or push.
For user updates, reuse the prior three-card/two-progress-bar dashboard as a PNG
in chat. The inline viewer failed and the temporary local server was stopped;
do not start a server merely to show a status visual.


## November 14, 2026 continuation — supersedes older execution instructions

November 25,19:01 UTC — LATEST LIVE EXECUTION; MAINTENANCE HAS ENDED.
Parentaccepted lock safety c87b9414run/b9117b02watch/b33e6488Python/b248474bbridge.
Actual legacyowner85305/all22groups andwatch70301 freshlyESRCH-proved, own temporary
maintenance marker removed, exact-snapshot guarded stale reaper succeeded. Do NOT
restore oldmaintenance/currentownerJSON or unlink persistent guardfiles.
ONE NEW live PID10533 / unifiedsession38006 started18:57:16.916, stdin600/20/3/
exactbaseline/partial1. Three contexts e4867da3/4daaa2a5/e67f74dd show actual native
work events, no currenterrors. Ownerruntime nonce present, all3actualgroups durably
registered, pending_process_groups empty. Do not overlap/restart healthy work.
Guarded liveproof `parent-checks/20261125-lock-safe-resumed-owner.json` SHA
ef24241409d2116161ca472e1277f910c158f7b80b872e37f4e2a0882f243e61.
Recoveryreceipt `watchdog/recoveries/20261125T185716-6f2e3391-d152-4504-889b-b749ece9d0fc.json`.
No watchdog process was launched here; its preserved older lock metadata is not
liveness proof. No user-action signal approval was needed: oldprocesses were absent.

Parentacceptance `parent-checks/20261125-lock-safety-parent-acceptance.json` SHA
fb35d358b42ee424a7e8df55d3e9fa3722a1f4e654d26eee4be468ad5ec660b0.
Nineaffected suites194/194green, independent47adversarialchecks pass. Exact FILE
kernel/schema/prompt/reviewerArgs/scientificvalidators/methods/retrybudgets unchanged.
Original parent193/194failure retained: synthetic1s startup timer fired at0events,
prefixarrived1007ms, ordinary20minhardcap correctlyretained; outer12sfixture SIGTERM
caused130. ONLYtestfixture3s/20s bounds+strongerstartup/noharnesserror assertions
changed (test144d1227). Correctedparentlog76b9c217.../resultJSON retained. Runtime
safetyreports+trace copied durably under `parent-checks/lock-ownership-safety-20261125/`,
manifest1c5375b5... . Protected publication aborts/drains on owner I/O failure and
blocks ingestion; pre-spawn pending fence prevents unknownorphan auto-reap. Unknown
or malformed fences require inspection; never fabricate a PID/exit proof. Persistent
flock serializes COOPERATING PATCHED participants only, not arbitraryexternaldeletion
or a runninglegacyfinalizer. Use guardedinspect/reconcile and fresh actualexitproof.

Verified original BACKLOG milestone: ALL7848previouslyuntouchedpriorityarticles now
have BOTH current A and B assessments (missingA0/missingB0). Sourceaccess stilllimits
2218ofthese (553storedabstract/1665titleonly) to empty assessments, so this is NOT
substantive tagging completion. Other5630have readable suppliedevidence (5603verified
abstract/24OCR/3full). Proof `parent-checks/20261125-untouched-priority-coverage-both.json`.
Wholecurrent lastverified8599A/8595B/8595pairs of11514; pending2915A/2919B,
invalid[]holds[]. Pairedphysical-limited2218/readable6377. Remaininggrowingcorpus
continues sameUUIDqueue; no DBfreeze or source/judgment/citation/ID repair.

ALL17194selected current original rows mechanically provenance-verified across1146
nativecontexts and8595distinct A/B native-threadpairs; missing/conflictingproof0,
same-threadpaircollisions0/cross-assignmentreusedthreads0. Preserve297valid rows from
21noncompletecontexts (286partial/11failed), with realstatusunchanged. Initialaudit
falsevalid-only-path assumptions corrected honestly in v2, originalsneverchanged.
Summary `parent-checks/current-provenance-20261125T1849-v2/summary.json` SHA
4f22a38d15957fa67047bd1a0c3092bcc7d9c74de38a6c53184977d896946e8c;
46,305entrymanifest b3bd9ba426f8ca512ad4cd616684019e8a864de100a19cfda6754470640ad260.
Parentacceptance1817ffcc...; nativeprovenance is NOT scientificaccuracy/attention/
complete-reading/fullblinding proof. Selectedsnapshot only; laternewratings needaudit.
Nov22three-abstention informedQA36c94a3d... is retained owneronly after BOTH saved
humanbaseline+AI-onlyassisted, no extraindependent/human/gold/adjudication credit.

Candidate30 remains parentaccepted PRIVATE metadata-only planning, rightsallfalse,
no Auth/task/account enabling, source sharing, hosted writes/deployment/pushes.
Operator/privacy/retention/removal decisions and source-access gaps remain unresolved.
No sourcecollector active or neweligible savedpublisherroute; no blindproviderreruns.
Next natural resume uses accepted guarded stdin600/20/3/baseline/partial1. Preserve
all originaljudgments/failures/context IDs and never count source-limited empties as
tagged or declarewholecorpus complete from assessment counts alone.

November 25,18:39 UTC — LATEST: TEMPORARY SAFETY MAINTENANCE, NOT A LIVE RUNNER.
Actual owner85305 (startedNov25,13:12:13) and ALL22recorded groups are ESRCH-absent;
watchdog70301 is also ESRCH-absent. Preserved stale owner files remain untouched.
`executor.lock/maintenance.json` intentionally blocks new dispatch while a concrete
ownership/concurrency bug is repaired. DO NOT remove/ignore this marker or start
any runner/watchdog until parent accepts the patch and removes this maintenance.
Proof `parent-checks/20261125T1837-stale-owners-and-maintenance.json` SHA
f8b21f545d3b2cb3b8307199c2085df4b114efc66bf2666d299cb06566357a67.
No healthy process was stopped for this repair. Preserve actual incomplete receipts.
Three last attempts2557f2ce/34b270c3/316e9386 have ZERO-byte answer placeholders,
no turn.completed and no packet output, so ZERO recovery credit; retry fresh later.

Bug: Nov22 two runner incarnations were observed; old runner74405's finalizer
removed owner74697's directory, causing its receipt callback ENOENT. Original
scientific judgments are intact; strict ingestion prevented duplicate current rows.
The exact cause of second launch is not proven. Both blind owner write/finalize and
watchdog stale-snapshot/release races are being fixed with shared persistent advisory
flock, descriptor-relative operations, owner nonce/inode/hash binding and fresh
ESRCH-only rechecks under guard. Agent executor_lock_safety implements; independent
lock_safety_independent adversarial-tests. Current working-source patch is NOT YET
parentaccepted; no model calls/process/real-lock operations by either agent. No
scientific prompt/schema/criteria/method/FILE supervisor changes permitted.
After tested acceptance and fresh all-owner/group liveness proof, root alone can
remove maintenance and reconcile exact stale locks, then resume accepted stdin600/
20/3/exactbaseline/partial1. Never bypass unknown/EPERM liveness or a foreign owner.

18:34:46 integritystate8599A/8595B/8595pairs of11514canonical,pending2915A/2919B,
invalid[]holds[]. `parent-checks/20261125T183446Z-{state,compare}.json` SHA
aa34d3c35c5805f99d091007183d2acf65f2dbc3cedffd2cfab33b22a469e778 /
36723ac16f6ee614e93eb7ff0dfda65a54f44a78064f13702860a282b33bf65a.
Pairedphysical-limited2218 are NOT substantively tagged. Readable6377pairs:
exact49.6315%,986empty/5391nonemptyunions,Jaccard.728851950;225labelmetrics and
53readableabstentions kept separate. No accuracy or complete-corpus claim.
Candidate30 owner-only/local acceptance11a89cff... remains, no Auth/hosted/account/
source-sharing/privacy decisions changed. Providers/savedcleanroutes exhausted,
no sourcecollector/network/ID/citation/source/scientific/human modifications here.

November22,12:52UTC — LATEST CURRENT EXECUTION (supersedes older live PIDs).
NEW PID74405 / actual unified session82106 started12:49:56.261, accepted e939/stdin
600/20/3/exactbaseline/partial1. Actual work events in b9bdbaf2/8e77f7fd;363f3854
also started. Do not overlap/restart healthy runner. No executor or collector lock
existed before launch; old owner2493 and relevant groups were ESRCH-absent.
Nov16–18 sustained run retained380complete/7partial_rejected contexts;35failed
attempts preserved. Final Nov18 errors explicitly say USAGE LIMIT, availability
Nov21 7:33AM (timezone not asserted). NowNov22 availability passed, so resumed;
no purchase/reset credits/account/model/sign-in/global-setting change. Last failed
and unfinalized groups all actually probed ESRCH before this launch. Preflight
`parent-checks/20261122T1251-availability-resume-preflight.json` SHA
1b269d5f82783b350a63d627bff48888e35be8524c8c3ba41ce38e6d9fdabde5.
Current live owner proof `parent-checks/20261122T1252-live-stdin-restart.json`.

12:49:27 exact-baseline integrity state6138A/6118B/6118paired of11514canonical;
5376A/5396B pending; invalid[]/holds[]. Snapshots
`parent-checks/20261122T124927Z-{state,compare}.json` SHA
744d55cec2f406acb7e76ca35ffde6d4a47992fc366a5aa37a970fc11f56d9de /
0ad2bb573d116194350f6134b7e122cb01a261c85d18f29a077a2f9b0d06bff5.
Paired PHYSICAL-LIMITED488 cannot count as substantively tagged. Readable5630pairs:
2959exactsets (52.558%),869empty/4761nonempty unions,Jaccard.728899832,
all225per-label kappas/denominators.53readable coder-abstentions (46one-sided/
7joint/10labeldisagreements) stay in readable metrics, separate from488physical.
No scientific accuracy claim from agreement. Growing queue not frozen.

Candidate30 is ALREADY parentaccepted locally, superseding older 'preparing' text:
`student-preparation/candidate-review-queue-20261115T223630Z-30-e7532935-eda8-4d56-907d-5cc88dbbfc3b.json`
SHA9e128d876120674c641768df2bf6411106a7f86710696c4a3f787bf29b5f4ef1.
Parentacceptance `parent-checks/20261115T2244-candidate30-parent-acceptance.json`
SHA11a89cffbc1e6f2996470b5450158f1b8b65c0461ec1261b5c455e6d6438dfaa;
independent80449716.../authoritativev2e0ba7122.../298pins verified.28originalobjects
and omission limits byte-preserved; onlytoken674d9df3/newt6773fbf1 appended.
30pairs/60originalrows/34actualcontexts; row-provenance statuses49complete/7partial/
4failed are NOT60contexts. All individually valid originals retained, strict source/
method/native bindings verified.25abstract/2full/3OCR,14agreements/16disagreements.
Author whole-context-status assumption and independent exact-stage-spelling false
starts retained honestly; no scientific rows repaired. Metadata-only owner planning,
not public/served payload, source-sharing allfalse. OwnerQA hidden until BOTH saved
humanbaseline AND separateAI-onlyassistedsave; originalAI reveal afterbaseline only.
No Auth/task/account activation, hosted versions/import/deployment or human rows
created by this preparation. Operator/privacy/source-sharing decisions remain pending;
do not infer outcomes of the original Wednesday meeting or absence of other human work.

Sourcecollector absent. Prior PubMed/Crossref/PMC/local recovery phases and inspected
saved publisher routes exhausted their eligible leads; no blind retries or silent
citation/ID fixes. Physical globalgap2487 lastverified; new weeklyUUIDs join normally.
Keep accepted stdin600/20/3/baseline/partial1 at natural resumes, preserve strict
partial originals/errors/actualidentities; failed input cannot ingest. No source
clipping, forced tags, informed QA credited as B, hosted writes/deploy/pushes.

November 15,22:36 UTC — LATEST: STDIN DELIVERY ADOPTED FOR NEXT NATURAL RESUME.
Current10233/session16939 is healthy FILE mode; do NOT interrupt/overlap it.
Parent adoption `parent-checks/20261115T2235-native-stdin-parent-adoption.json` SHA
1c758e520d52db891cb076db27d1f359abc3bb763418b1c95d2c4f6d0acfe5c7
accepts exact e939 driver/1851helper after173tests, independent complete input audit,
actual native EX0/two distinctcontexts/all40unchanged strict valid originals and
ALL20suppliedabstracts/27096chars/40finalrows/85affirmativeclaims informed team QA.
First10report962dfd59... and last10a821aeb6... plus parent all40bindings31f9f5f7...
and selective2sources/4rows notes2725975a... are preserved. Parent read all informed
claim notes/questions; did not independently repeat every team source read.
No wrong-paper/fullbody substitution detected in these finals, but explicit source/
criterion issues REMAIN: Anewt training/test phase wording, Btoken missing individual
UnitPrice measure gap, inferred age/accumulation, operational/specificity limits.
No scientific answers corrected, gold/human/extraindependent credit or accuracy/
speed/capacity-improvement claim. Owner QA remains hidden until BOTH baseline+
AI-onlyassisted save, never fresh coders. Pilot was verifiedabstract-only; larger
fullbody/OCR/native-context sizes remain actual-use limits, never truncate sources.

After current actual exit/allgroups proved closed+exited/normal lock release, use:
`node tools/dual-review/run.mjs --batches 600 --size 20 --workers 3 --legacy-source-baseline evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json --partial-retries 1 --packet-input stdin`
Default FILE remains reviewed fallback for diagnosed real input/service problems;
preserve failures/originals/actualidentities; no model/account/global-setting changes.
Do not overlap or kill current healthy FILE to adopt the accepted input option.

22:35:38state2284A/2263B/2263pairs,pending9230/9251,invalid[]holds[]. State/compare
`parent-checks/20261115T223538Z-{state,compare}.json` SHA
6c9aafc4021ca5e0e06267f9fe1a04384139947846d434d6917174e38afd4368 /
07b92cf1aa7c5d5d364f86bbd8b97bfb55b0b23187bc4d1c3a66ae4b5d1cbc72.
Readable1172/2263exact (51.790%),352empty/1911nonempty,Jaccard.713792917,
225labelmetrics.23readableabstentions (22one-sided/1joint/5labeldisagreements),
ZERO physical-limited pairs. New pilot676231fd own-data uncertainty was fully QAed;
readable abstract is not missing physical source. Globalphysicalgap2487unchanged.
Sourcecollector absent; saved publisher inventory2619bf85... yields0clean new HTML
pilot under reviewed route, not universal source exhaustion. Candidate30 append-only
extension of28 is being prepared, NOT yet accepted/assigned/served; rights/auth/
privacy/hosted gates remain. Entire corpus NOT complete.

November 15,22:26UTC — LATEST: native STDIN pilot ACTUALLY EXITED0; all40original
A/B rows strictly validated/staged, both native groups closed/exited, normal lock
release. A e3b5 completed22:24:31.113; B f53f22:20:49.218 (receipt times). Distinct actual native thread IDs
and20rows each confirmed; no judgment repair. Exit proof
`parent-checks/20261115T2225-native-pilot-exit.json` SHA
631a62633964cb1c0769357d192c87c0e5eacb89ec313b8090938fe8049bc0c6.
Promptly resumed known default FILE600/20/3/exactbaseline/partial1 while source-claim
QA proceeds: NEW PID10233 / actual session16939, started22:25:35.770; three contexts
b7090206/dd6509fb/ed3589e7 active. Do not overlap/restart. Loaded installed e939.
Pilot strict state2264A/2243B/2243pairs,pending9250/9271,invalid[]holds[].

Independent INPUT-only audit0879ab118352568ccf6b3c675bd8638ddab8fe74ea24d97022b0a326efd8c85e
and exactserialization8810425c... pass both197452byte inputs,20complete sources/
27096sourcechars/exact current bindings/seals/schemas. New delivery artifacts0600,
execution/cwd0700; inherited originalpacketstore0644/0755 preserved/documented,
no blanket0600 claim. Local flush is not consumption/attention/scientific proof.
Crossref agent now checks first10sourcepairs/20finals; student agent last10/20finals,
ALL claims/criteria/coverage, owner-informed only. Parent separately verifiesall40
original bindings/staging and selectively source claims. SUSTAINED STDIN STILL
PENDING these results and parent review; do not interrupt current healthy FILE.

New OFFLINE saved publisher inventory rehashes5773receipts/1864completeprimary-URL
captures for1693UUIDs. Beyond exhausted3pilot origins, remaining observed leads are
HTTP-only, conflicting bibliographies, PDFs/notice collections or nonpublisher
Crossref links; ZERO meet reviewed clean HTTPS full-bibliography HTML route.
No new pilot proposed, no network/source/index/citation/ID changes or guessedHTTPS.
`source-plans/remaining-publisher-leads-103894d4-9b40-41d0-a5b9-8e807bf6bd5a/inventory.json`
SHA2619bf85b2becad5ff8f02e022fe4633543f12d83d62e7d16ae04a8408373a00.
This is limited to inspected saved leads, NOT all possible primary sources globally.
Physicalgap2487 and source/student/rights/auth/privacy/hosted restrictions remain.

November 15,22:13UTC — LATEST EXECUTION: bounded native STDIN pilot ACTIVE.
Old1682/session11295 ACTUALLY EXITED1 after fresh startup retryfed7759d timed out;
working07cdfd6c/c5d13d93 completed20each. All15oldgroups closed/exited, normal lock
release, none manually removed. Ten successful contexts retained200originalvalid
rows; five failed startup-only contexts retain originals and zero credit. Proof+
current20UUID selection: `parent-checks/20261115T2212-natural-exit-and-stdin-pilot-selection.json`
SHA023b4e5b814ebbca167a469818d2553bc68a201ac0f3f690a5fefd8aeedff06f.
Selected20current receipt-backed verified abstracts previously missing BOTH passes,
27,096complete sourcechars, untouched priority, no clipping or judgment inference.

New PID9745 / actual session18346 started22:12:08.530, installed e939/stdin mode,
--batches1/size20/workers2/startup-retries0/partial-retries0/exactbaseline/selectedIDs.
A e3b5dee5-21db-410c-818e-2dafb0698e6b and B f53f7f11-c191-42a6-9eeb-3347b3d63b4f
are distinct fresh contexts. Both private stdin inputs197,452bytes locally flushed;
this is NOT proof of CLI/model consumption, source attention, scientific accuracy,
capacity improvement or sustained-use acceptance. Do not interrupt/overlap.
Owner receipt `parent-checks/20261115T2213-stdin-pilot-owner.json` SHA
35dcefacd8e7819ce14fc674d7941f35f7e3a9fadca4c5ff3bff644489c4698e.
Student agent is auditing INPUT ONLY (no live answers/events); parent owns liveness
and outcome. Prior173tests/offline acceptance93461589 remain verified. Native final
outputs/delivery/seals/currentbindings/groups and ALL40final source claims still
require inspection before sustained stdin adoption. Preserve strict valid originals,
failed artifacts and true context identities; never repair judgments or share A/B.
If deepQA remains after actual pilot exit, promptly resume known default FILE600/
20/3/exactbaseline/partial1 while inspecting; no healthy restart for adoption.
No source collector or source/index changes. Provider exhaustion and source/student/
rights/auth/privacy/hosted gates unchanged. Whole-corpus completion NOT claimed.

November 15,21:57UTC — LATEST. Actual PID1682/session11295 remains running,
cached e8fca FILE mode. Fresh startup recovery298f B20 and75a1 A20 completed;
07cdfd6c now shows real work, with fed7759d/c5d13d93 started. Do not overlap or
restart.21:56:33 exact-baseline state2224A/2203B/2203pairs,pending9290/9311,
invalid[]/holds[]. Snapshots `parent-checks/20261115T215633Z-{state,compare}.json`
SHA c505e89f16b4253cb9f5b826e9bdca471da5d8702c8a79b30367c300edbbc504 /
f36cc13ec66b9efe6ce2ca06f31a6a00520b0e95d24807e726afc57798ebb9c4.
Readable1140/2203exact,342empty/1861nonempty,Jaccard.716221187,225label metrics/
22abstentions. Sourcecollector absent, baseline rawSHA unchanged; physicalgap2487.
Native stdin pilot still pending actual natural exit; e939/defaultFILE and parent
conditional pilot plan remain as below. No source/scientific/human/hosted changes.

November 15, 21:51 UTC — LATEST CHECKPOINT. Actual session11295/PID1682 remains
running; no overlapping runner/collector or lock removal. Loaded e8fca FILE mode
continues. Startup-only06aa cleanup was proved and fresh A d8fd completed20 at
this check; prior fresh B461f also completed20. New active contexts are75a1f88c,
298f5ccf and51fa69c5; first two show work events, newest has just started. Keep
healthy work running; stdin pilot remains pending at the next ACTUAL natural exit.
Parent owner/session/QA receipt `parent-checks/20261115T2150-live-and-owner-QA.json`
SHA89740251f92b770414fa8679658515d95ed915d59a32e84a4793c5c7e1ce733e.

21:49:24 exact-baseline state2,184A/2,183B/2,183pairs,9,330A/9,331B pending,
invalid[]/holds[]. Subsequent d8fd A20 completion is later than this snapshot;
recount rather than mixing asynchronous counts. State snapshot SHA
cf36bf374af6ffdc6b13140412cec917c0b0fb7f8ee2d90b2159a78ccc928701;
`parent-checks/20261115T214924Z-compare.json` SHA
9baa96641e447a95020a6a37fe627eec621a659fad2c68beff89a3b363cbbbf7:
readable1,130/2,183exact (51.764%),339empty/1,844nonempty unions,
Jaccard0.716168015,225label metrics and22abstentions retained. No physical-limited
paired tiers in this snapshot. Physical source gap2,487 remains unchanged.

Three new disagreement pairs received informed OWNER-only QA after BOTH A/B were
saved:5faa7f84/628fa6e8/639984d0. Complete4,395suppliedchars,6actualcontexts,
30originalaffirmativeclaims,3candidates,21existing full individual entries and
6explicit missing entries checked. Source/citation/method/seals/context bindings
preserved; parent rehashed all91pinned inputs and read all QA notes/questions.
Parent also independently read complete628fa source/bothreviews/three full entries.
Its acquired-history documentation is missing from the supplied abstract despite
a functional contingency result and authors' conditioned-reinforcer conclusion;
this criterion gap does NOT show a source contradiction or absence in the full
paper. Other scope/measurement questions remain for later owner adjudication.
No corrective labels, gold/human/independent credit, accuracy inference or queue28
changes. QA stays hidden until BOTH baseline AND AI-only assisted save, and never
enters fresh coder contexts or participant payloads. Private report
`scientific-qa/20261115-new-three-disagreements-e8ade485-a19f-4b13-89df-44d2aedc0e2b/informed-qa.json`
SHA5dc82c613b80d1bfc0488b6794cebd16ae2f7951b1011fcdf5dfd8155558a5ca;
fixedinputs SHAbc6767cabe92b1c92087307e4fda5797adfac86cea9e154496b4bff00e00a76f.
No source/index writes or provider reruns; existing rights/auth/privacy/hosted gates
stay. Installed e939/defaultFILE offline acceptance/pending native pilot plan below
remain current. Exact legacy baseline SHA was rechecked unchanged fcb3e3... .

November 15, 21:40 UTC — LATEST EXECUTION AND SOFTWARE STATUS.
Actual PID1682 / unified session11295 remains healthy, loaded e8fca FILE mode,
started21:20:36.857. Three initial B batches completed20 each; startup-only765fa
was proved cleaned up and fresh461f completed its20 unchanged rows. Three new
contexts deda9415/a9ea7ebf/06aa77d6 are running. Do not interrupt or overlap.
Old95370/session21584 ACTUALLY EXITED1; all seven groups closed/exited and lock
normally released. Five successful contexts retained100 original valid rows.
c77acb11 reported explicit selected-model capacity with native waits303/327/328s,
then hit the ordinary hard cap with no answer/output and zero credit. No quota,
authentication or model-change claim. Exact exit/resume proof
`parent-checks/20261115T2120-file-exit-resume.json` SHA
2f2540746c62815ce0abe7bd2725adf31c1cafc246ed2ba3ef62d5a9151d821d;
new owner receipt2121 SHA245702341bb1ba27953cba61dcaeb3dd19c88d21e19644ac2d7ce733bfc9686e.

21:38:00 integrity-enabled exact-baseline state2,164A/2,163B/2,163pairs;
9,350A/9,351B pending, zero invalid/stale reviews or integrity holds. Private
`parent-checks/20261115T213800Z-state.json` SHA
a96d15c2638e657d142e7d13ec48915ff7784dd5bfcd9f933dd66f10958dc517;
compare SHA26e140b312d0080732e80cc4b722fcac1f7ec942f71c719a95bae88ff78c09fd.
Readable metric1,121/2,163 exact (51.826%),338empty/1,825nonempty unions,
Jaccard0.716655974; all225label denominators/kappas retained,22readable abstentions.
Source limits remain2,487physical/2,893legacy continuity-only, not accuracy claims.
Source acquisition lock absent; prior provider requests exhausted, no blind rerun.

New stdin implementation is NOW INSTALLED but defaults to FILE. Running1682 retains
cached e8fca; no restart was performed. Installed driver SHA
e9393ae1f5d99cf3b49b5f3a22e960f0b08dd3194a27b6b32205ffb28bc898e4;
packet-input helper1851b74aaaa6f2e8a0edb9c9a0fbf3dff20b2a8ec7c496929d7fb98e048b95d1.
Parent OFFLINE acceptance and conditional next-boundary pilot plan:
`parent-checks/20261115T2139-stdin-parent-offline-acceptance.json` SHA
93461589dcdb1b137dc67eedafbd98d87167cf0603b919aeca826dbc6f6bbe5e.
Independent runtime report34a475... accepts exact e939/helper1851. Parent173/173
checks now pass (corrected log2130 SHA9fe4e746ee067f4f8c590e1c5a6a6e4d9cce2d661b95b0086230d3c337b6ad63).
Original post-install172pass/1failed test log726301... is preserved. The test-only
oracle had assumed the old exported supervisor; fixed test95cfe pins independently
derived original FILE kernel d20bbc... and tests installed default, no private fixture
dependency. Independent default7/7, override7/7 and deliberate corrupted-kernel
rejection pass. Addendum under stdin-delivery-independent-ed7b... has SHA
14f329cb49fd5d843380da5dace8cafb439f937eeb1b189e2c4ad15506d9f272.
No scientific/source/criteria/method changes or new model calls by software tests.

REAL STDIN PILOT HAS NOT RUN; SUSTAINED STDIN IS NOT YET ACCEPTED. At actual natural
exit, prove all descendants closed/exited and normal lock release. Select20 fresh
canonical receipt-backed verified abstracts with BOTH A/B still missing and exact
current bindings; preserve selection. Then the approved narrow runner may run
`--batches 1 --size 20 --workers 2 --packet-input stdin --startup-retries 0
--partial-retries 0 --ids EXACT_SELECTION` with the exact legacy baseline below.
Full plan/acceptance above. Inspect exact input/seals/delivery, native exits and
actual A/B identities, every final title/tier and all40final rows against complete
supplied evidence before sustained adoption. Pipe flush is not consumption/attention/
accuracy/capacity proof. No peer-output leakage, draft salvage or judgment repairs.
Do not pause/restart healthy1682 to pilot. If pilot/deeper QA cannot proceed, keep
known FILE600/20/3/baseline/partial1 work moving at the next safe boundary. No new
permission prompts while David is away; no permission bypass or model/account changes.
HUMAN57c6 remains accepted; queue28 rights/auth/privacy/hosted gates unchanged.

November15,20:48UTC — LATEST EXECUTION. Old93770/session94125 ACTUALLY EXITED1
after3e hardtimeout; final A01be completed20 and group95021 proved closed/exited.
All six old groups proved closed/exited, old lock normally released, parent removed
none. Five successful contexts retained100 original valid rows; failed3e has no
answer/output and0credit. Exact exit proof
`parent-checks/20261115T2047-e8fca-file-exit-resume.json` SHA
1e20ef0e3f91649e3e656f3deb51f9863f0c6db655db0be8bf5f3fbc8ace9c51.
Resumed promptly with known reviewed FILE-mode e8fca/600/20/3/exactbaseline/partial1:
NEW PID95370 / actual session21584 started20:47:46.035, three contexts active.
Do not overlap or restart. New owner receipt
`parent-checks/20261115T2048-file-runner.json` SHA
cb97896f19acc8041f92d2a054bbeb18ead2e54f1286cb9b0debe815fb175dd4.
Baseline rawSHA stillfcb3...; sourcecollector absent. No patch was awaited before
resumption. Stdin-input prototype remains OFFLINE, not installed/accepted/piloted;
live driver does not yet support that planned mode. Do not pass planned flags or
claim full stdin delivery. Pipeline agent owns new helper/tests/private proposed
driver againste8fca; student agent independently reviews supervisor/delivery/cleanup.
Require tests, parent review and inspected bounded real A/B pilot after actual
healthy exit before sustained stdin use. Preserve all scientific criteria, methods,
source bytes and actual identities; no model/account/global changes or truncation.
HUMAN57c6 supplement is accepted as below; student rights/auth/privacy/hosted gates
and source-provider exhaustion remain unchanged. Entire-corpus completion NOT claimed.

November 15, 20:45 UTC — LATEST. Actual PID93770/session94125 is DRAINING after
B3e30c9e2 hit the ordinary20minute hard cap at20:40:06.936. Its child/group93798
is proved closed/exited. No answer.json or packet output exists; zero scientific
credit. Three wrong-source JSON drafts in its event log preceded any file reads;
later it DID read its actual packet/evidence (24 command items). Preserve this
timeline: it is pre-read draft waste and failed completion, NOT evidence that a
final accepted assessment had no source access. Never stage the wrong drafts or
repair their titles/hashes. Two siblings ae833/973 subsequently read their own
sources and completed20 valid finals each with correct titles/tiers and abstract-
only coverage; six sampled final claims across three supplied abstracts showed no
invented full-body inspection. Other bed5/197 contexts also completed20 each.
ONLY A01be6765 (group95021, started20:36:22) remains working. Do not interrupt it,
overlap executors or remove its lock. Wait actual session exit/all descendants.

20:42:59 exact-baseline state2,084A/2,063B/2,063pairs,9,430A/9,451B pending,
zero invalid/stale reviews or integrity holds. State/compare snapshots
`parent-checks/20261115T204259Z-{state,compare}.json` have SHAs
a95a7d8f4b09c6d8373598dbd74ed56906a6591327f63c80403dc45c769036f8 /
4f57cd36a6c705c9eaeb3bfbd3315b2d29a6eff3fbca563c3c08364f0b192462.
Readable metric1,075/2,063exact (52.109%),322empty/1,741nonempty unions,
Jaccard0.718294956,225label denominators/kappas saved;22readable abstentions and
zero paired physical-limited tiers. Global sources/2,487physical limits unchanged.

HUMAN reporting supplement is now parent-ACCEPTED. Installed compare_human.py
57c6f4d42737d2d98bf6680a1c4ad83b9e734fcd65b8b83cb1bf4290faa612bf
adds separate readable-source baseline groups/counters, preserving every historical
field/metric and all18 original nonreport functions byte-for-byte. Both duplicate
sweeps precede eligibility. Rights, exact packet bytes/basis, currentness as of
owner export, task/identity/phase/exposure and all structural/duplicate guards stay.
No local-v1, assisted/exposed/external/stale or physically limited observations enter
the supplement. Readable tier is not adequacy/attention/accuracy or proof of blinding.
Parent46tests and independent28historical projections/four extra probes/known4row
kappa+Jaccard checks pass. Independent V1 SYNTHETIC input-capture had a shared-
citation aliasing error, retained as flawed; corrected V2 first replays all24 old
cases against frozen da99 source before comparing the candidate. No scientific
judgments or real human inputs were repaired. Final independent report
`parent-checks/human-readable-preservation-oracle-6a36d64a-d6a9-4acf-bb1c-9e12f1388b2f/independent-review-final.json`
SHA ae69b6dccb5fef6cb89907b858431e8d005f05d5926552764241b888dbd9d76d.
Parent acceptance `parent-checks/20261115T2033-human-readable-parent-acceptance.json`
SHA ac86dd1fd6fb7bf59ff56563b36bfb494fbce21d6e00e6e8ebb77c2514d153a4.
Actual no-supplied-data smoke output0600 has0human records/0newgroups/inputs[];
this is NOT a census of historical or hosted human contributions. Queue28 rights
remain false; no Auth/task/human rows or hosted activation were created.

Parent accepted read-only stdin-delivery PROPOSAL b8ca133391a3443a1d44809b199399726d071c9da4f569c66abd2e91e1e20039
at `pipeline-proposals/stdin-source-delivery-4fdd24ce-050f-4dfe-9ea3-5a12493026a9/proposal.json`.
Offline implementation/private proposed driver+tests is now authorized and underway,
NOT installed or accepted for real use. Aim: supply complete unchanged packet via
native CLI stdin additional context before first response, avoiding pre-read drafts.
Local exec help and fetched official noninteractive docs agree on prompt+stdin;
source text must not enter argv or be clipped. Preserve prompt/schema/criteria/model/
account/sandbox/identities and current methods; hash/save exact input privately and
record only honest LOCAL pipe delivery, never proof of reading/attention. Handle
EPIPE/backpressure/close/cancel/timeout/stdout/stderr draining/group cleanup; failed
or unknown delivery cannot ingest or qualify as startup retry. Initial flag
`--packet-input file|stdin`, defaultfile. No blanket zero-tool rejection (stdin-
supplied source can legitimately need no file tools). Independent review/parent
tests and an inspected bounded REAL pending A/B pilot are required before sustained
stdin use. Do not overlap/stop healthy work to pilot it. If implementation is not
ready at actual natural exit, resume known tested FILE-mode e8fca600/20/3/baseline/
partial1 immediately; do not wait for a patch. No new model calls by offline work,
provider reruns, purchases/account changes, deployment or user permission prompts.

November 15, 20:20 UTC — LATEST execution. New coding PID 93770 / actual session
94125 started 20:20:00.930 with installed e8fca... and the reviewed command below
INCLUDING `--partial-retries 1`. Three fresh contexts are active: 3e30c9e2,
ae833530 and 97384564. Do not overlap or restart. Actual old session93046 exited1
after the exhausted startup retry; both working siblings completed20 valid originals.
In particular, A5b6a recovered through native retry after its explicit model-capacity
diagnostic and completed at20:18; no account/model/settings change. Final7c/5b/98
groups are proved closed/exited and the old lock disappeared through the normal
finalizer. Parent removed no lock. Actual exit/resume proof
`parent-checks/20261115T2019-natural-exit-resume-proof.json` SHA
68a32b60b40d47cf114a61bb7dd0b29ba1d914935935ea73172759dd7b683a18;
new actual owner receipt `parent-checks/20261115T2020-new-runner-e8fca.json` SHA
7b2df0077f7cfc049d2410518186a41d491191b4752d54a46acca9a98ce22f80.
Old final integrity state:2,044A/2,023B/2,023pairs,9,470A/9,491B pending, zero
invalid/stale saved reviews or integrity holds. Baseline rawSHA still fcb3e3c2...
and source-acquisition lock absent. First actual automatic partial recovery has NOT
occurred; inspect its receipts if an eligible case appears. Installed default remains
partial0 for ordinary unflagged launches; this actual launch is explicitly enabled.
HUMAN reporting supplement below remains under local implementation/independent
review, not yet accepted. Provider exhaustion and student/privacy/rights/hosted
constraints remain unchanged; no completion claim.

November 15, 20:13 UTC — LATEST operational update. PID 87463 / actual session
93046 is DRAINING, not available for a second executor. Fresh startup-only B retry
7c56fe4f timed out normally at 20:08:26; its group 92341 is proved closed/exited.
The two other contexts 5b6a59ad (A) and 98b584cb (B) had real work and remain alive;
let them finish. No lock removal or restart before actual session exit and all
descendant proofs. The 20:04:09 integrity state is 2,024 A / 2,003 B / 2,003 pairs,
no invalid/stale saved reviews or integrity holds; snapshot
`parent-checks/20261115T200409Z-state.json` SHA
c581980b71522266f852e00f9ba1edb85fec5c9889ef425143293610fec68477.

ACTUAL model capacity (not account quota/auth) was reported by A 5b6a59ad at
20:08:59.806492Z: Selected model is at capacity. Native CLI is waiting its own
306.999746416-second retry, approximately 20:14:06.806 UTC. Do not change model,
account/settings, purchase/reset credits, kill working contexts or start competing
requests. Inspect later actual diagnostics/outcome before choosing next availability
retry. Earlier silent startup prefixes alone did not establish capacity. Original
diagnostic's keyword-only zero-capacity summary was a miss; it is preserved and
explicitly superseded by `operational-diagnostics/startup-capacity-addendum-20261115T201149Z-f6997863-3d0e-402e-9e82-9813eaf19db9.json`
SHA aa193d048c268aa58971916dc1c47a9ad19869c5a1b928461ee3635be08eef4a.
Full identities/seals/five retry links and 100 markers verified; 339 rows were
16 completed contexts of 20 plus one of 19, not 17 of 20. Two previous startup
retries genuinely completed 20 each. No actual partial recovery has executed.

The fixed 2,003-pair report below now has an independent exact audit of 4,006
original artifact hashes and all 225 kappas/denominators:
`parent-checks/agreement-2003-independent-ec5f3e35-3154-4075-80bd-40c56ad1e495/owner-report.json`
SHA ee4067843a6f88b7a8356869e5864db829b7ffa9d91de27f21dc5025102eeb59;
fixed manifest SHA 905cf21a0daa3e927b0de9b27dfa7446eebbb8419248626e5a4b28928e722c61.
Twenty later unpaired A rows excluded. New three readable abstentions are all
empirical verified abstracts: cat-owner scale 59d1cd75, hare grouping 59f0dc75,
trout orientation 5a45a9ab. Their scope/taxonomy/operational uncertainty is not
physical absence. Owner-only complete-source/six-judgment QA
`scientific-qa/20261115-new-readable-abstentions-22/informed-qa.json`
SHA a12a41eec1f3bf48a638d6b0b15b2fc20a0282cc6f3eb80c6d51660dc048a59c;
original judgments, prior19 comparisons and student queue28 unchanged. Hide QA
until BOTH baseline and AI-only assisted save and never show to fresh coders.

Independent authorized local work continues during the native capacity retry.
Parent identified analogous HUMAN-report outcome conditioning: old primary excludes
a baseline if human OR either AI chose insufficient_source, even with readable
authorized same-evidence text. Historical descriptive groups already contain metrics;
they are not lost. Parent accepted ADDITIVE reporting proposal
`pipeline-proposals/human-readable-source-reporting-20261115/read-only-design.json`
SHA 6c61429bd5187c31ed7a36c4a0aa10849a492cb111f70ddce4f1ca3e277968ef.
Implementation of separate readable-source baseline groups is now in progress;
NOT yet parent-accepted. Preserve every old field/validation/metric and all rights,
ownership, currentness, exposure, exact source alignment and duplicate guards.
No DB/Worker/UI/protocol/source/AI/human-row edits; real current instrument n=0.
Queue28 rightsfalse cannot populate authorized same-evidence comparisons. Existing
local-v1 self-named observations remain coverage-unconfirmed/descriptive. Independent
prechange da99d1... source/24-fixture oracle is preserved under
`parent-checks/human-readable-preservation-oracle-6a36d64a-d6a9-4acf-bb1c-9e12f1388b2f/`.
Inspect final hashes, focused checks and independent review before acceptance.
Installed future driver e8fca/default0 and next-natural-resume opt-in command below
remain unchanged; healthy/draining children must not be interrupted to adopt them.

November 15, 19:59 UTC — LATEST. Actual coding PID 87463 / session 93046 remains
running; do not stop, overlap or restart it. It still has loaded driver 91343...
and startup helper 7c45... from 18:56:50. Current state at 19:59:25 is
2,004 A / 2,003 B / 2,003 pairs; 9,510 A / 9,511 B pending, no invalid/stale
saved reviews or source-integrity holds. Exact-baseline state
`parent-checks/20261115T1959-final-state.json` SHA
3214a8202e67bcbb62bb7412400796c351e826e87d99ea8896f7c1662e8d8f5d.
Compare `parent-checks/20261115T195843Z-compare.json` SHA
143e114abbdacb0b9c5ca20b2e83eecf460a8f60e06daa969e85ef629586686c
has 1,037/2,003 exact sets (51.772%), 314 empty unions / 1,689 nonempty,
Jaccard 0.715157796 and all 225 per-label kappas/denominators. It retains all
22 readable-tier coder-abstention pairs (21 one-sided, one joint, five label
disagreements); zero paired physical-limited tiers. These are not accuracy or
random whole-corpus estimates. The preceding 195843Z state had 1,983 pairs while
new ratings arrived between independent reads; retain both originals. Latest state
above confirms 2,003. Global sources remain 6,134 modern receipt-backed higher-tier,
2,893 legacy continuity-only and 2,487 stored/title-only; no new promotion/collector.

Bounded partial recovery is NOW parent-accepted and installed for FUTURE launches,
default OFF (`--partial-retries 0`). The exact proposed driver e8fca487c9ed4773d360d47cbf323a644569b290bc7e6a64f204fd85700d4225
is now `tools/dual-review/run.mjs`; current PID 87463 retains its loaded old code.
Next NATURAL resume, only after actual owner/descendant exit proof and normal lock
release, is parent-authorized to use:

```sh
node tools/dual-review/run.mjs --batches 600 --size 20 --workers 3 --legacy-source-baseline evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json --partial-retries 1
```

Verify that baseline still has reviewed raw SHA
fcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3.
The driver pins that file once at launch and passes a constant expected SHA to its
Python children; new helper f27b6e753aab6c8a0aa0c93aa328feccf6c8396e62f5351f384cdb64e2c91ed6
securely rereads it at every partial guard. This fixes the earlier e8dae cached-
baseline gap. Strict public validator remains 6cdbb7...; no scientific rule relaxed.
Node helper 428eca1c22e66ff605b04c3c043a8aed5ee7f5861a924d660c8b583a396a97bb
uses the reviewed shared-budget candidate 407c9...; original startup helper 7c45...
was NOT replaced. No third context, judgment repair, answer hints or forced tags.
Only one duplicate-term rejected row after 19 unchanged valid originals in a
complete distinct-UUID 20-row answer qualifies. Unknown diagnostics/failed commands
stay held. Actual old 2ab remains ineligible; its original artifacts are preserved.
Live/unknown group probes retain actionable owner locks without editing historical
receipts. First eligible actual partial recovery still needs receipt inspection;
none has executed yet. The only prompt addition is a 163-byte packet-field-shape
hint, following a 10-context/101-command audit; scientific instructions, schema,
reviewer arguments, supervisor and dispatcher remain unchanged.

Parent post-install 137 Node tests and final 40 Python partial tests pass, including
27,000 strict-validator combinations / 264 edges; original 21 review tests pass.
Independent 98 Node tests plus 14 baseline / 15 other Python / 18 Node adversarial
probes found no unresolved blocker in the accepted scope. Actual temporary argparse
CLI, strict fresh-row ingestion, cross-family budgets, baseline/source races,
native group probes and actual driver owner-lock callbacks were exercised.
Parent acceptance `parent-checks/20261115T1959-partial-parent-acceptance.json`
SHA 319c701a07545cb3e801ae4f1a08eb20a2bb6f366abfb1bfe36f30dd3341323c;
independent report `parent-checks/20261115T195642Z-independent-partial-retry-eb6867e7-b500-499d-8838-8b96a9584b59.json`
SHA 42bb90da79150958d3b24eb5aaf49c164672179fffa2a81c48ade20b5f1c6263.
Full author freeze `pipeline-proposals/partial-retry-final-freeze-b7853d91-9057-4604-af6b-cf38abee101d.json`
SHA d362bf16804361fb8d24e24f8c41d8e9d7e051eb03b224bc1ff51f9fe1245fa1.
Earlier proposal-only/default/final-snapshot records are preserved and superseded.

New informed OWNER-ONLY QA of 53050694 read the complete 1,628-character abstract,
both actual A/B judgments, global rules and 13 full criteria entries. Five questions
cover compound components, extinction process/measure attribution, learned-function
history and missing measurement detail; no direct opposite-to-source assertion
located, no gold/error-rate claim. `scientific-qa/20261115-53050694-owner/informed-qa.json`
SHA 53ac937fb2e1cfcd4539d76b2028873e440f4428ac6edbb9972995a0dfff1b51.
Never expose this to fresh coders or before BOTH human baseline AND AI-only assisted
save. Original judgments and student queue 28 are unchanged. Provider exhaustion,
source-sharing rights, operator/privacy decisions and hosted-account/deployment gates
below remain in force. No purchases, account/model/global-setting changes or new
permission interruptions. Continue coding; completion of the entire corpus is NOT claimed.

November 15, 19:40 UTC — LATEST CHECKPOINT. The actual session 93046 remains
running under PID 87463; do not overlap or restart it. Integrity-enabled state at
19:37:16 is 1,924 A / 1,923 B / 1,923 current pairs, with 9,590 A / 9,591 B
pending and no invalid/stale saved reviews or source-integrity holds. Private
`parent-checks/20261115T193716Z-state.json` SHA
13cbd9f9dd1b5da7a147babb64c1cef41f38c9422409e4cde15e286d1a12473a;
matching compare SHA cab3713211beec1b0eb6ecab00031c4ef05d6b2a4f773aac7d713ddf47812e8f.
Readable-tier exact-set agreement is 993/1,923 (51.638%), with 302 empty unions,
1,621 nonempty unions and mean Jaccard 0.713243791. All 225 per-label kappas and
denominators are saved. The same 19 readable-tier coder-abstention pairs remain
included in that metric; zero paired physical-limited tiers. Agreement is not
accuracy. Global physical source limits remain 2,487; no new source promotion.

The bounded partial-retry proposal below is now under OFFLINE implementation and
independent adversarial review, rather than proposal-only. It is NOT activated.
The production driver remains 91343b1335fd18976bd2701b568e18c456ea5f0a0ccd78e9316c3811927e5748;
production startup helper remains 7c45c619195658a00c5607242bb598258bd7f71e7ccb18329653696739d15853.
The separate `startup-retry.candidate.mjs` / `partial-retry.mjs` are not imported
by that driver. Do not install an integration patch or change defaults without
parent review of final frozen files, focused tests and independent findings.
The only intended new automatic case is exactly one duplicate-term invalid row
after 19 unchanged valid originals from a complete distinct-UUID 20-row answer.
Require full later-criteria checks, clean diagnostics, actual exited groups,
current selected bindings, a fresh blind single-source context and a shared
persistent startup/partial retry budget. No packing repairs or third contexts.

Public scientific validation remains strict. The tested production Python seam
6cdbb7fbc3ec9cce823d3e45d10ba4bee3eb0bd4e5121daa066cd94ca12b8da2
only extracts identical validation into a private helper; public `validate`
still rejects duplicate terms and exposes no relaxation option. Its nonstaging
diagnostic checks every later criterion without returning an admissible row.
Parent 29 partial-recovery and 21 original review tests pass; independent AST,
27,000 combinations and 264 edges confirm strict validation equivalence.
Implementation report (not final activation acceptance)
`pipeline-proposals/python-partial-implementation-20261115/implementation-report.json`
SHA 41df1d1b8beac22291cf7878b8d48a1d4ef9c74002727ed43a2ed423359b0933.
Independent probes found and fixed unknown/incomplete packet reservations and
misnamed selected reviews. Node fresh-completion proof and actual group-liveness
guards are still being finalized; do not treat passing earlier drafts as acceptance.
Parent also found that the draft's cached legacy-baseline object did not pin or
reread its configured file. The Python author is fixing that provenance gap;
e8dae helper / its earlier implementation report are not final acceptance.
The actual old 2abecd38 context remains automatically ineligible because of an
unknown shell-snapshot diagnostic; do not widen that allowlist. Its valid originals
and invalid attempt remain preserved and the selected UUID has a fresh normal A.
No model calls, corpus retries or source/index/judgment writes from these tests.
Existing source-provider exhaustion and student/operator/privacy/hosted limits
below remain in force; no permission interruptions, deployment or account enabling.

November15,19:02UTC — LATEST. Current coding PID87463/session93046 started
18:56:50.732UTC with the approved600/20/3/exact-baseline command. Actual session
is running. Actual work now observed in1b33093d and17570947, confirming service
acceptance of allthree schema refs. Startup-only5c3169a0exited under the bounded
watchdog with proved cleanup; fresh bound retry1c5ebfa3 started, no answer repair.
Inspect actual logs/watchdog before the next continuation; do not
overlap/restart a live runner. Old82013/session20627 ACTUALLY EXITED1 after one
duplicate-term A row53050694... (Schedule:VariableInterval appeared in two phases/
roles).19unchanged valid originals staged, invalid row retained WITHOUT dedup or
judgment repair; both final healthyB contexts completed20each. Final groups86518/
86580/86995 proved closed/exited and lock disappeared normally before resume.
Private exit/resume proof `parent-checks/20261115T1858-coding-resume.json`,
SHA4574270049c9f9e9f0e92ec3817bee1c2717e1c5a400ae6c3211211018b49618.

New loaded run91343b1335fd18976bd2701b568e18c456ea5f0a0ccd78e9316c3811927e5748
uses the tested final three-ref schema32,424bytes/742enum values at20records.
Its sole difference from tested581f... is one201byte execution reminder of the
EXISTING Python per-term uniqueness rule: describe multiple phases within one
label's support/locator and disclose unresolved role distinctions in gaps. No
scientific criterion/protocol/codebook/model/account change. Independent in-memory
reversal of only that exact sentence recovers581f byte hash; parent39focused tests
pass including27,000scientific combinations/264edges/100record enum bound. New
third UUID ref/service acceptance is now observed above.
Fresh independent missing-row retry is the normal queue path, no B exposure.

18:58:30exact-baseline state1,844A/1,844B/1,843pairs,9,670A/9,670B pending, zero
invalid/stale saved rows or integrity holds. Immutable
`parent-checks/20261115T185830Z-{state,compare}.json`. Readable-tier metric
957/1,843exact sets(51.926%),291empty/1,552nonempty unions/Jaccard0.715113722;
all225label denominators/kappa saved. Still19disposition abstention pairs,
0physical-limited paired tiers. Physical corpus source counts unchanged:
6,134modern receipt-backed higher-tier/2,893legacy continuity-only;2,487stored/
title-only cannot support substantive labels. No new source promotion this turn.

Readable-tier abstention UUIDs/labels/kinds/dispositions are now listed explicitly
by compare(), not just counted: current reporting code b17069356a83e5230ebd17ba68f7b1f27eb9d76478f7d0baf057c87e70f4499b.
Parent21review tests pass; fixed3,391row independent check verifies all19listed
originals and every previous field/225label denominator unchanged. Addendum
`scientific-qa/20261115-disposition-exclusions/readable-abstention-array-addendum.json`,
SHAd04d892b9fbf9112e6e3c95d7bac9b3511cd3726338ac142b26ba7f96885a9db.

OWNER-ONLY student candidate queue28 now preserves original26file/everyobject
byte-for-byte and appends two source-sufficiency disagreements (spider4bbe1c36,
rat4c3084d3). All56original ratings/source/citation/method/seal/actual thread
bindings validated;23abstract/2full/3OCR,14term-set agreements/14disagreements.
`student-preparation/candidate-review-queue-20261115T183408Z-28-c7a8e2d9-d2e6-4716-a8bd-ace52e547294.json`,
SHA519a91382d4505fce4e0ace52634d8ba43882650ee702749e6c9492330dbd5dc;
sibling `-validation.json` SHAdb3a1b5598540338ad5ddf5d6670202b7b8e3e50ea741ae264a9da0872f89604.
Parent verified prefix/preserved-file SHA and strict top-level QA visibility:
AFTER BOTH baseline AND AI-only assisted saved, overriding weaker historical prose
without modifying oldobjects. Three old OCR metadata omissions retain UNKNOWN
timing/cause, current complete entries/false rights separately. No actual Auth/task/
participant payload/rehearsal/human evidence/delivery/activation/hosted readiness.

Publisher CAPTURE-ONLY route was reviewed/tested and actually piloted. New acquire
SHA5d15ebfc4944f17f20e42e724c71c43ee4be6030ccc706d34303b90fe6bfa4f9 adds explicit
`--provider publisher-pilot --publisher-pilot-manifest ... --publisher-pilot-manifest-sha256 ...`,
dry-run default, hard1batch/max3, rejectsupgrade/baselineflagmix; ordinary default5
and acquisition/promotion paths unchanged. Parent144collector/CLI/baseline/backoff/
PDF/fullproof tests pass. Final helper4b219fb0ee1a825de909d41b9e65d46059a93d31f986aa1e51feed1eb924048e
passes parent107fixtures; independent107+22CLI+18adversarial cases pass. Earlier
login-stop and nonlinear-HTML-scan findings were fixed BEFORE live use; old reports
retained. Final4Mbyte scan154.7ms, complete/partial Fetch-body bytes distinguished
from wire data, null-body responses recorded accurately, immutable prefetch intents
prevent crash-induced blind retries. No browser/JS execution/cookies/headers tricks.
Independent code review `source-plans/20261115-publisher-independent-review/final-df421413-2a24-46ca-9077-1f937ac9e3a9.json`,
SHA1810c18a2db4363f502bd521f4c74a442c539606446589bdf8373c866860fb97.

Actual three-target pilot is NOW EXHAUSTED: runff61520b/session89353/PID86821
EX0 did1APA GET, complete959byte403challenge and stopped. Parent read allbody,
owned lock/quiescence proved, no retry. Parent inspection/remaining-two decision
`parent-checks/20261115T1843-publisher-APA-pilot-inspection.json` SHA2427c68f9558053bd878be3fd275850d9a2887e7483e297305d175d86cce9016.
Only then run9d519fc2/session96964/PID86858EX0 did2untouched-host GETs: Elsevier
HTTP200complete2723byte META/script redirect wrapper (NO article/abstract), Wiley
complete5569byte403challenge. No redirects/scripts followed, cookies replayed,
blocked hosts retried or source/index/IDs/canonical/judgments changed. Elsevier
tdm-reservation1/policy URL are OBSERVED metadata, no legal interpretation or
automatic follow-up authorization. Allthree raw responses/intents/headers/hashes/
bindings preserved0600; whole data/index/IDs/legacy ledger unchanged. Source lock
absent and request-quiescence/owned cleanup true for both actual exits. Independent
whole-body audit `source-plans/20261115-publisher-independent-review/actual-pilot-74b4e5d5-9053-482f-b6a1-bea9acf68669.json`,
SHA05c9e7bac854e9080532059d72853c5bfdf4682c9261596b6b8b7d9cc6308fe1.
0usable primary texts/0scientific source credit. DO NOT repeat these hosts, follow
wrappers or start a sustained publisher phase from this pilot. Further genuinely
new source/rights leads need separate review. Dry-run selected inputs alone do not
establish untouched eligibility; consult actual immutable intent/receipt history.

NEXT: maintain/resume normal coding only after actual owner/descendant exit proof;
student/operator/privacy/rights/hosted constraints unchanged. Pipeline agent delivered
a READ-ONLY proposal for bounded fresh-context partial-row recovery to reduce drain
downtime: `pipeline-proposals/partial-retry-03974304-7d9b-4e86-abbb-5f1b92bf55d9.json`,
SHA26e499f980835be754e74292597aead4b718baaa179734c3e422f5f9c1f52620.
Parent review is pending;20case matrix, no implementation authorized yet. Existing retry-packet
rejects partly ingested packets, so a new sealed subset seam would need parent
review/tests, durable per-binding budgets and no old answers/B exposure. Latest
duplicate's stderr has a nonfatal shell-snapshot cleanup warning; no blanket
unknown-diagnostic retry allowance. Preserve all failed/actual rater artifacts.
No purchases/reset credits/model/global-setting changes, new permission interruptions,
hosted writes/deployments/account activation/publication/Git pushes. Diff check clean.

November15,18:18UTC — LATEST. Coding PID82013/session20627 remains ACTUALLY
RUNNING with three real working contexts; keep the approved600/20/3/exact-baseline
runner uninterrupted.18:16:52state1,745A/1,724B/1,724pairs;9,769A/9,790B pending,
zero invalid/stale rows or source-integrity holds. New immutable snapshots
`parent-checks/20261115T181652Z-{state,compare}.json`. Physical sources unchanged:
6,134modern adequate/2,893legacy continuity-only,2,487stored/title-only leads.
Current run still has278523two-hash-def schema loaded; final581fUUID-sharing
version below remains next-natural-launch only. No source writer is active.

IMPORTANT RELIABILITY REPORTING CLARIFICATION/FIX: compare's legacy
source_limited_pairs field actually counts any pair where either coder chose
insufficient_source, not physical source absence. All19excluded pairs in the fixed
18:04snapshot had verified abstracts; none had stored/title/unavailable evidence.
18one-sided abstentions/1joint,15empty-set agreements/4label disagreements were
outside the historical1,666pair subset. Newly excluded seven include4empty
agreements and3substantive label disagreements. Preserve old metrics as explicitly
OUTCOME-CONDITIONED, not a physical-source filter or accuracy estimate.

review.py now adds comparison_scope, source_limited_breakdown, and separate
readable_source_tier_label_reliability/kind/disposition metrics. These retain ALL
same-binding full/ocr/verified-abstract pairs, including abstention disagreements;
readable tier does not guarantee adequate scientific content. Every historical
field/denominator is unchanged; all original ratings/sources/methods unchanged.
Current review.py SHA19ac17017229549750e13482d0c6607cd3e62741e9e03ae7994688c0c0d9f1df.
Parent21review tests+24human-comparison tests pass. Parent independently rehashed
all3,391frozen original artifacts and compared every old field exactly equal:
`parent-checks/20261115T1816-readable-tier-fixed-input-report.json`,
SHAc06621461a692dc9cc91506b21ab18bd11c40bfb5856fd6a4e9dabfa088f6b40.
Fixed18:04 readable-tier results880/1,685exact sets,271both-empty,1,414nonempty
unions/Jaccard0.714586665; historical865/1,666,256empty,1,410/Jaccard0.716613861.
Independent frozen old/new-AST+Fraction audit with225labels:
`scientific-qa/20261115-disposition-exclusions/audit.json`,
SHA2a01b807a6d4eedb732b39b5ab432a258392c20725eeda64be2afd8f04ea6036;
final explanatory-string/code addendum SHA753b59a0cc4b88aefa9674d027f360dfda6e6d01b05355e203664d348b4b4968.
All19complete provided sources/38original ratings were genuinely read by the agent:
1fragmentary primary abstract (complete2695byte capture, not demonstrated tool
truncation),6empirical-scope/kind uncertainties,12operational/vocabulary mapping
uncertainties. These are informed QA classifications, not corrected labels/gold.

LATEST18:16report:1724readable-tier pairs,902exact(52.320%),273both-empty,
1451nonempty unions/Jaccard0.717355401. Historical conditioned subset1705pairs,
887exact(52.023%),258empty,1447/Jaccard0.719338415. Still19disposition exclusions,
0physical-limited paired tiers. Both full225label metrics/denominators retained.
The global2,487physical source-limited articles remain a SEPARATE corpus count;
do not call these19missing texts or silently omit their sufficiency disagreements.

New broader-source opportunity is still OFFLINE PLANNING, not retrieval:
`source-plans/20261115T181048Z-offline-primary-publisher-html-leads.json`,
SHAb1e8cf3b08172414d2d6fa1ee63f4c7918b887c0f9089833f52e6b21335e8a9d.
Agent inspected5773limited-source receipts/1966Crossref captures:913unassigned,
nonconflicting/unblocked observed publisher landings;89full-bibliography-compatible
(18APA/70Elsevier/1Wiley). Nine literal resource.primary.URL proposals, not guessed
URLs or public-abstract/access/rights claims. Parent reviewed nine citations and
exact initial HTTPS host allowlist; approved OFFLINE-ONLY capture helper/tests in
NEW publisher-pilot.mjs/.test.mjs, no acquisition imports/integration/live requests.
Hardmax3/one-per-host proposed IDs0e499cf4...,813c0716...,92298e25... only, exact
observed URL/proof/manifest/per-target guards, source lock, anonymous manual-redirect
GET,15s/4MiB bounds, serial1s/no retries, immutable complete-vs-partial raw receipts,
stop403/429/login/challenges/errors. No redirect follow, browser/login/cookies/header
tricks, PDF/API fallback, parsing/admission/index/canonical/IDs/labels writes.
Student subagent is implementing; pipeline subagent independently reviews after
ready. Parent code/tests review is REQUIRED before any live capture-only pilot;
no new provider source admission or sustained phase authorized by this task.
Unrelated weekly additions must remain allowed; guard exact target bindings, not
freeze whole data/index hashes. All nine have no supplied PMID/PMCID; preserve all
actual ID fields and later primary proof requirements. Source-sharing/auth/privacy/
student activation/hosted/deployment/Git-push limits remain unchanged. Diff check clean.

November15,18:08UTC — LATEST. Coding PID82013/session20627 is ACTUALLY RUNNING,
started17:59:16.482UTC with approved600/20/3/exact-baseline command. Three active
contexts, two with real work events, one newly started. Do not overlap/restart.
Baseline remains `evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json`
SHAfcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3;
state/compare need CATALOG_SOURCE_INTEGRITY=1 plus CATALOG_LEGACY_SOURCE_BASELINE.
18:04:39snapshots `parent-checks/20261115T180439Z-{state,compare}.json`:
1,706A/1,685B/1,685pairs;9,808A/9,829B pending, zero invalid/stale/integrity holds.
Compare excludes19pairs,1,666eligible/865exact sets(51.921%),1,410nonempty unions/
Jaccard0.716614; full225label denominators/kappa retained. Compare exclusions are
NOT the physical2,487stored/title-only articles; an agent is checking the newly
excluded seven pairs and exact exclusion semantics. Do not conflate these counts.

Old PID80864/session41463 actually exited1: one original A row4bba3ee0... returned
a mistyped citation_hash (deleted characters/padded suffix, not another packet's
hash).19unchanged valid originals staged; invalid output/receipt retained, no hash
or judgment repair. Its two working siblings completed20rows each. All four final
process-group exits proved; lock disappeared normally before immediate resume.
Exit/resume proof `parent-checks/20261115T1800-coding-resume.json`,
SHA1aded250782ff7977abd85a233ce1444bae3378b3162ae43113f87699eb208e7.
Fresh independent one-row A assignmente0f4dc49 completed1valid rating for4bba3ee0
without B disclosure; original failed attempt retained. Current82013 has one
startup-only timeout, cleanup proved and fresh retry has actual work. Not a capacity
or authentication diagnosis; no account/model/settings changes.

Current82013 LOADED run278523e06ed58b8b1469df18358d7e95ae35205c03d120da99306d0f14ebc1a4:
two packet-wide hash enums via$defs prevent mistyped citation/evidence hashes.
Actual service/work/validation acceptance confirmed on the one-row recovery above.
No returned hash is repaired; Python still enforces exact UUID ownership and all
scientific criteria. Parent38focused tests plus independent Draft202012 passed.

FUTURE NATURAL LAUNCH ONLY: frozen run.mjs now
`581f0fd541ad7eb092fb65e137a963b071af9350fd62d81240d3815ef989ccfe`.
It also shares UUIDs through a third definition and checks exact unique assignment/
record UUID sets before dispatch. Parent39focused tests pass, including unchanged
27,000scientific oracle combinations/264edges and the100record enum-limit case.
Actual20schema32,424bytes/742enum values;100record46,266bytes/982values. This
resolves intermediate two-def36–45record enum-limit regression without a fallback
or relaxed scientific rules. Parent independent jsonschema replays the original
20outputs:19valid pass, exactly the original mistyped row fails. Swapped other-
article hashes still require Python exact-binding rejection. Parent proof
`schema-checks/20261115-packet-hash-uuid-definitions-parent-audit.json`,
SHA3340ec707e4e339009076b8c668b4d3d99cd2768c18224bff81fcc9977ad7df1;
independent jsonschema/fastjsonschema+24input probes/report
`schema-checks/20261115-independent-packet-membership-0c212eff-03c4-4f31-8423-1a2bcbf749a7.json`,
SHA4eb2498daf3cef190bb487f2cffb0872b14c77299c099ce412efdf0ccf44af3f.
Third UUID ref not yet service-observed; do not restart healthy82013 to adopt it.

The NEW pure five-citation Crossref bibliographic gate is implemented OFFLINE ONLY,
unimported by all running paths: `tools/dual-review/crossref-bibliographic.mjs`
SHA392904b4780afee1e3288a34317c86e83971acd73dd35bb87ab16bda7a60f781.
Parent140focused tests pass; independent140+40synthetic probes pass. Parent read
the code; earlier missing-input/unreadable-item/flags/URL-coercion/ISSN findings
were repaired before final freeze, previous reports retained. Final report
`source-plans/20261115-crossref-bibliographic-design/offline-gate-implementation/implementation-report-freeze-02.json`
SHAaad67846b7e7e9a543d6082fe6631246707098b3e49aa8cee1c3dc2ec9d2dbe2;
independent `source-plans/20261115-pipeline-independent-review/review-final-f4dae1f6-0876-4dc5-aa0a-8363a0f6c4de.json`
SHA75dd9c07f1d0508e2627a9906251ffbd56091b158ee599d1699cd7716963b6e4.
Pure identity-only helper does NOT check canonical DOI collisions, current coding
reservations, network origin or capture completeness and cannot admit abstracts.
No transport/wrapper/source promotion or live pilot implemented/authorized yet.
API docs429/Retry-After unknown preserved; no further API-host requests. A separate
offline publisher-landing lead plan for the much larger2455known-ID limited-source
pool is being prepared from observed saved Crossref resource.primary.URL metadata
and old attempt receipts. No guessed URL is retrieved evidence, and no new network,
source/index/canonical/ID writes have occurred this turn.

Additional INFORMED owner QA read complete2618source chars and14affirmative claims
across2articles/4original independent contexts; parent read both sources, all original
labels, relevant full criteria and unique QA checks. DRL focal/comparison and horse
HabituationProcedure training/focal are both defensible under nonexclusive pinned
role rules; no direct source contradiction established. Both DRL supports' precedes
wording remains a qualified compound-name inference requiring Methods, not a proved
error or new source fact. Original ratings/criteria unchanged,0new independent/
human/gold/accuracy credit. `scientific-qa/20261115-student-roles/20261115T175455Z-informed-two-role-cases.json`
SHA354d29968fb3a5e46b187fbf8d1c4c2aaef3276346c362d32c98cd4d4f847a75.
Owner QA stays hidden through BOTH baseline and AI-only assisted-answer saves.
Student/rights/privacy/activation/hosted restrictions below remain pending. Physical
source counts6,134modern/2,893legacy;2,487limited unchanged. Current human instrument
n0 only, not absence of all historical human work. Focused diff check clean.

November15,17:48UTC — LATEST execution state. Old PID68416/session24265 actually
exited1 after bounded startup retry exhaustion; BOTH working siblings completed
20valid original rows. Final groups79938/80212/79872/80411 all proved exited and
lock disappeared normally, with no manual removal. Immediate normal600/20/3/
exact-baseline resume is now PID80864/session41463, started17:44:19.756UTC using
existing approved command. New b2d44c44 context has real work events, so tested
af65a6...shared-method enum schema has now been accepted for actual service work;
two other fresh independent contexts have started. Do not overlap/restart it.
Private exit/resume proof `parent-checks/20261115T1745-coding-resume.json`,
SHA543edca4f2e8bc1740d5df0be731d282cbaff0070dc5138342eeca9d873ddb3c.
17:46:56 exact-baseline state1,666A/1,665B/1,645pairs,9,848A/9,849B pending;
different in-flight UUIDs explain unpaired counts. No invalid/stale rows or integrity
holds.12limited excluded from1,633eligible:855exact sets(52.358%),1,381nonempty
unions/Jaccard0.720751. Full225label denominators retained in
`parent-checks/20261115T174656Z-{state,compare}.json`; read fresh counts on resume.
Independent single historical500retry/replay audit now PASSED:
`parent-checks/20261115T174600Z-single-historical-http500-retry-chain-audit.json`,
SHAfe73e893b132c647b10b86558b18039753037dd6c9342d02984cf9c5fb171c10.
Complete raw/strict identity, old source retained, canonical/ID/current binding,
observed-versus-replay times and exact original ledger row all checked. V2 manifest
corrects V1 metadata only; sole saved replay pins V2. No saved V1 replay found,
with honest absence-of-unlogged-command limit. No additional network/AI/human credit.

The five-case bibliographic discovery DESIGN was fully parent-read, not implemented
or executed: `source-plans/20261115-crossref-bibliographic-design/design.json`,
SHA07b22bd02a6f1f169df5b208742c32d218491689e2ff133f09edcda5de40b5ba.
Proposes at most5searches/20candidates each plus5singletons, serial, no retry, no
source/ID/canonical writes during discovery. Exact complete title/all full authors/
print year/journal alias/volume/issue/full pages required in search AND singleton;
scores, initials expansion, punctuation deletion and missing fields cannot prove
identity. Bounded-window uniqueness is not global uniqueness. Original null IDs
and26malformed supplied IDs stay separate. Existing DOI/title-only Crossref matcher
is insufficient for this new route. Crossref subagent now has a bounded OFFLINE-ONLY
task for a NEW pure bibliographic matcher/adversarial tests, limited to these five
single-author bibliographies. No acquisition/integrity/current runner imports or
network/admission changes authorized by that task. Inspect its eventual report/code
and run parent tests before any live pilot. Separate reviewed implementation/tests
and an inspected pilot are prerequisites; abstract yield may be0/5. API docs web request
returned429, Retry-After unobserved; no article queries made and no subsequent
API-host requests. Preserve that limitation, not an invented cooldown/header.
Inventory quality addendum: one valid-ID title is literally'.' and remains held;
2,487nonempty title fields is not2,487substantive titles. No unpromoted successful
primary capture was found in the2,487limited-source pool.

November 15,17:43UTC — LATEST interim checkpoint. PID68416/session24265 is
still actually running but DRAINING existing independent contexts after its bounded
startup retry also timed out; normal dispatch stops on failure. Do not overlap or
kill the working siblings. Owner records six startup-only timeouts total; newest
a8ee0087 and its fresh retry3f9d0e8c have proved exited, original artifacts retained.
Active70ab7e03 and1235dc7f have real work events; await actual exit and inspect all
group receipts before the usual600/20/3/exact-baseline resume. Next launch adopts
tested af65a6... shared-method enum schema; no account/model/settings change.

17:42 exact-baseline snapshots `parent-checks/20261115T174209Z-{state,compare}.json`:
1,646A/1,645B/1,625pairs;9,868A/9,869B pending, no invalid/stale rows or integrity
holds.12limited pairs excluded from1,613eligible pairs:842exact term sets(52.201%),
1,368nonempty unions/mean Jaccard0.720290. Full225label denominators/kappa saved.

All remaining200historical PMC leads were inspected OFFLINE:0matching local raw
captures/receipt-backed replay leads or local PDF leads;170metadata-only,29title
mismatch,1historical HTTP500. No title punctuation/footnote stripping authorized.
Plan `source-plans/20261115-offline-historical200/plan.json`,
SHA0da92fa3c7888868ea4a8dc1b95f2425e752ddaf304630e9b8bc0aff42922d69.
ONE parent-reviewed retry of the historical500 forf0347377 actually exited0,
session85474: complete5129byte primary XML, strict title/PMID/PMCID match, abstract
only; parent read all primary prose. Original failed ledger evidence/attempts.jsonl
line2713 retained. Original new receipt41aa7e89... and separate offline replay
59b726cc... retain observation17:29:45 and actual replay time; no canonical/ID,
scientific judgment or human changes. Frozen replay command actually exited0.
Use explicit manifest `parent-checks/20261115T1738-single-historical-http500-retry-manifest-v2.json`,
SHA8dc2384e39d90c6b579de09c183173d7e62e325cd064e8b6593b2497acd8a20f.
First manifest guessed the wrong historical ledger filename; preserved, superseded
before execution, never used for admission. New source provenance6,134modern/
2,893legacy continuity-only; same-tier replay total1,255. Tiers and2,487source-
limited articles unchanged; this is not a body recovery or additional AI assessment.

Deeper fixed-input reliability snapshot (not the latest live counts):
`parent-checks/20261115T172903Z-reliability-details.json`,
SHA761ec047214859de9d3fff5d8c593b1997f1284e558ef586537da4784fd2674a.
1,605pairs minus12limited=1,593eligible;829exact term sets versus739exact
term/role/finding triples.90term-equal articles differ in role/finding. Among3,087
jointly affirmed article-term units, role kappa0.631982 and finding kappa0.965433
are CONDITIONAL on common labels, not whole-corpus accuracy.659principle/phenomenon
finding units are structurally observed/observed; remaining2,428finding units
kappa0.932416. No independent-observation confidence intervals or gold accuracy.
Independent audit SHA105a08a35649368331e193e19085ab4e8969ec8f72f3f6060f41eef5c8166f90.
Reproduce historical inputs with adjacent `20261115T172903Z-reliability-independent-reproducer.py`
SHA c68c088a45871a0dc80c2aa9db5f3d1a6bd23dc6a527cc35d6b3dedf82831370;
parent reran successfully. Its3,251exact artifact paths/hashes and sealed vocabulary
are fixed; the original generator alone still reads current assessments.

Throughput audit `throughput-audits/20261115-readonly-v2-c36caa49-c281-49eb-a1f6-55fbd6344a26.json`
SHA905b31bfea92d99fe64481c06c48b406dd85d6e3a04786a8dd6d97a6c14ff66d:
200pairs/hr over1h,182/hr over3h, mostly abstracts.99.42%process-slot occupancy
does not prove account/GPU capacity; pending long full texts and2,487limited sources
prevent a defensible whole-corpus Wednesday completion promise. Four startup stalls
had recovered at its17:28cutoff; two later stalls above are outside that snapshot.

Student preparation now has a consolidated612word draft at
`student-preparation/20261115T172720Z-student-orientation-consolidated-draft.json`,
SHAf84a4de0ac085a1880c5ecd33e8e44ff7ba5e593d7ce42820923064fb40a1d4a.
Parent read the complete draft. Deliver only student_handout_text after owner
review; metadata/queue26/owner keys remain private. Fictional practice requires an
unsaved worksheet or isolated fixture; no real-record practice. Baseline is fixed
before AI reveal; AI-only assisted answer must ALSO be fixed before owner QA/key
exposure. The prior after-baseline restriction remains necessary but insufficient
for a pure AI-assisted comparison. This documentation clarification does not claim
new UI instrumentation, actual delivery, a rehearsal or human ratings. Existing
source-null-URL exception is described exactly, not general permission to omit URLs.
Operator checklist `student-preparation/20261115T172318Z-operator-readiness-checklist.json`
SHA24bbf70f738d78b77fb927872fe3ad4ee30249e2d286f5b88731f391135b0015:
operator/request-handler, retention/access/removal, source-sharing rights and
scientific adjudication decisions remain pending. Public contact already selected;
no account activation, deployment, hosted writes or browser-approval interruption.

Source-limited inventory `source-limited-recovery/20261115-88409d4d-ad47-4679-8f7e-d9cbc26f4d49/inventory.json`
SHAa1c882195ef93cd133d07eb19aaffecb2f2fca5842f9fe156556a6645e72eb26:
2,487exact=595stored/1,892title;2,455valid-known-ID,6clean no-ID,26invalid supplied
IDs,0conflicts. Five clean no-ID complete single-author bibliographies are proposed
for a separately reviewed citation-search route; sixth ambiguous-author case and
26malformed IDs stay held.0queries/recoveries from this inventory. New-provider
design is still research only; official API documentation browsing returned429,
so no API/article pilot is currently authorized or running. Do not repeat exhausted
provider lookups or silently alter identifiers. Healthy coding/source version
continuity and all privacy/permission/hosted-action limits below remain in force.

November 15,17:14UTC — LATEST. Coding PID68416/session24265 continues healthy,
three independently supervised contexts; actual logs advanced through17:12. Exact
reviewed baseline state:1,566A/1,565B/1,565current pairs, zero invalid/stale saved
rows or integrity holds.12source-limited pairs are excluded from1,553eligible
reliability pairs:815exact sets(52.479%),1,312nonempty unions/Jaccard0.719225.
Full225label counts/denominators/kappa: `parent-checks/20261115T171427Z-{state,compare}.json`.
This is reproducibility, not scientific accuracy.11,514canonical UUIDs remain
dynamic;9,948A/9,949B still pending. Do not overlap/restart the healthy runner.
Its startup-only7654a8f5 context was cleaned up with proved exit; one fresh bound
retry4c0a57ef completed20valid B rows. All original artifacts/identities retained.
Current process still has the earlier33,454byte schema loaded; future natural
launch adopts tested shared-method enums34,483bytes. No model/account/global change.

All source writers below have ACTUALLY EXITED. New optional-baseline old-PMC CLI
fix is now tested/applied: acquire.mjs SHA256
`d77a8d9da97c39ad9596bfc892a25676f25c36aeb697e1a4efb728555bea379e`.
Parent122focused tests pass. Supplying either old-upgrade baseline option requires
both exact path+SHA, refuses in-memory substitution, rechecks before/after/final,
and records actual baseline in new normal/held receipts. No-option old behavior
unchanged; misplaced flags on ordinary modes now fail instead of being ignored.
Earlier source plans describing non-enforcing flags are historical, not current
CLI instructions. PMC85ddparser, replay7818tool and scientific criteria unchanged.

Parent-reviewed primary REVALIDATION (not never-ever-requested/body-access claims)
covered151distinct additional abstract UUIDs; all had older historical PMC requests.
Fresh plan351modern-unattempted leads: `source-plans/20261115T163219Z-modern-pmc-unattempted-abstract-upgrades.json`.
Purposeful clean-ending title pilot5actual exit0:4strict primary abstracts,1terminal-
period identity hold,0body upgrades. Parent read all4complete abstracts; all5raw
captures/baseline bindings checked. Manifest `parent-checks/20261115T164248Z-modern-reverification-five.json`.
Offline4same-tier proofs then admitted, originals/times retained, conflict unchanged.

Explicit next100IDs actual session12791exit0:90verified abstracts/10title holds,
all100complete HTTP200captures,0body upgrades. Whole-phase strict reparse/current
bindings audit `parent-checks/20261115T165037Z-modern-reverification100-audit.json`,
SHAb41b63dc740912584bed49748f8d08a021cc2413d900939ab1336fbcf18d4435.
All90derived proofs admitted unchanged; independent94chain audit including pilot4:
`parent-checks/20261115T165744Z-offline94-chain-audit.json`, SHA809583e2158ecc0cb58a2f3f9a586c6c6b562fa1aa149dac582dff0e1c87a4ea.

Remaining46alphabetic-ending leads were an explicit reviewed single batch,
PID78209/session87515actual exit0.46requests:38strict abstracts,7title holds,
1HTTP200body-stream/network failure;0body upgrades/0HTTP429.45complete captures
reproduced exactly. Failurefe8dc10f retained its6291observed bytes/complete:false,
null retrieved_at/content_hash and no closing articleset; cause was not recorded,
so transport-failure inference stays qualified. Audit/replay manifest:
`parent-checks/20261115T170531Z-modern-reverification46-audit.json`,
SHAcba8ce126ea96f3a81077858328d29613755fdf1c788e7057e69e0a8fa47a33f.
Parent inspected the failure and made ONE bounded same-ID retry(session3113exit0):
new complete6308byte response verified title/all IDs; original partial bytes were
never repaired or admitted. New receiptc3f8b132-c4cd-4277-8f15-4cc6deeb08bd;
old failed receiptf8dae47d... remains hash8cd1995c8877db2dcbf3e48ec0abefc9998550b2b48de4ea3d7e31b554cf8db3.
Parent read the complete recovered abstract. Separate original38+retry1offline
admissions actually exited0(session81609); all39new/oldsource/raw/identity/code/time
chains rechecked: `parent-checks/20261115T171128Z-offline39-parent-audit.json`,
SHAc57f884c59d61554704bc6f530439a454b1c8ec5e7d4a0fd609450d893e7959f.
All18unique identity conflicts across5+100+46stay held. Same-tier replay count now
1,254total incl earlier1,121; these are not additional network observations/AI ratings.

Current adequate sources:6,133modern receipt-backed/2,894legacy continuity-only.
Effective tiers1,692full/7,287verified abstract/48OCR/595stored/1,892title-only;
2,487source-limited still cannot count as fully tagged. No canonical/ID/judgment/
human data changed in these phases. Data SHA105fdd33... remains exact as below.
Old full-text proof queue is exhausted at0eligible after399requests/113proofs;
do not repeat it. After151distinct modern abstract revalidations, remaining
200modern-unattempted historical leads have nonalphabetic endings (mostly known
footnote/punctuation classes). Inspect source/citation proposals and old captures
before any further phase; do not turn last-attempt sorting into blind repetition.
No new provider/identity correction/sustained phase is automatically approved.

Student preparation: new immutable OWNER-ONLY candidate queue26 preserves original
24objects/file, appends two current informed-QA cases, validates52original A/B
assessments/actual reviewer/thread/source/citation/method bindings.21abstracts/
2full/3OCR,14exact sets/12disagreements; purposive, not accuracy/gold/assigned tasks.
Queue `student-preparation/candidate-review-queue-20261115T165951Z-26-fd29e9b7-db0a-4774-90c3-93640fdf6f1f.json`,
SHA1a4a3336e00de911b2906c67adedf3ac64079cd8550bc36ac390a2779e9e721b.
Use its `-validation-v2.json` (SHA9b0edeac49eac960bfb6199506ba5ac32369d8348796793ec9759a47a4ad69ca)
alongside preserved original validation: three OCR candidate snapshots omit current
extraction/redistribution fields; timing/cause UNKNOWN, not proof of historical
mutation or stale science. Current complete index references/hashes and false
redistribution policy disclosed separately, no original candidate substituted.
Owner-QA references are AFTER BASELINE ONLY; queue is not safe participant payload.
Current human instrument n0 only; historical manual work/signoffs remain preserved.
No Auth IDs, source-sharing rights, account activation, hosted writes or deployment.

Additional informed QA2articles/4original assessments/21affirmative assertions,
all2923provided abstract characters plus relevant full criteria read; parent reviewed
both full abstracts and21claims. Four actual independent source contexts retained.
`scientific-qa/20261115-crossref-02/informed-source-qa.json`,
SHAd13ae037ca38fe68afd683fee1d458002b02fce38331757c65ed5e6ab34bc44f.
Two unresolved wording/history questions, no definitive label errors, forced
consensus, new independent/human credit or population accuracy claim. Original
ratings unchanged; prior body-QA role-rule qualification below still applies.

NEXT: maintain healthy600/20/3coding with exact baseline; inspect actual sessions,
supervisor/lock receipts before resuming after a stop. Frozen next-launch run.mjs
af65a6...shared-method enum improvement is tested but not yet service-observed.
Continue genuinely new/retryable source recovery only from reviewed fresh plans;
all completed phase receipts and holds remain immutable. Weekly additions/source
versions join the same UUID queue; never freeze the corpus. User is away: no new
permission interruptions, purchases, settings/logins, hosted actions, deployments
or pushes. Student auth/privacy/rights/actual hosted browser gates remain pending.

November 15, 16:30 UTC update: source PID69476/session1477 ACTUALLY EXITED0;
no source writer remains. All399unique requests audited independently,398complete
HTTP200captures rehashed/strictly replayed:113committed primary full-text proofs,
221abstract fallback observations (old full texts retained),38no primary prose,
26preserved identity conflicts,1timeout with no observed response/header/body.
No429, no repeated prior PMC request in either ledger, no A/B assignment overlap,
no canonical/ID changes.113new modern pointers and286unchanged old sources verified.
Batch requests/promotions100/31,100/33,100/23,99/26. Full proof and exact receipt
manifest: `parent-checks/20261115-legacy-fulltext399-audit/`;
audit SHA4063c154c81b934275041d6cb0a3a7232def4c7174cc0376306b8008f28e3967.
Same-route fresh plan now0eligible/max requests0: do not rerun this exhausted queue.
The single timeout remains preserved/retryable evidence, not permission to erase
its history or bypass the explicit prior-request exclusion. Further retries need
a reviewed bounded plan. Modern adequate-source UUIDs6,000;3,027continuity-only.
Effective tiers remain1,692full/7,287abstract/48OCR/595stored/1,892title-only.

Current coding PID68416/session24265 remains healthy.16:30state1,426A/1,425B/
1,405pairs (different in-flight pairs explain unpaired counts), zero invalid/stale/
integrity holds. Same reliability counts as16:18:1,393eligible/731exact/1,173nonempty
unions/Jaccard0.72087,12limited excluded,225label denominators retained. New immutable
snapshots: `parent-checks/20261115T163015Z-{state,compare}.json`.
Student agent is preparing read-only fresh modern-unattempted PMC abstract-upgrade
leads/explicit first5then100IDs; no new source phase authorized until parent inspects
the actual plan and pilot. Historical requests must be reported separately. New
guarded/fulltext modes and ordinary429fix remain frozen/tested; no healthy coding
restart to adopt the next-launch method-hash enum change. Other source conflicts,
privacy/student-account/hosted action gates remain unchanged. Continue coding.

November 15, 16:22 UTC — newest execution checkpoint; supersedes all active/stopped
states below. Current coding PID68416/session24265 started16:07:40 with the usual
600/20/3/exact-baseline command. Actual source/tool logs advance in three contexts;
do not overlap or restart it. Prior PID29473/session1233 exited1 after one A row
had an incorrect vocabulary_hash.19valid originals were staged unchanged; bad row
`3c7c7306-05e1-4778-90e2-07d9beff4a0a`/assignmentae61db44 remains preserved.
All three final child/group exits are proved in receipts61442/61530/63990; lock
disappeared normally before restart. Fresh independent A re-rating then completed
successfully; B was never disclosed and no returned binding/judgment was repaired.

Exact-baseline16:18 snapshot:1,406A/1,405B/1,405pairs, zero invalid/stale rows or
source-integrity holds.12limited pairs excluded from1,393eligible reliability
pairs:731exact sets(52.48%),1,173nonempty unions/mean Jaccard0.72087. Full225label
positive counts/denominators/kappa: `parent-checks/20261115T161804Z-{state,compare}.json`.
Reproducibility only; current human instrument n0, not an absence of all historical
human activity. Canonical denominator11,514;2,487source-limited still cannot count
as substantively fully tagged. No source/corpus/method freeze or completion claim.

FUTURE NATURAL LAUNCH ONLY: run.mjs now pins the three packet-shared method hashes
to single-value enums after exact assignment/every-record equality checks. Parent
independently passed37runner/schema/retry/watchdog tests, including27,000scientific
combinations and264edges; agent independent validators agree on28hash cases.
Schema33,454→34,483bytes; seven branches,822enum values, no per-article explosion.
Scientific criteria, exact per-article Python checks, protocol, model and account
unchanged. Frozen run.mjs SHA256
`af65a6e917f93b42110508f1079f0acdd684f58e86655fb4b1f942c35428152e`.
Current PID68416 has its earlier schema loaded; don't interrupt it to adopt this.
Service acceptance of this next-launch enum addition is not yet observed. Report:
`schema-checks/20261115-shared-method-98cb6df0-abe8-4e97-a046-acedd68218a6.json`.

Separate inspected-PDF abstract upgrade passed parent79focused tests and actual
three-record pilot(session5701, exit0), all3OCR with every original/receipt/artifact
checked. Keller page8unreliable native OCR remains explicit in source text; no
transcription or lossless claim. Proof `parent-checks/20261115T1604-localpdf-three-promotions.json`
(filename is a checkpoint label; its actual `at` records the observation time).
Tiers now1,692full/7,287verified abstract/48OCR/595stored/1,892title-only. No change
to canonical data SHA105fdd33... or31title+2page correction scope; conflicts stay held.

Offline primary abstract verification is complete for all612original verified
abstracts from the second1,000request PMC phase.500+100+12actual admissions all
exited0; with509phase1replays this totals1,121same-tier primary proofs, not new
body access/network observations/ratings. Original retrieval and replay times are
distinct. Independent whole-chain audits/reparses pass all612, including the old
79ebparser reproduced exactly for the first500; later112use frozen85ddparser.
`parent-checks/20261115-cohort2-offline-audit/`, `20261115-cohort2-remainder100-audit/`
and `20261115-cohort2-final12-audit/` preserve full proofs. Phase2remaining eligibility
is0; raw dry-run had3concurrent-index secure-read holds, separately rechecked as
1already modern+2original-not-verified. No unresolved source hold or invented count.
Completed runs1fcfef17-bada-49e3-825f-ac53a7b6f931 and0cdb69f5-676a-4129-8fe0-c25cbad710d3
retain exact commands/PIDs/results. Do not rerun exhausted phase2abstract replay.

Appendix repair is VERIFIED/APPLIED, replacing the earlier implementation-only
state below. Frozen pmc.mjs85dd04dfaf6704ab686d7c2df59ecf75c675f28bc88e040089def5fd105968ea;
reextract-pmc.mjs2a97e5095470a8d7b92a976ad2a633d6a948c1a8f042abae58c9ef0eed5d9ff9.
Parent101focused source/re-extraction tests pass; independent81and agent188suites
pass (overlapping, not additive). All five saved captures re-extracted offline,
actual session41855exit0. Original library text/first extraction/raw receipts and
observation times preserved; new receipts archive exact loaded code snapshots.
f91637,162→41,331chars now includes instructions/quiz/scientific footnotes with an
explicit unavailable-answer-underlining gap; bc4dc59773,338→107,244includes all229
table rows/eight appendices/seven footnotes/G1caption. References/external materials,
figures/layout remain explicit limits; hidden excluded tables cannot resolve targets
or suppress missing-data gaps. Body-prose tier gate unchanged. Parent full5proof:
`parent-checks/20261115T160915Z-reextract-five.json`; independent exact reproduction/
idempotence: `parent-checks/20261115-appendix-review/frozen-final-audit.json`.
Manifest `pmc-reextraction/20261115-five-4b7df533-72c3-4bff-b14b-90c110680fb3/manifest.json`,
SHAd06a901071f75d7a1064502957d0c2e7b8af3f0194c8606135b36a03583601bf.

Ordinary PubMed/PMC429handling is also parent-reviewed/tested:111focused tests
pass, actual header/null and timestamp preserved, no fallback/next article/batch
after429(including Retry-After0), persisted NCBI cooldown shared with full-proof.
Unread error bodies remain incomplete; malformed structured cooldown fails closed
in ordinary routes. No historical missing headers reconstructed; localPDF/offline/
Crossref unaffected. acquire.mjs SHA0f38ebcd21eba7c3d62b61fae9ce0533b8b652f633266df31ad49dbbdd76c459.
Parent source-check proof `parent-checks/20261115T161341Z-source-engineering-checks.json`.

ACTIVE SOURCE PHASE: PID69476/session1477 started16:16:49 after all other writers
actually exited. Reviewed command is `node tools/dual-review/acquire.mjs --provider pmc
--verify-legacy-full-texts --legacy-source-baseline evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json
--legacy-source-baseline-sha256 fcb3e3c2b01cfe554b99dbc67e091865e4be5f2fbf31d69974ba4fdd01fb29e3
--limit 100 --batches 4 --execute`. Fresh first100plan excludes all historical/current
coding and previous PMC requests;82input skips were missing valid PMCID leads, not
source-integrity failures. First100actually completed31promotions; batch3started
16:20:53. Lock cycles between batches: require actual phase exit before ANY second
index writer. Saved phase/owner snapshot `parent-checks/20261115T162217Z-active-executors.json`.
Strict full_text-only replacement, exact current bindings, primary IDs, original
versions and429defer remain mandatory. At16:18,5,898modern adequate-source UUIDs/
3,129continuity-only; these live counts keep changing during this phase.

NEXT AFTER ACTUAL SOURCE EXIT: independently inspect all phase receipts/outcomes/
source hashes/current pointers and refresh untouched/retryable leads. Do not blindly
repeat exhausted PubMed/Crossref/PMC limited-source phases. Remaining unattempted PMC
abstract-to-body leads may be used only as explicit fresh-ID single batches after
fresh counts/pilot inspection; old-mode sorting alone does not prevent exhausted
requests being selected again. All380phase2identity conflicts remain held despite
matching supplied IDs:316typed-footnote candidates,49formatting,15character/substantive
holds. Exact raw/current citation/sample ledgers: `parent-checks/20261115-phase2-identity-conflicts/`.
No automatic citation/ID correction; changing adequate legacy citation would also
invalidate its continuity binding.45remaining local-PDF leads stay held. No new
provider, source writer overlap, account activation, hosted write, deployment or push.

November 15, 15:51 UTC — latest checkpoint, supersedes execution states below.
Coding PID29473/session1233 remains healthy; do not overlap it. Sequential live
snapshots show1,327A/1,306B/1,306pairs, then1,326pairs while B ingestion advanced;
neither snapshot has invalid/stale rows or integrity holds. Exact reviewed baseline
and normal600/20/3command remain unchanged. Private immutable state/compare:
`parent-checks/20261115T155116Z-{state,compare}.json`. Compare excludes12source-limited
pairs:1,314eligible,693exact sets(52.74%),1,106nonempty unions/mean Jaccard0.72117;
all225per-label kappa denominators retained. This measures reproducibility, not accuracy.

PMC abstract-to-body phase2 PID36648/session89496 actually exited0. Its1,000unique
requests produced zero body upgrades:612verified abstracts,380identity conflicts,
4missing prose,4HTTP errors.996captures are complete; three400responses and one429
have unread zero-byte captures, never admitted.429observed14:37:52.890UTC; historical
Retry-After was not recorded and must not be reconstructed. Parent proof/manifest:
`parent-checks/20261115T1518-pmc-upgrade-phase-two.json`, SHA256
`7803cb48c0f259a727cd4623d115d5e9482d713cd72cba70f98a0a0c0ac96aeb`.
Do not blindly retry exhausted/provider-conflict requests. Existing old collector
modes need reviewed429handling before more network continuation.

Prepared eight PDFs(144genuinely inspected pages) and five reconciled PDFs(24pages)
were admitted only after collector exit. All13are OCR, with original native text,
actual source-agent identities, page/figure gaps and immutable source versions.
Parent proof: `parent-checks/20261115T1515-localpdf-thirteen.json`. Current tiers:
1,692full text/7,290verified abstract/45OCR/595stored abstract/1,892title-only;
2,487remain source-limited. The31title+2page bibliographic corrections and data SHA
`105fdd33a08f824a012e40aa5263c4391c89c4679782563a645b6bd8372ef826`
remain unchanged; all IDs/judgments/human fields preserved. Long16d3248d remains held.

Parent-reviewed/tested `replay-primary.mjs` performs explicit offline same-tier
primary verification from complete saved PMC XML, with zero external fetch,
exact current citation/index/identity/source bindings, never-assigned guards and
immutable original/new receipts. Five inspected pilot abstracts plus500+4phase1
and500phase2responses now have actual primary provenance (1,009total). Original
network observation time remains distinct from replay time; these are NOT new
network retrievals, body recoveries or ratings. Frozen module SHA256
`7818e9272ae889b177095d61fe5e9bc42fd64540f3c519b7f320ecf6b1d21a9d`.
First509fully parent-audited: `parent-checks/20261115T1518-primary-replay-cohort-one.json`.
Second500run `primary-replay-runs/ce8ae99d-bee1-4bab-b974-d170c186a0ef/`
actually exited0(session47003); independent audit/remainder dry-run underway.

New explicit PMC `--verify-legacy-full-texts` mode passed parent141focused source
tests and a five-record network pilot(session80899, actual exit0), all five strict
primary full texts. It requires the reviewed baseline path AND expected SHA,
never-ever-assigned status, no historical/modern PMC request, exact current guards,
body-prose tier qualification, no fallback and immutable source versions. New
source-backoff helper honors recorded429Retry-After and stops before another request.
Current modern-provenance source UUIDs5,772;3,255adequate legacy sources still depend
only on continuity baseline. Baseline is not retroactive primary verification.

DO NOT BULK-RUN the remaining full-text proof queue yet. Actual pilot inspection
caught available method content omitted by the body-only extractor: f916ec64 has
two task/quiz appendices and two scientific footnotes; bc4dc597 has eight appendices,
seven tables/229rows, seven footnotes and a figure caption. Other three have only
acknowledgments/data availability. Original source/receipts are preserved. Parent
read complete37,162character f916source; source agent read all non-reference back
prose/table text. Report `fulltext-proof-plans/20261115-backmatter-inspection-c26435f7-7938-45ca-8b2c-1fa1ac85e4f2.json`.
All five still never assigned/reviewed. Pipeline agent is implementing tested
embedded non-reference back extraction plus a separate offline five-capture
re-extraction tool, dry-run default; no new source writes approved until parent
review. Preserve body-prose tier gate, locators, missing quiz-underlining gap,
references/external/figure/layout limits and original observed time.

Student agent owns acquire.mjs/new tests for a SEPARATE opt-in inspected-local-PDF
abstract-to-body flag; existing PMC upgrade/default queues stay unchanged. Three
actual PDF inspections29pages pass adapter preflight as OCR; no promotion yet.
`local-pdf-inspections/20261115-agent-08/inspections-agent-08.json`, SHA256
`de658c79f3ad8dad8386f7dd5d9a146a626dae4fa3ef2e80017c66a844bce112`.
Keller08c75aed page8has severe duplicated/interleaved OCR: keep explicit unreliable
page warning; no invented transcription or lossless-full-text claim. Remaining45
local leads held for metadata/identity/formatting issues; no automatic correction.

Informed QA of two body pairs preserves unresolved schedule/label-role questions.
Original `parent-checks/20261115T145911Z-informed-qa-two-body-pairs.json` MUST be
read alongside `parent-checks/20261115T150931Z-qa-role-rule-recheck-two-body-pairs.json`:
brief unreinforced cue probes do not establish Extinction as a focal omission;
Reinforcer Rate remains a stronger inclusion question, not a settled reviewer error.
No original answers changed; no independent/human credit or accuracy estimate.
Student workflow/gates remain local only, current instrument human n0; newest
missing-URL browser execution deferred while away. No hosted actions authorized.

November 15, 14:45 UTC: coding PID29473/session1233 remains productive; current
1,140A/1,099B/1,099pairs, zero invalid/stale saved rows or integrity holds. All158
new rows staged since compact-schema activation have passed validation. Reliability
excludes10limited pairs:1,089eligible,577exact sets(52.98%), mean Jaccard0.71507
across911nonempty unions. Full225label denominators/kappa and actual owner snapshots
are `parent-checks/20261115T1444*.json`; this is reproducibility, not accuracy.

PMC abstract-to-full phase1 PID27127/session61743 actually exited0 after1,000unique
requests/zero promotions. Parent independently rehashed every complete raw capture:
527verified abstracts,472identity mismatches,1missing primary prose. Immutable proof:
`parent-checks/20261115T1429-pmc-upgrade-phase-one.json`. Five prepared PDFs then
promoted as OCR after actual45page source-agent inspection; parent checked every
old/new source, index pointer and raw artifact. Proof:
`parent-checks/20261115T1429-localpdf-five.json`. Snapshot4,745promotions and tiers
1,692full/7,290abstract/32OCR/607stored/1,893title-only;2,500remain source-limited.

Fresh count1,351unattempted eligible PMC upgrades (zero holds;351coding headroom)
supported a second bounded100x10phase. It is STILL ACTIVE: PID36648/session89496,
same reviewed PMC upgrade command; nine batches/zero promotions observed. Its lock
cycles between batches. Wait for actual session exit before ANY other index writer.
Do not blindly repeat phase1/2 requests. Remaining lead counts must be refreshed.

All eight final clean-formatting titles were explicitly parent-reviewed/applied:
ledger `citation-corrections/20261115-parent-05/`. Three actual source agents then
genuinely inspected all144complete original PDF pages and unchanged native OCR.
Combined unchanged inspection objects (not new parent body reading/AIcoding/human
credit): `local-pdf-inspections/20261115-parent-batch05/inspections-combined.json`,
SHA256 `1bf1b1ec1e56de2c81aa1f0b009d1396307986a180d641918de9246f3738d963`.
Parent current localpdf dry-run passes8/8 as OCR; admission awaits collector exit.

Six formerly held bibliographic cases received concrete printed-page diagnosis.
Parent independently viewed7complete title/boundary pages, rehashed originals,
reparsed publisher XMP and exact primary extents/all IDs, and checked no active or
pending packet overlap. Five cases now have EXPLICIT corrections: five title fields
(including two flattened raised note markers and the observed missing Y), plus
pages121=125→121-125 and367-361→357-361. Immutable old/new/source decision ledger:
`citation-corrections/20261115-parent-06/`. Current data SHA256
`105fdd33a08f824a012e40aa5263c4391c89c4679782563a645b6bd8372ef826`.
Only31title+2page fields differ overall; IDs, authors, labels, human contributions
and other fields are unchanged. Eight integrity tests pass. Source agent is inspecting
these five papers'24pages before binding/admission. Long UUID16d3248d remains held:
publisher XMP itself disagrees with printed/primary title; matching rules unchanged.
Concatenated stored-abstract prose is preserved and NEVER admitted as verified source.

Six-context execution/blinding audit (61commands/100sealed source records) found no
logged forbidden reads or source truncation markers; exact identities/seals/hash
proof: `blinding-audits/20261115T142433Z-last-six-b6ef7dbe-39e7-48d9-a741-03f3f1b1b255.json`.
Saved outputs do not prove model-facing delivery, cognitive inspection or isolation.

Separately,527phase1responses contain actual strict primary abstracts despite zero
body upgrades. Read-only feasibility found513still-unassigned legacy abstract UUIDs
eligible for explicit OFFLINE primary-proof replay;14coding exclusions were held.
Pipeline agent is implementing separate `replay-primary.mjs` with explicit manifest/
baseline hashes, zero external fetch, exact current bindings, original retrieval time
separate from replay time, immutable receipts and shared source lock. No live replay
is approved yet: parent review, focused tests and inspected bounded pilot are required.
The existing full-text-only upgrade mode is unchanged; same-tier primary verification
must never be reported as body recovery or new labels. Use current full citation/index
snapshots; original unpromoted receipts did not contain those historical snapshots.

November 15, 14:17 UTC latest checkpoint:1,040A/1,041B/1,039paired current
assessments; zero invalid/stale saved rows or source-integrity holds. Ten paired
assessments remain source-limited, excluded from1,029eligible reliability pairs:
556exact sets(54.03%), mean Jaccard0.72171across855nonempty unions. Full225label
denominators/kappa and owner snapshots: `parent-checks/20261115T1417*.json`.

PID23024 actually exited after its last five-minute startup-only timeout proved
child/group exit at14:14:23; its lock disappeared normally. Parent independently
reviewed and passed34schema/runner/retry/watchdog tests, including27,000cases
against unchanged Python validation and264source/article-kind edges. Compact
schema now enforces existing missing-criteria/held-term/abstract-support/observed-
result constraints;20record schema46,200→33,454bytes. No judgments, scientific
criteria, method hashes, model/account or source bindings were changed. Actual
original19valid+1invalid batch also passed independent standard-schema checks
without repairing originals. Current coding runner PID29473/session1233 began
14:15:44 with the same authorized600/20/3/baseline command; its first new context
has actual source/tool work, demonstrating service schema acceptance. Other fresh
contexts retain normal startup supervision. Do not overlap this runner.

Source collector PID27127/session61743 is STILL ACTIVE across sequential batches;
first five100record batches finished with zero promotions. Its acquisition lock
is briefly released/recreated between batches: a momentarily absent lock does NOT
prove phase exit. Poll the actual session/receipts before any other source writer.
Only after its actual exit should prepared local-PDF sources be admitted or a new
provider phase selected from fresh untouched/retryable counts.

Parent explicitly reviewed/applied five additional mechanical title fixes from fresh
printed first pages, exactPDF/XMP/primarycapture hashes and strict primary-ID replay,
with no active/pending packet overlap. Immutable ledger:
`citation-corrections/20261115-parent-04/`. Current data SHA256
`fa4c4b6b5e87b7e210d12dc68393b644cd70ac657fac5ca8f53ac19282296ac3`;
18total changed title fields, no IDs/judgments/human fields changed. Eight focused
integrity tests pass. Crossref recovery agent is genuinely inspecting all45pages of
these five PDFs, preparing final exact bindings/local preflight only. No source
admission yet; NEVER overlap the active PMC collector. Review-set:
`citation-proposals/20261115-title-batch-04-parent-review/`. Eight clean formatting
proposals and six held conflicts remain after this batch.

November 15, 14:11 UTC runner update: PID23024 has stopped scheduling and is draining
its final `a72a3609-a75c-40ce-8ca8-6b7b64aee826` context. Two completed A batches
each retained19valid original rows and one rejected artifact: `b5950cca...` rejected
`b0e4c179-b2bf-45cb-a164-b9393e8bb975` for supported disposition with missing
individual label criteria; `30e47fa7...` rejected `2cb63db6-98bb-4762-a745-f979dbc64f5c`
for an incorrect citation hash. Neither judgment/binding was repaired. Fresh queue
contexts must supply missing A ratings after this runner actually exits. A compact
schema encoding of existing validator criteria is under agent review for the NEXT
natural launch only; current process remains unchanged. Source collector's first
100record upgrade batch completed with zero promotions; untouched attempts continue.

November 15, 14:08 UTC source continuation: the second five-record PMC upgrade
pilot recovered one strict primary full text for `e46cda93-4722-4a5a-9489-622d5bc512da`;
four title/identity mismatches remain held with originals intact. Parent read the
entire19,928character extracted source (all body sections, caption, linearized table,
highlights) and checked exact DOI/PMID/PMCID plus complete44,047byte capture.
The original abstract's duplicated Sdelta wording is retained, not silently fixed.
Figure images, table layout and back matter remain explicit extraction gaps.

The five corrected-title local PDFs then passed actual35page source-agent inspection
and strict promotion. Parent independently verified all new/previous source bytes,
index pointers, raw receipt/artifact hashes and identity records. Proof for all ten
attempts/six promotions: `parent-checks/20261115T1407-source-promotions-six.json`.
At that boundary,4,740source promotions;1,692full text/7,290verified abstract/27OCR/
612stored/1,893title-only;2,505source-limited. Modern legacy continuity-only count
fell to4,269 through a real primary recovery, not retroactive verification.

After both pilot collectors and local-PDF execution actually exited, parent started
the reviewed bounded continuation at14:08:18: source collector PID27127/session61743:
`node tools/dual-review/acquire.mjs --provider pmc --upgrade-verified-abstracts --limit 100 --batches 10 --execute`.
Fresh read-only eligibility counted2,354unattempted known-PMCID abstract upgrades,
excluding172ever-assigned/reviewed UUIDs,14previous PMC requests and8receipt-only
leads, with zero integrity holds. The1,000request phase has1,354records of coding
headroom; this is a snapshot, not a permanent race guarantee. Inspect actual exit,
receipts, fresh untouched/retryable counts before another phase. Do not overlap
index writers, rerun exhausted phases or silently reconcile failed identities.
Coding PID23024/session24631 remains live, all three contexts have real work events;
the startup-only watchdog correctly did not terminate a context that began work.

Additional informed QA of three latest paired articles found two concrete rationale
overclaims: unnamed developmental parameters cannot be categorically declared outside
the vocabulary; a reported exploration effect cannot be reassigned to spatial learning.
No original answers were repaired, no new A/B/human credit, no unsupported affirmative
label established in this purposive three-case cluster. Preserve these two owner holds
for review after the student's baseline, without exposing them beforehand. Exact
source/method/reviewer/thread bindings: `parent-checks/20261115T140604Z-informed-qa-three-recent-pairs.json`.
Remaining title proposals:13clean formatting candidates and6held conflicts; no new
corrections or body bindings beyond parent-03 are authorized by a count alone.

November 15, 14:03 UTC: verified 1,002 current A / 1,021 current B / 1,001 pairs,
zero invalid/stale reviews and zero source-integrity holds under the exact reviewed
continuity baseline. Nine pairs remain source-limited, leaving 992 reliability pairs:
539 exact label sets (54.33%), mean Jaccard 0.72038 across 822 nonempty unions.
Full per-label denominators/kappa and process/source checkpoint are private
`parent-checks/20261115T1403*.json`. Agreement is not accuracy or completion.

PID16918 finished draining normally by13:52:53; all final child-group receipts prove
exit and its lock disappeared. Current runner PID23024/session24631 began13:59:22,
same approved600batches/20records/3workers/baseline command, now with the reviewed
five-minute startup-only watchdog active. Two groups have advancing work; one is
startup-only under supervision. Do not overlap or interrupt healthy reviewers.

Parent independently passed all91focused source-upgrade tests, then executed and
inspected the bounded five-record `--provider pmc --upgrade-verified-abstracts` pilot.
Zero promotions: all five complete primary captures contain no body element;
four are body-unavailable, and the fifth also has an exact title punctuation conflict.
All original sources/index entries and full raw attempt receipts are preserved.
Proof: `parent-checks/20261115T1403-pmc-upgrade-pilot.json`. Do not infer bulk
continuation from these five unsuccessful leads; a further inspected modern-body
pilot is being prepared read-only. No source collector is currently active.

Five more printed-title formatting corrections were explicitly parent-reviewed:
fresh complete first pages viewed, original PDF/XMP/capture hashes rechecked,
strict primary identity replayed, no active/pending assignment overlap. Immutable
old/new rows and applied receipt: `citation-corrections/20261115-parent-03/`.
Data SHA256 is now `1447e8ff2acdbb0362e51f8742682418b84a0cd853ca710ec5942f6f2a3d1bda`;
13 total title fields differ, with no IDs, judgments, human contributions or other
fields changed. Eight source-integrity tests pass. The source agent is inspecting
all35pages of these five papers; body admission is still pending, not implied by
title correction. Source counts remain4,734promotions and2,510source-limited.

November 15, 13:50 UTC: current PID16918/session54423 is draining two healthy
siblings after startup-only `6c4263dd-d919-4357-a799-89dec0ae901a` timed out; its
old per-binding retry budget was already consumed, so no further automatic retry
was launched. Let siblings finish and prove actual exit; do not overlap them.
This runner began13:29 after PID98112 exited and its lock disappeared normally.
Canonical-kind schema has actual service acceptance: initial jobs staged4B/20A/16B
valid rows. Last observed coverage982A/1,001B/981pairs, zero invalid/stale or source
holds. NEXT natural launch gains the reviewed five-minute startup-only watchdog;
parent independently passed32scheduler/retry/watchdog tests, including fail-closed
lstat artifact probes, partial/unknown diagnostics, first-work cancellation and
ignored-TERM group cleanup. Current loaded timers remain20minutes. Retry budgets,
identities, ordinary hard cap, source criteria and account/model are unchanged.

Five more mechanical title corrections were explicitly parent-reviewed from fresh
printed first pages, publisher XMP and replayed primary IDs. Immutable old/new rows
and applied receipt: `citation-corrections/20261115-parent-02/` under runtime.
Current data SHA256 `cfcd8f54311cc14b70d7772166d3d5bbfdb552967b1661286a4acebc850339de`;
only eight total title fields differ, no IDs/judgments/other fields changed.
All27pages then received genuine source-agent inspection, five strict OCR promotions
and parent identity/artifact/hash checks. Total promotions4,734; source tiers:
1,691full text/7,291verified abstract/22OCR/617stored/1,893title-only;2,510limited.
No source collector active. Proof: `parent-checks/20261115T1258-localpdf-corrected-five.json`.

Six real records have no URL/DOI/source link. Coding-only UI/Worker/private SQL and
comparison fix now allow literal null solely for pinned-unlinked, no-access,
empty-label/candidate, undetermined/insufficient assessments with explicit gaps.
Public evidence rules unchanged. Parent passed28UI/Worker tests,24comparison tests
and local SQL44existing+15newassertions/five races/history/replay/rollback; logs
`/tmp/catalog-coding-db.ZNsdyl`. Updated browser fixture exists but execution and
rebuild are deferred while David is away. Do not claim latest UI browser/hosted readiness.

Historical human inventory found no answer export/CSV in repo. Prototype scores
may remain at browser localStorage key `catalog-first-pass-audit-v1` or in an
uninspected download.651legacy unattributed class-review markers are preserved,
not attributable frozen assessments;2,753TSV rows have blank verdicts/notes. See
`parent-checks/20261115T130028Z-historical-human-inventory-7bd51d46.json`.
Current instrument human n=0 is not a claim that David never scored any articles.
Synthetic student/owner orientation sheets and no-URL correction are private;
no actual rehearsal or human records were created.

New source feasibility found2,549verified-abstract PMCID leads (not body availability).
Agent prepared PMC-only `--upgrade-verified-abstracts`, initially excluding every
historically assigned/assessed UUID. Default limited-source queue unchanged;
only actual full_text can replace verified_abstract.90focused tests reported pass;
parent review/tests and inspected five-record pilot still required before network
or sustained use. See `fulltext-feasibility/20261115-agent-01/` and dry-run
`fulltext-feasibility/20261115-upgrade-mode-plan-01.json`. Receipt-only8PMCID leads
remain held. Assignment coordination is optimistic; stale-binding rejection stays
the final race defense. Next title set (35pages) is prepared but not parent-approved:
`citation-proposals/20261115-title-batch-03-parent-review/`.

November 15, 12:57 UTC checkpoint: 902 current A, 921 current B, 901 pairs;
zero invalid/stale rows or source-integrity holds. PID98112/session53824 remains
live. The startup-only `47b7e540-bb3a-4e5f-8491-dd78d7683227` timed out at
12:52:39 UTC; supervisor proved its child/group exit before the single permitted
fresh same-pass retry `04da8877-5edf-4717-a73d-40c8b5a3c1af`. Original reviewer,
thread, failed attempt and immutable per-binding retry budget are preserved in
`startup-retries/links/04da8877-5edf-4717-a73d-40c8b5a3c1af.json`. Two healthy
siblings continue; do not overlap or cancel them. No user approval was requested.
Current reliability: 892 eligible pairs after nine source-limited pairs excluded;
484 exact sets (54.26%), Jaccard 0.71924 across 736 nonempty unions. Full per-label
denominators/kappa and state/process checkpoint are `parent-checks/20261115T1237*`.

Source agent is preparing the next five shortest clean-extent formatting proposals
(27 pages), with no edits or body rebinding pending parent title review. Two short
alternatives have page-extent conflicts (`121=125` and `367-361`) and stay separate
holds; do not silently correct them. Student agent is preparing clearly synthetic,
unsaved orientation cards with a separate owner key; no actual human rehearsal is
claimed. Pipeline agent is locating preserved historical manual submissions without
reattribution, source/version guesses, or using retired import/generation tools.

November 15, 12:51 UTC: the three explicitly corrected citations passed fresh
all-page AI inspection and strict local-PDF preflight, then all three OCR sources
were promoted under the existing tested provider. Parent independently rechecked
every new source identity/hash and immutable artifact. Total promotions: 4,729.
Current source tiers: 1,691 full text, 7,291 verified abstract, 17 OCR, 622 stored
abstract and 1,893 title-only; 2,515 remain source-limited. No collector is active.
Current data hash remains `44bfb4b6c420c51b03760fe86bacf3c1280b3b41e9411b3be30f398da3127378`.
Source-only inspection receipts are under `local-pdf-inspections/20261115-agent-02/`;
parent verification is `parent-checks/20261115T1237-localpdf-corrected-citations.json`.
No original extraction, scientific judgment, identifier or human record was repaired.

Owner human-vs-AI comparison is now implemented locally in
`tools/dual-review/compare_human.py`; see `HUMAN-COMPARISON.md` for exact offline
export contract and limitations. Parent ran all 22 focused tests and a genuine
read-only n=0 check. Existing instrument human records are currently zero; older
historical manual/CSV reviews are preserved and not silently reattributed. The tool
separates actual human identity, baseline/assisted phase, source tier, exact method,
exposure/alignment and stale versions. Parent caught/fixed phase pooling in shared
descriptive strata and original-path symlink handling. Repeated article versions
or duplicate observations are held; no inflated independent n. No hosted export,
account verification or scientific accuracy claim is made. Private parent report:
`evidence/dual-review/parent-checks/20261115T1237-human-comparison.json`.

Coding PID98112/session53824 remains healthy. At 12:50, 902 A / 921 B / 901 pairs
were observed, with zero invalid/stale ratings or source holds. One startup-only
context (`47b7e540-bb3a-4e5f-8491-dd78d7683227`, started12:32:39UTC) remains under
its existing 20-minute supervisor. Let the tested bounded retry/cleanup operate;
do not cancel or overlap healthy work. Other contexts continue completing rows.

November 15, 12:44 UTC: three local bibliographic corrections were explicitly
parent-reviewed against printed title renders, exact publisher metadata and replayed
primary PMC identifiers: `b265240f-7919-43d9-acc3-71f257a8c98b`,
`0f69e843-0354-4714-8776-d23c411f6684`, and
`da79081c-21f8-4b1b-aab8-e00147ed403a`. Only joined/split spacing, case and raised
title footnote artifacts changed. No substantive title wording, UUID, identifier,
scientific judgment, human record, other field or index entry was altered. Full
immutable old/new records and proof are in
`evidence/dual-review/citation-corrections/20261115-parent-01/`; applied receipt
verifies data SHA256 `44bfb4b6c420c51b03760fe86bacf3c1280b3b41e9411b3be30f398da3127378`.
All 11,920 UUIDs/order retained; ten integrity tests passed. These are documented
local metadata fixes, not authorization for further automatic conflict correction.
The other 29 formatting proposals, initial-word question and substantive conflicts
remain held. Source agent is genuinely reading all eleven pages of the three
corrected papers before preparing fresh actual-citation-bound inspection receipts;
none of these three has yet been promoted. Their saved PubMed captures lack abstracts,
so do not spend another round of PubMed requests merely because titles now match.

Private student candidate queue is prepared:
`evidence/dual-review/student-preparation/candidate-review-queue-20261115T123439Z.json`.
It selects 24 current pairs (19 abstracts, two full text, three OCR; 13 exact-set
agreements, 11 disagreements) with ten owner-only after-baseline QA references.
It is purposive, not an accuracy sample, hosted assignment or human record. The
local human comparison/export tool remains under development and awaits review.

November 15, 12:36 UTC source continuation: the inspected two-record local-PDF
pilot and eight-record continuation both exited normally, recovering ten OCR
sources from title-only records. All thirteen pages were genuinely read by the
source agent; parent independently viewed/read both complete pilot pages and their
native text. Every new receipt, source identity, hash and private artifact was
rechecked. Total source promotions are 4,726. Current tiers: 1,691 full text,
7,291 verified abstract, 14 OCR, 625 stored abstract and 1,893 title-only;
2,518 remain source-limited. No source collector is active. No citation conflict
was corrected and no scientific/human judgment was fabricated or rewritten.

New local-PDF source prefaces expose specific bound inspection coverage notes as
metadata, including figure-heavy pages and corrupted/reordered circuit labels.
Original extracted characters remain intact. Parent ran 49 focused source tests;
all passed. The two-record pilot was inspected before the remaining eight.
Private verification: `parent-checks/20261115T1224-localpdf-pilot.json` and
`parent-checks/20261115T1224-localpdf-continuation.json` under the ignored runtime.

Current guarded state at 12:36 UTC: 882 A, 861 B, 861 pairs, zero invalid/stale
ratings or integrity holds. Reliability excludes seven source-limited pairs:
854 eligible pairs, 466 exact sets (54.57%), mean Jaccard 0.72192 across 703
nonempty unions. Full per-label denominators/kappas are preserved in
`evidence/dual-review/parent-checks/20261115T1236-compare.json`.
Current coding runner remains PID98112/session53824. Its first A/B group completed
in fresh contexts: the formerly rejected Vigilance UUID now has a new valid A
assessment, with the original rejected answer still preserved. Observed coverage
has advanced to at least 861 current pairs; do not overlap this healthy runner.
The proposed canonical-kind schema is parent-reviewed/tested for its next natural
launch only; actual service acceptance of that new schema still needs inspection.

Student agent is preparing a private 24-pair candidate queue and the missing local
owner human-vs-AI comparison tool. Do not claim that this analysis view already
exists or that student policy/account setup is complete. Parent QA notes currently
remain owner-only after-baseline references, not content shown in the baseline UI.
Operator, private study retention/removal terms, adjudication and redistribution
decisions remain pending; no hosted account, migration, import or deployment allowed.

November15,12:27UTC restart observation:842validA,842validB,841pairs;
zero invalid/stale saved ratings or source-integrity holds. Prior PID71819 finished
November14,21:38UTC after one invalid A label-kind row:Vigilance was returned as
phenomenon although canonical vocabulary says measure. Assignment
`b29dfd5a-ac59-4399-9ecb-72c1592b528e`, UUID
`23e33170-5dcd-4ea9-80d6-b2c4c49e0765`;19valid original rows were staged unchanged,
the rejected answer retained. Healthy sibling B rows completed; every recorded group
proved exited and its lock was removed normally. No later assessments were observed
until this parent resumed; cause of that overnight supervision gap is not established.
Do not describe it as continuous overnight execution.

At12:24UTC, launched current PID98112/session53824 using the existing saved runner
permission,600batches/20records/3workers and the same accepted legacy baseline.
Three fresh contexts have advancing private logs; do not overlap or restart them.
Fresh same-pass coding will cover the rejected UUID; never repair its original kind.
Parent reviewed a compact kind-partitioned output schema for a future natural
launch:all225canonical term/kind pairs accepted,900wrong-kind alternatives refused.
Schema38,580→46,200bytes(+19.75%), fixed five-kind branching rather than per-article
enums; scientific criteria/validation unchanged.24runner/retry tests pass. Existing
PID98112 retains its already-loaded schema. At its natural exit, verify actual
model-service acceptance of initial jobs; never overlap or restart a healthy run.

Current reliability:834eligible pairs after seven source-limited pairs excluded;
455exact label-set matches(54.56%); Jaccard0.72128 across685nonempty unions.
Full per-label denominators/kappas and private checkpoint:
`evidence/dual-review/parent-checks/20261115T1224.json` and companion comparison.
These are reproducibility diagnostics, not accuracy estimates. No new source/index
writes occurred. Source agent is checking unchanged-identity local PDFs; student
agent is preparing an owner-only24pair candidate review queue, not hosted tasks.

Heartbeat automation was updated through native tooling and read back ACTIVE,
15minute cadence, same target chat. Prompt now preserves accepted legacy baseline,
current source-provider plan and David's no-permission-interruption instruction.
Use already approved narrow commands; defer novel blocked work, never bypass.

Latest user steering: David is away for several hours and explicitly requests no
permission interruptions. Continue useful authorized work with existing permissions;
defer any newly blocked action and preserve its reason while continuing independent
work. Never bypass the sandbox or silently broaden global settings. Core review and
source runners have saved narrow command prefixes; keep those paths working.

Security follow-up completed locally: Playwright1.65.1 with matching Chromium
159.0.8154.6/revision1255 installed; default matching browser used, no old override.
Both normal portal and protected coding browser regressions passed. XML parser5.12.1,
Wrangler4.162.0, scoped Miniflare→Undici7.30.2 override pinned; npm audit returned
zero reported vulnerabilities. The override covers upstream fixes absent from the
audit database. Node engine requirement raised to22.12.0 to match Wrangler, actual
runtime26.12.1 unchanged; no claim of a whole-system/runtime security audit.
302core tests(300pass/2optionalnetworkskip),130focused source tests passed after
initial dependency upgrades; final override-specific checks are recorded below when
finished. Current runner71819/session96512 advances:563A/542B/542pairs observed,
zero invalid/stale rows or integrity holds. Do not restart or overlap it.

19:50UTC observation during18:49heartbeat and subsequent user questions:
503validA,482validB,482current pairs; zero invalid/stale saved reviews.
Old PID63553/session85511 exited1 after preserved reviewer timeouts and healthy
sibling completion. All recorded groups proved exited; lock removed normally.
Current PID71819/session96512 began19:47 with600batches/size20/3workers and
reviewed source-integrity guards. Do not overlap it. Preserve the extra argument
`--legacy-source-baseline evidence/dual-review/source-continuity-candidates/4a1e6635-d400-4ca4-a490-7eb4aae8090b.json`.
This is continuity-only metadata for4,270legacy sources, not new primary-source
verification. Guarded state has zero holds. All11,325indexed files matched bytes,
4,716modern receipts matched current identity/index/source proof, and all11,514
source bindings remain unchanged. Parent42Python and27focused Node tests pass.
Future identity/byte changes hold affected UUIDs and reopen recovery; every provider
rechecks rolling identity before promotion. No original source/judgment was altered.

All17pages of four already-local PDFs were rendered/read genuinely, with immutable
AI source-inspection records. Bounded localpdf pilot exited0 with fourOCR-text
promotions. Parent checked PDF/text/primary identity hashes and limitations. Total
source upgrades4,716; tiers1,691full text,7,291verified abstract,4OCR,625stored,
1,903title-only (2,528source-limited). No collector is active; PubMed/Crossref/PMC
untouched queues exhausted.71remaining local leads have a private citation report
`evidence/dual-review/citation-proposals/20261114/proposals-reviewed-01.json`:
32visual title-artifact proposals, one initial-word editorial question, four
publisher/PMC conflicts held. None applied; title inspection is not body review.

Protected online student workflow has local parent acceptance:74Worker tests,
6importer tests,44SQL assertions plus5actual local concurrency races, final mocked
browser contract passed(session98690). Nine-asset candidate preserves normal portal
behavior; coding/auth/privacy gates remain off. No hosted end-to-end account test,
migration/import/deployment or account activation occurred. Informed scientific QA
of6purposive pairs found adjudication needs; originals unchanged. Private
`parent-checks/20261114T192320-informed-qa-six-pairs.json` records exact bindings,
not another independent pass or an accuracy estimate.

User reports excessive approvals and needs unattended operation. Existing narrow
runner/source prefixes are saved; prefer approved commands. Novel commands still
require normal approval. Official guidance supports user selecting "Approve for me"
below composer if available; do not change global settings or bypass approvals.
Keep computer awake/app running. User also asked about Playwright security:
installed1.63.0 and cached Chromium1234 were not current. Stable1.65.1 verified
against official npm/release. Audit found parser and Wrangler/Undici advisories;
single explicit local dependency update pending(exec cell273). Do not run more
browser checks with old override. Verify final audit and bundled browser before
claiming remediation. Article coding continues separately.

18:47UTC observation during18:32heartbeat:444validA,422validB,422pairs;
zero invalid/stale saved reviews. Runner PID56214/session84072 is draining after
one B citation-hash length error (65characters, expected64). It staged19unchanged
valid rows and retained the rejected row (`14bba2e3-f00f-4411-a20d-0f3051319b99`,
assignment `bba04947-0913-4c3f-8128-9b188d063319`). Do not overlap it: remaining
active assignment `50d6e502-0e62-43fc-a3b5-7bbab9107c56` is the permitted retry of
an earlier startup-only timeout. The first automatic retry successfully completed
20ratings (`1389c6e9...` → `f3767177-11f8-401a-8d1e-19a38742a8ec`) with original
failure/identities/budgets retained. All group liveness remains recorded in owner.

Parent prepared two tested engineering fixes for the next natural launch only:
compact64-hex hash-format constraints (exact binding validation unchanged), and no
new automatic startup retry once a sibling failure has already forced a drain.
Existing healthy attempts are not cancelled.22focused Node tests pass. This avoids
the earlier large enum experiment and does not alter protocol/codebook hashes or
scientific judgments. Inspect actual first-job events at activation; never repair
the original malformed hashes.

PMC100x9 exited normally. All tested provider phases have finished; no source
collector is active. Total4,712source upgrades:4,704PubMed abstracts plus8PMC
promotions. Current source tiers:1,691full texts,7,291verified abstracts,629stored,
1,903title-only (2,532source-limited). Current PubMed/Crossref/PMC eligible remaining
queues have zero untouched requests; do not blindly repeat exhausted phases.
Source agent is checking75remaining UUIDs/76already-local PDF hashes under strict
publisher identity/full-page requirements. No file is admissible as-is yet; four
strongest DOI+title candidates need fresh full-body inspection. No new index writes
or downloads authorized by a guessed identity or OA flag; inspect its tested plan
and actual source receipts before any pilot. New weekly IDs still join rolling queue.

Parent reviewed new protected API and independently reran70Worker tests, passing.
SQL and frontend integration remain under development/test: bounded cursor paging
was added after catching the >1,000-task queue failure; superseded human history
must stay reachable read-only, while stale writes/reveals remain rejected. Backend
agent reports local SQL/security/concurrency checks passing and is finishing edge
cases; parent has not independently accepted SQL yet. Frontend has a fresh nine-
asset candidate for mocked browser QA; existing eight-asset dist is preserved while
an explicit previous-profile build migration is tested. No readiness flags/accounts,
hosted data, deployment or Git pushes changed. Private checkpoint:
`evidence/dual-review/parent-checks/20261114T1832.json`.

18:29UTC observation during18:13heartbeat:404validA,403validB,383pairs;
zero invalid/stale saved reviews. Coding PID56214/session84072 continues; do not
restart it. A startup-only job from18:12is approaching its existing20-minute
supervisor threshold; let the tested bounded retry/cleanup handle it and inspect
receipts on the next check. Three sampled completed reviewers used only their
packet directory; no external/other-review reads or tool-output truncation markers
were found in those sampled logs. This is sampled execution QA, not a guarantee.

Crossref100x20 finished normally with zero promotions. Parent confirmed exit and
absent lock before the five-record PMC pilot: one verified primary obituary
abstract recovered, two identity mismatches and two missing-prose outcomes retained.
Parent inspected exact PMCID/title identity, raw response completeness and the
marked extraction limitations. PMC100x9 is now active PID58619/session78705;
five batches completed at the initial check. At18:27,6PMCpromotions (one structured
full text and five abstracts) brought total source upgrades to4,710. Parent read
the complete3,986-character new body for `7baa0172-4b23-460d-9497-c8a693be700b`:
a commentary with four paragraphs, all supplied identifiers matching and back-
matter omission explicit. Full-text retrieval does not establish empirical status.
After PMC actually exits, inspect remaining source leads; do not repeat exhausted
Crossref/PubMed batches. Heartbeat provider plan updated and read back ACTIVE.

Local student-review bridge now has parent acceptance:9focused Python tests and
independent browser fixture passed, including source-only isolation, immutable
baseline before reveal, separate notes, own progress/next navigation, mobile,
Host/Origin rejection and stale async guards. Run instructions:
`tools/dual-review/LOCAL-REVIEW.md`. No real human records were fabricated.
The agent's earlier test approval had stalled; parent interrupted only that agent
turn, diagnosed the pending sandbox approval, and the single scoped browser command
was then approved/run. No source/coding process was interrupted or approval bypassed.

Actual protected online integration is being prepared locally in parallel:
pipeline_throughput owns private SQL/RPCs/importer/tests, crossref_recovery owns
Worker coding routes/tests (default-off ENABLE_CODING), and student_review_readiness
owns explicit source-only portal startup/UI/tests. Coordinate their documented
seams; no hosted migration/import/deployment/accounts or privacy activation allowed.
None of this online extension has final parent acceptance yet. Local tests needing
sandbox escalation should use one normal narrow request after code is reviewable.
Private checkpoint: `evidence/dual-review/parent-checks/20261114T1813.json`.

18:00UTC observation during17:58heartbeat:324validA,323validB,323pairs;
zero invalid/stale saved reviews. Runner PID56214/session84072 remains live and
advancing; all three initial jobs under the restored schema completed with no
rejections. Missing B ratings, including the earlier citation-hash failure, were
generated in fresh contexts. No answer/binding repair or restart was needed.
Source PID55662/session98413 continues Crossref100x20; eight batches completed
at the initial check, zero promotions. Completed source upgrades remain4,704.
960Crossref receipts later inspected:812missing abstracts,99identity mismatches,
48refused redirects, one404; no rate/auth/network failures in that snapshot.
Preserve these conflicts rather than relax identity criteria.

Parent inspected the complete primary abstract and current A/B ratings for
`068edce3-607f-4924-91c8-c9bf98f21eb1`: both now agree on four explicitly
qualified proposals, preserve held Discrimination/Stimulus Control candidates,
and do not affirm formal equivalence from within-class transfer. This targeted
check is not an accuracy estimate. Private checkpoint and full current reliability:
`evidence/dual-review/parent-checks/20261114T1758.json` and companion comparison.
Local student bridge final guards/browser acceptance remain pending.

17:50UTC observation during17:43heartbeat:305validA,283validB,283pairs;
zero invalid/stale saved reviews. Numeric-PMID PubMed continuation exited normally
after six batches, adding three verified abstracts (4,704total completed upgrades).
Parent confirmed its session exit and absent acquisition lock before launching
Crossref100x20. Active collector PID55662/session98413; first batch completed
with zero upgrades. Do not overlap another source writer.

Coding preserved19valid B rows from one partial batch and rejected the remaining
row unchanged because its citation hash omitted three characters. Healthy siblings
finished; the runner exited and released its lock after proving every group exited.
Original failure: `e18ffa42-763f-4dab-8c92-977bf124e54e`, UUID
`068edce3-607f-4924-91c8-c9bf98f21eb1`. A temporary schema-enum experiment to
prevent binding transcription errors encountered immediate `max_output_tokens`
failures in three fresh contexts; failed schemas/logs remain preserved. The parent
restored the previously working schema, reran21focused tests, and restarted only
after all attempts exited. Causation is not established. Current runner
PID56214/session84072 started17:48:49UTC, three actual fresh contexts; advancing
work events verified. No scientific answer or binding was repaired.

Parent reviewed the optional direct PMC provider and independently reran143focused
source tests, all passing. It may receive a five-record pilot after Crossref has
actually finished and released the shared lock; inspect raw primary identities,
body prose and extraction limits before sustained use. No real PMC requests yet.
Known PMCID leads are not proof of recoverable full text. Existing verified
sources remain skipped; receipt-only identifiers are not silently inserted.

Parent normal-portal browser regression passed after rebuilding, including real
read-only Worker and mocked authenticated contribution/moderation. The local
review bridge still awaits final stale-response guards and parent browser
acceptance; no hosted readiness claim. Private checkpoint:
`evidence/dual-review/parent-checks/20261114T1743.json`.

17:40UTC observation during16:16heartbeat:285validA,244validB,244pairs;
zero invalid/stale saved reviews. Initial70-batch PubMed process exited normally;
4,701completed index upgrades remain preserved. Source tiers currently count
1,689full texts,7,283verified abstracts,637stored abstracts and1,905title-only
records among11,514canonical articles. Completion of an assessment and supportable
substantive tagging remain distinct.

Another startup-only reviewer timeout stopped the old runner after draining
healthy siblings. Parent reviewed/tested21Node runner/retry tests and26current
Python tests, all passing, then resumed coding at17:37UTC after confirming session
exit and absent lock. New runner PID54938/session57250 has three advancing reviewer
logs. It now permits one narrowly bounded fresh-context retry for a proved-exit,
startup-only timeout, with immutable per-UUID/pass/source/method retry budgets.
Work/output/auth/capacity/validation errors cannot trigger that retry. Group cleanup
keeps SIGKILL escalation through leader exit; unproved groups retain a documented
`cleanup_required` lock. Inspect every recorded group before any lock recovery.

Parent reviewed a legacy numeric-PMID input compatibility fix and reran89focused
source tests, all passing. It admits only exact positive safe-integer PMIDs,
preserves original metadata, and keeps conflicts/malformed identifiers rejected.
532source-limited records became eligible for PubMed;26malformed DOI-URL records
remain held. A five-record pilot retained three absent-abstract outcomes and two
title mismatches unchanged. A six-batch100-record continuation is active:
source PID54540/session51589, four completed batches observed with no upgrades.
Do not duplicate it. After its actual exit, use the reviewed Crossref provider
with100-record batches (up to20) before repeating exhausted PubMed attempts.
The Crossref five-record pilot made five public requests, yielding four missing
abstracts and one refused redirect, zero promotions; raw receipts are preserved.

Subagents are implementing a loopback-only, blank-before-reveal review mode in
the existing portal and a strictly identity-checked PMC recovery route. Neither
has parent acceptance or live activation yet. The existing hosted workflow still
does not display the new private A/B assessments; do not claim student account
readiness. Local baseline drafts must remain separate from authenticated reviews.
The heartbeat source plan was updated through the app tool and read back ACTIVE
every15minutes in this chat. Private checkpoint:
`evidence/dual-review/parent-checks/20261114T1616.json`; targeted model-boundary
holds and full per-label reliability are preserved beside it.

16:11UTC observation during16:01heartbeat:225validA,204validB,204pairs;
no invalid/stale saved reviews.4,696completed abstract index upgrades observed.
One reviewer produced only startup events and timed out; its failed receipt and
logs remain preserved. The runner drained healthy siblings, exited with status1,
and removed its own lock. Parent confirmed exit before restarting the authorized
three-worker command. New runner PID51794/session52186 has fresh reviewer receipts;
one event log already advances beyond startup. Source PID6773/session78033 remains
healthy, with61completed sustained batches. Do not duplicate either process.

Parent reviewed the optional Crossref collector and reran75focused tests, all
passing. No real Crossref requests yet. After the current70-batch PubMed process
actually exits and releases its shared acquisition lock, preview then pilot five
Crossref candidates with `--provider crossref --limit 5 --execute`; inspect raw
receipts and identity checks before sustained acquisition. This route may recover
publisher-deposited abstracts from DOI leads PubMed could not resolve. It does
not establish full-text access or justify filling source gaps. A read-only
resilience review is considering bounded fresh-context retry for startup-only
timeouts; no retry code or live runner settings have changed. Private receipt:
`evidence/dual-review/parent-checks/20261114T1601.json`.

15:46UTC heartbeat:165validA,144validB,144pairs; no invalid/stale saved reviews.
4,146completed primary-abstract upgrades observed. Three coding slots and source
collector remain healthy and advancing; acquisition completed batch55. A bounded
subagent is preparing an optional strictly identity-checked Crossref deposited-
abstract route with mocked tests. No new-provider requests or overlapping index
writer permitted until parent review and PubMed collector completion. Private
receipt: `evidence/dual-review/parent-checks/20261114T1546.json`.

15:31UTC heartbeat:125validA,124validB,124pairs; no invalid/stale saved reviews.
3,715completed primary-abstract upgrades observed. All three initial jobs under
the new dispatcher completed20records each with no rejected rows; three fresh
jobs started without waiting for a batch barrier. Source collector advanced
through batch49. Both live sessions confirmed progress; no restart was needed.
Parent read two agreeing abstract-bound pairs and preserved their scope limits.
Private receipt: `evidence/dual-review/parent-checks/20261114T1531.json`.

15:24UTC recovery from14:36heartbeat:85validA,104validB,84pairs remain preserved;
3,507completed source upgrades observed. Old coding runner exited after one A
startup timed out; its completed B ratings were retained. Parent reviewed and
tested the new dispatcher (11Node+16Python tests passed), then restarted only the
stopped coding runner with `node tools/dual-review/run.mjs --batches 600 --size 20
--workers 3`. Three new reviewers have advancing event logs; source collector
continues through batch46. Packet-only child CLI calls now skip unused remote
MCP startup using per-invocation overrides, avoiding irrelevant OAuth refreshes.
No user credentials, global connector settings, model, billing or login changed.
Preferred recovery command now includes `--workers 3`. Private receipt:
`evidence/dual-review/parent-checks/20261114T1436.json`.

14:21UTC heartbeat:85validA,104validB,84pairs; no invalid/stale saved reviews.
1,848completed primary-abstract upgrades observed. Both existing workers remain
live and advancing; A is still reviewing after B completed the current20-record
group. An optional three-worker dispatcher is being developed/tested by a bounded
subagent to reduce idle time; do not restart the healthy live runner to activate it.
Parent review and focused tests are required before activation at a natural exit.
Private receipt: `evidence/dual-review/parent-checks/20261114T1421.json`.

14:06UTC heartbeat:85validA,64validB,64pairs; no invalid/stale saved reviews.
1,439completed primary-abstract index upgrades observed. Both existing sessions
returned advancing output; B is still running on the current20-record group after
A completed. No duplicate dispatch or restart was needed. Private progress receipt:
`evidence/dual-review/parent-checks/20261114T1406.json`. No user action is needed.

13:51UTC heartbeat:45validA,44validB,44pairs; no invalid/stale saved assessments.
Both existing workers were confirmed live by session output and advancing receipts.
Over1,000primary abstracts have now been recovered (1,043completed index upgrades
at inspection). Parent source-checks preserved an A Overshadowing criterion hold
and an apparent B compound-stimulus omission for later adjudication. See private
`evidence/dual-review/parent-checks/20261114T1351.json`. No new dispatch was needed.

Newest instruction: continue at full available capacity without discretionary
pauses. Heartbeat `complete-catalog-corpus-review` has been updated, retargeted
to this chat and verified ACTIVE every15minutes. It supervises the new dual-review
runner/source collector and resumes stopped work; it must not restart the old ABC
workflow or duplicate healthy workers. Last check:26validA,24validB,24pairs.
The first20-record continuation preserved20A+19B; one B row had a duplicate label
and was rejected unchanged. The runner was promptly restarted to retry missing
ratings in fresh contexts. Source acquisition is still active; inspect current
receipts rather than copying the earlier85/238source counts.

The database remains a growing corpus; do not freeze ingestion. The current user
priority is complete AI coverage and independent duplicate coding before the
student starts reviewing, with a meeting described as Wednesday. Use the existing
online contribution system (`community.js`, `article-popup.js`), not a separate
student site. User has requested high effort and parallel agents.

Historical `coverage.py state` has 11,514 canonical articles and 7,848 untouched;
2,896 distinct report UUIDs plus legacy flags account for its first-pass coverage.
There are 1,487 distinct informed-audit UUIDs. These audits exposed pass A and
cannot serve as independent B ratings. These figures are coverage, not accuracy.

Scientific QA found old forced tagging instructions and silent 80,000-character
truncation. All 400 batch-44/45 UUIDs have method-recoding holds; 15 sources were
clipped. See `../corpus-review/quality-audit-20261114.md` and
`reports/ai_first_pass/quality-holds-20261114.json`. Original reports and canonical
data remain preserved. The old generator/import commands now stop explicitly.

New continuation: `tools/dual-review/README.md`, `review.py state`, and
`review.py compare`. Independent judgments are source/method-bound, immutable,
and private under `evidence/dual-review/`. They do not auto-publish classifications
or change visibility. `run.mjs` uses fresh Codex CLI contexts at high effort;
bounded A/B workers share evidence but not answers. Full texts are not truncated.
Read `executor.lock/owner.json` and actual process state before recovery; never
delete a lock simply because the chat restarted. Failed attempts do not count.

The existing preview still disables accounts/contributions. The user has NOT yet
approved operator/retention policy choices or a live deployment. Asked what
operator/contact means; explain these are public privacy-page responsibility and
contact fields. The existing contact is already cox.david.j@gmail.com. Do not
silently add an operator identity or turn on readiness flags.

Verification: see newest entry in `verification.md`; refresh live dual-review
counts rather than copying any pilot count from this handoff.

Latest local checkpoint:6validA,5validB,5paired diagnostics. No estimate of corpus
accuracy;3of5paired label sets match exactly.85primary abstract upgrades recovered
from105externally permitted lookups; original sandbox network failures are separate.
New live commands launched: `node tools/dual-review/run.mjs --batches 600 --size 20`
and `node tools/dual-review/acquire.mjs --limit 100 --batches 70 --execute`.
They preserve private receipts and stop on errors. Confirm actual execution after
restart. Existing contributor chip UI passed browser regression after rebuilding.
No source classification, hosted database, human review or deployment was changed.

Updated September 13, 2026, after the source-link preview correction and the
start of a frozen whole-corpus review run. Coverage below is not completion.
Read this as a dated status record; verify current state and
follow the newest user request.

## Immediate Resume Point

**Newest status:** the whole-corpus review automation is PAUSED after the user
questioned the cost of the article-by-article A/B/C workflow. Main ledger:
91 valid A/B/C, 0 supported, 9 provisional, 82 needs_human, 11,829 pending,
0 errors. Selected linked/revised versions represent 91 distinct articles:
7 provisional and 84 needs_human. Six provisional proposals have active parent
quality holds. No reviewer process, source agent, cycle lock, or writer lock is
active; no reset credit was consumed.

Three newest full-text cycles cover Green et al., Blough, and Schlosberg. Parent
inspection of all 21 original pages placed Green and Blough on targeted C-recheck
holds for schedule-criteria problems. Schlosberg's non-empirical/needs_human C is
clean as an AI proposal. Before resuming broad coverage, redesign the pipeline
around batched first-pass classification, selective second review/adjudication,
and a stratified qualified-human gold standard. Do not reactivate the old hourly
automation by default. Exact hashes and resume instructions are in
`../corpus-review/current-run.json` and private receipt
`assignments/pause-checkpoint-20260913-1620.json`.

Latest checkpoint, after September13's14:50UTC continuation, supersedes the
historical counts below. Main ledger:88valid A/B/C,0supported,7provisional,
81needs_human,11,832pending. Selecting three linked upgrades and seven exact C
revisions gives88distinct,0supported,5provisional,83needs_human,11,832pending.
Four of the five recorded provisional proposals have NEW targeted-recheck holds;
earlier parent acceptance does not clear them. Read `parent_quality_holds` and
exact selected path/hash references in `../corpus-review/current-run.json`.
Processing counts are not supported coding or human validation.

Three successful bounded main cycles added four full-text UUIDs: Kelleher/Cook,
Valenstein, Weissman and Weiss/Laties titration. Parent read all55original pages
and required fresh C rechecks for all four. Each checked revision is separately
archived, validated and selected needs_human; originals are unchanged. Titration
cycle89e85551-d007-4a27-ba19-f088685cbfd1 failed before A ingestion because a null
phenomenon appeared in an affirmative array. The output schema was repaired to
match the existing ledger/codebook; the failed answer was preserved, not edited.
Fresh cycle2bb0680a-2ec6-4e16-9be4-5d72f489e241 completed with new identities,
unchanged source/account/model and read-only reviewer sandbox. Its original C
also required a fresh parent-requested recheck. No failed output counts.

Next: read source-access/source-followup and recheck the four named older holds
(conjunctive, Hoffman/Fleshler, risky choice, prairie voles), alongside continuing
new source-first cycles. The832file inventory is unchanged; v5 has nine complete
body inspections, all already reviewed. No further body is prepared. Three next
local candidate leads are in current-run.json; do actual identity/body inspection
before coding. Preserve original author/OCR/interval discrepancies. Titration's
p23620-versus30second FR30 inconsistency is real; a suspected p2342second FR10
reading was parent error, corrected to20seconds after300dpi source inspection.

One targeted PMC metadata response confirmed the conference PMCID/DOI/title link
but did not resolve20PDFpages versus the249-269indexed extent. It returned no
body/abstract prose and an explicit XML-download restriction. Preserve the raw
response and partial reconciliation; no conference review or admission occurred.
PubMed/OpenAlex were previously live-tested; no new OpenAlex call or Wiley login
was needed. Final suite278tests:276passed,2optional network skips; focused64passed
and independent schema review found no actionable issue. Tests do not measure
scientific accuracy. Final recount revalidates every selected artifact/hash;
nine PDF byte hashes and data/taxonomy/codebook/protocol hashes are unchanged.

All known CLI/test sessions exited, subagents closed and locks absent. Hourly
automation was independently confirmed ACTIVE; it is not a currently running
reviewer. No human contributions, public data, database, Git commit or deployment
changed. See the newest verification entry and immutable private parent receipts.

The newest priority is the author's third request to actually finish coding the
whole corpus with adversarial review. Read `../corpus-review/current-run.json`,
`../corpus-review/RUNBOOK.md`, and its frozen protocol before doing launch work.
All 11,920 UUIDs are frozen in run `f53fc5a6-5cd6-49c3-a1b9-585fae18a6b2`.
The live resumable executor has completed three bounded cycles plus two diagnostic
sets: 42 records have valid A/B/C, 11,878 remain pending. The 42 comprise zero
supported, three provisional and 39 needs_human outcomes, mostly source-limited.
Parent inspected all C judgments, caught shared errors and held rejected attempts,
and verified successful resume without duplicate dispatch/ingest. These are staged
AI assessments, not fully source-coded articles or human scientific validation.
Do not mistake setup, a completed batch, old AI flags, or the old 480-record audit
for whole-corpus completion. Read `../corpus-review/source-followup.md` for source
and citation repairs alongside the main queue. Next default manifest UUID is
`4116b027-fef7-46ab-82b9-b155d7edba1d`; derive live status rather than trusting it.
An hourly Codex heartbeat `complete-catalog-corpus-review` is active for recovery;
verify its state and actual persisted progress, not just the scheduler's presence.
It is instructed to execute up to three further bounded cycles per wake and
perform parent checks, not merely send updates. Do not buy capacity or consume
reset credits; preserve and resume after any actual capacity interruption.
No new scientific classifications have been published. The previous UI release
changes Copy Article Link to Open article in a separate tab, and clarifies the
legend as AI review recorded / No AI review recorded.

Both Cloudflare and Supabase tools are loaded and verified using existing
authorization. Cloudflare account GET returned HTTP 200; Supabase project and
organization listing succeeded after the latest restart. No further reload or
login is needed for the current setup. Do not repeat setup or OAuth merely
because of a restart. Reauthenticate only if the existing connection actually
fails authentication. A separate read-only preview is now deployed; registration
and contributions remain disabled. This supersedes older no-deployment notes.

The author is on their phone and explicitly approved this read-only preview:
https://catalog-of-behavioral-principles-and-processes-preview.behavioral-process-catalog.workers.dev

Use the `preview` Wrangler environment, not the unchanged top-level production
configuration. Current Worker version: `74037388-a413-439d-ae36-c51b5b7a11ae`.
It serves a verified static snapshot (11,360 public articles), not live Supabase
queries. It has no Supabase URL/key, `READONLY_PREVIEW=true`, `PRIVACY_READY=false`,
and `ENABLE_GITHUB_AUTH=false`. The preview guard blocks accounts even if live
bindings are accidentally supplied later. All responses carry noindex/nofollow/
noarchive directives; this is a public link, not private access control.

Real HTTPS/API and headless Chromium desktop/touch-phone checks passed. A clipped
first phone navigation tab was fixed and rechecked; the local browser regression
suite and all 101 unit/release tests passed. Initial TLS handshake failures
resolved after the new hosting address activated; never disable TLS checks or
repeat account setup. All deployment/test processes exited. See the final
preview record in `verification.md` for hashes, screenshots and remaining gates.

The author now chose a SEPARATE PRO ORGANIZATION for the catalog after reviewing
the approximately $25/month baseline for one Micro project, excluding taxes,
add-ons, and overages. This supersedes the earlier choice to put the catalog in
`bds-lab`. Keep `bds-lab` and all its projects unchanged on Free.

The author created the organization in Chrome. Their screenshot shows its actual
name as `Principles and Processes` with a PRO badge. They then reported `created`
after receiving project setup guidance. Do not create another project or request
another purchase. The recommended project name was
`catalog-of-behavioral-principles-and-processes`, Micro compute, Americas region,
Data API enabled, automatic table exposure disabled, and automatic RLS enabled.
These were recommendations, not independently verified submitted settings.

The author supplied project `xwnyfpzepbwqnghsjqwm`. Direct access WORKS with
the existing MCP authorization even though listings still show only `bds-lab`.
Do not restart or repeat MCP OAuth because of those incomplete listings.
Verified actual project name: `david-j-cox's Project`, organization
`Principles and Processes` (`ehepwnbrtjbchtcywuik`), plan `pro`, region
`us-west-2`, status `ACTIVE_HEALTHY`, PostgreSQL 17.6. Do not create a duplicate
project or alter the existing free organization. Compute size was not verified.

The catalog schema and the optional RLS-helper permission fix are now applied.
All six catalog tables have RLS and deny direct browser-role access. Hosted
public reads work; signed-out/private operations are denied. The import is now
COMMITTED and verified: 11,920 articles and version-1 revisions, 11,360 public,
560 excluded, 651 preserved historical signoffs, zero authenticated reviews,
proposals, profiles, moderators, or Auth users. Every reconstructed source
record matches the local source fingerprint. No scientific fields were changed.

The MCP `execute_sql` connection runs as `supabase_read_only_user`, with both
transaction/default read-only settings on. A no-row UPDATE failed with `25006`;
the server log confirms it. The MCP URL has no read_only parameter. Schema
migrations work through the separate `apply_migration` tool. Do not change roles,
disable read-only settings, or disguise an import as DDL to bypass that boundary.

Supabase CLI 2.117.0 is now AUTHENTICATED through the author's approved one-time
Chrome sign-in. `db query --linked --project-ref xwnyfpzepbwqnghsjqwm` works as
`postgres` with read-only mode off. Keep this separate supported write connection
and the existing MCP read connection; no new login or restart is needed.
Troubleshooting history only: the interactive login needed `--no-browser
--output-format text --agent no`; the verification prompt requires a carriage
return, not a newline. An exec PTY was not accessible through the app terminal
panel. A private Mac dialog and the CLI login have both exited; no input is
pending. Never record/reuse verification codes or login URLs, inspect saved
tokens, control Chrome, or log out the working connections.

The single 18.5 MB SQL API upload failed with HTTP 413 and saved nothing. A
checksum-verified, owner-only staging transfer then succeeded in 39 pieces.
Both hosted rollback and commit runs verified the exact original file and all
records. The staging table was dropped in the final commit. Do NOT import again
or recreate staging to resume. Temporary artifacts remain in
`/private/tmp/catalog-staged-upload-20260912-v2`; they are not public assets or a
backup. `supabase/.temp/` is ignored to keep local CLI connection state out of Git.

The populated public index initially exceeded the 3-second anonymous statement
timeout. A tested set-based index migration reduced measured DB execution from
3587.835 ms to 923.543 ms. The complete anonymous HTTPS suite now passes; its
index request took 2233 ms including transfer/JSON parsing. Role timeouts and
access controls were NOT relaxed. These are individual measurements, not a
load test. Authenticated website/email flows remain unverified.

All three migrations received server-generated versions. See the mapping in
`verification.md`; reconcile history before any future CLI migration push.
Do not replay the catalog migration against its existing schema.

## Cloudflare Setup

- Wrangler login succeeded and `wrangler whoami` verified the selected account.
- The main Codex MCP connection, `cloudflare`, completed OAuth. An unsandboxed
  `codex mcp list --json` confirmed `auth_status: o_auth` before this handoff.
- Only two Cloudflare MCP connections remain configured and enabled:
  `cloudflare` at `https://mcp.cloudflare.com/mcp` and public `cloudflare-docs`
  at `https://docs.mcp.cloudflare.com/mcp`. Documentation needs no login.
- Removed `cloudflare-bindings`, `cloudflare-builds`, and
  `cloudflare-observability` at the user's request after their separate login
  flows caused repetitive authorization prompts. Do not restore them by default.
  The main connection is the intended authenticated Cloudflare integration.
- Installed 14 official skills from `cloudflare/skills` into
  `/Users/davidjcox/.codex/skills` using the local skill installer with Git.
  The initial Python HTTPS download failed certificate validation; Git succeeded
  without disabling certificate checks.
- MCP configuration is in `/Users/davidjcox/.codex/config.toml`. Let Codex and
  Wrangler manage credentials; never copy tokens into project files, handoffs,
  logs, or chat. No account-management commands remain waiting for OAuth.
- Sandbox-only MCP listings reported authentication as `unknown`; that was not
  evidence of expired credentials. The normal keychain-access check verified
  the successful main login.
- Initially the subdomain lookup returned 10007 (not yet configured). During the
  authorized preview deploy, Wrangler registered `behavioral-process-catalog`.
  Its workers.dev address and preview routing are verified. Do not create another.
- MCP reads work, but its attempted subdomain creation returned 10000. The
  separately authorized, already logged-in Wrangler connection completed setup
  without another login. Do not repeat OAuth because of that MCP write limitation.

## Supabase Authorization and Browser Preference

- Added `supabase` at `https://mcp.supabase.com/mcp` in the personal Codex config.
- Default OAuth registration failed before sign-in because the advertised scope
  list included unsupported values. Explicit supported scopes with DCR succeeded:
  `organizations:read,projects:read,projects:write,database:read,database:write,analytics:read,environment:read,environment:write,secrets:read`.
- The successful command was `codex mcp login supabase --scopes <list above>
  --oauth-client-registration dcr`. This is troubleshooting history, not an
  instruction to run login again. The CLI confirmed
  `Successfully logged in to MCP server 'supabase'.` and exited normally.
- Opened the generated authorization URL in Google Chrome. The author completed
  sign-in and consent. Do not retain/reuse that one-time URL or its callback data.
- User explicitly wants authorization launched in Chrome so they can sign in
  themselves, not computer/browser automation. Use a browser launch only when
  needed; do not inspect or control Chrome, read saved passwords, or request
  Computer Use permissions for authentication.
- After the latest restart, project and organization listing both succeeded.
  The organization is `bds-lab` (`dpczptdfdgrimpaqkfdh`). Listed projects:
  `perturbation-of-behavioral-trajectories` (inactive), `published-landscape`
  (active/healthy), and `eigenvectors-eigenvalues` (active/healthy). No catalog
  project was found. No existing project data or schema was inspected.
- The author selected `bds-lab` and approved a separate project. `get_cost`
  returned `{type: project, recurrence: monthly, amount: 0}`. `get_organization`
  confirmed `plan: free`. `published-landscape` and `eigenvectors-eigenvalues`
  are both active/healthy; the third project is inactive. Supabase's
  [billing FAQ](https://supabase.com/docs/guides/platform/billing-faq) limits free
  accounts to two active free projects; paused projects do not count. The $0
  quote does not establish an available project slot. Paid subscriptions apply
  organization-wide, not to one selected project inside a free organization.
- The author subsequently chose a separate Pro organization for the catalog.
  The earlier $0 project quote applies only to `bds-lab` while on Free; do not
  reuse it as a quote for the new organization. Direct project/org verification,
  schema migrations, and hosted read/access checks are now complete, as recorded
  above. Import is complete; hosted application sign-in remains pending. No
  existing project was altered.
- Official `supabase` and `supabase-postgres-best-practices` skills were installed
  from `supabase/agent-skills` using the approved skill installer with Git.
  Read them for subsequent database work; do not reinstall or restart for this.

## Project Decisions

- Website deployment name: `catalog-of-behavioral-principles-and-processes`.
- Public privacy/account contact: `cox.david.j@gmail.com`.
- Supabase: separate Pro organization for the catalog only; leave `bds-lab`
  and its existing projects on Free. Approved baseline discussed: approximately
  $25/month for one Micro project, not authorization for extra paid resources,
  larger compute, add-ons, or disabling spend controls.
- The read-only preview uses the provider-supplied address above. No custom domain
  or Cloudflare plan upgrade was purchased. The eventual live URL remains open.
- Planned hosting: Cloudflare Worker and static assets; Supabase for Auth and
  PostgreSQL. Keep GitHub for source, review, CI, and release archives.
- The user approved implementation/review subagents only with parent verification
  and validation of their backend work. Earlier agents are finished and closed.
- Existing article edits/reviews require sign-in and happen in the article popup.
  Preserve the default Map of Articles, hover-wheel zoom, drag pan, visible cursor,
  and clear distinctions between AI coding and authenticated human review.
- Scientific accuracy and adversarial scrutiny matter. Never equate automated
  engineering checks or historical AI coding with validated scientific labels.

## Implemented and Checked

See [verification.md](verification.md) for evidence, hashes, and limitations.

- Worker APIs and secure Supabase session handling; authenticated proposals,
  reviews, moderation, revision history, rate limits, and privacy readiness gates.
- Database RLS/private tables, identity separation, evidence/version checks,
  idempotent retries, stale-edit rejection, no self-moderation, and proposal quotas.
- Static release tooling, source UUIDs, exclusion/provenance checks, CI definitions,
  browser contribution flows, and launch/governance/recovery documentation.
- Recorded checks: 94 automated tests, 175 local PostgreSQL assertions, nine
  concurrency scenarios, full-catalog import rehearsal, fixture backup/restore,
  desktop/mobile browser checks, and Wrangler bundle dry run.
- Source has 11,920 articles: 11,360 public and 560 excluded. The import preserves
  651 historical signoff markers without converting them to authenticated reviews.
  Validation warns about 119 preexisting AI-status inconsistencies. Original
  scientific fields were preserved when UUIDs were added.
- These are recorded prior results, not tests rerun while writing this handoff.

## Limits and Open Gates

- The Supabase schema/import/anonymous API and read-only Cloudflare snapshot
  deployment are complete. Real application sign-in/email, hosted CI, researcher
  pilot, and production recovery are unverified. Read-only approval is not live
  registration approval.
- Wrangler's actual local runtime failed with `EBADF`. A successful bundle is not
  a runtime test. Browser checks used a Node adapter with the actual Worker handler;
  signed-in API responses were mocked. Actual hosted read-only Cloudflare
  execution is now verified; authenticated hosted flows still need testing.
- Top-level production `APP_ORIGIN` is unset; its `workers_dev` and `preview_urls`
  are false. Only the separate `preview` environment enables a workers.dev route.
  `PRIVACY_READY=false` and `ENABLE_GITHUB_AUTH=false` remain intentional.
- Contact is selected, but operator identity, retention/removal policy,
  moderation responsibilities, and code/data/contribution rights remain open.
  Do not enable real contributions simply by changing the readiness flag.
- No launch-hardening commit, push, or merge has been performed. Only the
  explicitly approved read-only preview has been deployed.

## Next Work

1. Preserve the completed database setup. Do not repeat login, schema creation,
   or import. Read the hosted import evidence in `verification.md`. Reconcile
   the recorded migration-version mapping before any CLI migration push.
2. Preserve the working read-only preview. Confirm the eventual live host and
   Auth configuration; never ask the user to
   paste passwords, service keys, or access tokens into chat. Use the verified
   Supabase API origin and an official publishable key for the Worker; no
   service-role key is needed for application access.
3. Follow [deployment.md](deployment.md) and [checklist.md](checklist.md) before
   separately enabling authenticated staging. Read-only Cloudflare execution is
   verified; Auth/PostgREST, email/callback/session and moderation need end-to-end
   checks before real contributions.
4. Resolve the privacy/rights/operator decisions, run hosted CI and recovery checks,
   conduct the 5-10-person pilot, and obtain the actual release decision.
5. Update manuscript URLs, workflow descriptions, screenshots, and claims to match
   the verified deployed product before submission.

## Working Tree and Artifacts

- Current branch when saved: `overnight-validation`. Many tracked edits and
  untracked launch files are present. Inspect status before proceeding and preserve
  existing work, including unrelated `.validation/heartbeat.sh` and
  `.validation/launchd.err` changes. Never reset the worktree to resume.
- Prior readonly preview address: `http://127.0.0.1:8788`. Do not assume the process
  survives restart; check before using it. `npm run preview` starts the Node adapter,
  not the Cloudflare runtime.
- Launch docs: `docs/launch/`. Durable test summaries are in `verification.md`;
  temporary `/tmp` database logs and browser artifacts are not permanent archives.
- Writing style reference: `docs/david-cox-writing-style.md`; source analysis:
  `docs/david-cox-writing-style-sources.md`.
- Manuscript and Word artifacts: `docs/jeab-manuscript/`, including
  `manuscript.docx`, `title-page.docx`, `supplement-s1.docx`, Markdown sources,
  word counts, figures, and submission notes. Target: concise JEAB manuscript,
  approximately 1,500-2,000 words, APA 7, 12-point Times New Roman, double spacing.
  The author will finalize title-page author details.
