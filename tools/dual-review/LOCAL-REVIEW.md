# Private local human review in the existing portal

```sh
python3 tools/dual-review/local_review.py --port 8790
```

Open the exact printed `http://127.0.0.1:8790/` address. This is an explicit,
loopback-only review mode using the existing portal header, styles, article modal,
and chip picker. It serves source evidence and current validated A/B pairs directly
from private files. It does not load the normal catalog table/map/search or their
classification fields. Private sources, AI answers, and human records never enter
`dist`, release manifests, or the hosted database.

Enter the actual local reviewer's name. This identity is self-reported, not
authenticated. Pick an article, inspect its full supplied source and extraction
limits, and choose labels from any vocabulary kind. Describe actual sections read,
uncertainty, and prior exposure to catalog/AI labels. No label is required.

Save the initial draft before revealing A/B answers. The server writes the initial
draft immutably, then separately records AI exposure before returning the answers.
The interface says **saved before AI reveal in this workflow**; it does not infer
participant-wide blinding or scientific independence. Source/method changes reopen
the current review while retaining old records. Validated AI artifacts establish
schema/source binding, not scientific correctness or full-text access.

After reveal, compare labels, support, locators, held candidates, gaps, actual
reviewer identities, and disagreements. Save post-reveal notes separately; the
initial judgment remains unchanged. Use **Next unreviewed article** to continue.
The queue shows only this local reviewer's initial-draft/notes progress. Reloading
the queue resumes that progress and includes newly available current AI pairs.

Human records live in ignored `evidence/dual-review/human/`, with private directory
and file permissions. The raw initial submission, normalized term/kind pairs,
exact source/citation/method bindings, timestamps, exposure record, and subsequent
notes remain separate. They are not authenticated community contributions,
moderation decisions, canonical labels, or human signoffs. There is no automatic
import or publication path. The normal portal's auth, moderation, evidence, and
version checks remain in place, and its hosted contribution readiness is unchanged.

Focused checks:

```sh
python3 -m unittest discover -s tools/dual-review -p 'test_local_review.py'
node tools/dual-review/local-review.browser.mjs
```

The browser test uses an isolated temporary fixture and never opens real student
records or calls models, hosted auth, or a database. Set `CHROMIUM_EXECUTABLE` to
an existing compatible Chromium binary when the default Playwright binary is not
installed. Local server/browser execution may require normal sandbox approval.
