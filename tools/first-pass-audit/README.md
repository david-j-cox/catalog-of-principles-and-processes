# First-pass audit tool

Open `index.html` directly, or serve this directory locally:

```sh
python3 -m http.server 8765
```

Then visit <http://127.0.0.1:8765/>. Decisions autosave in the browser. Use
**Export JSON** when finished.

Keyboard shortcuts: `A` accept, `R` revise, `U` unsure, and arrow keys to move.

Regenerate the deterministic 30-record sample after new coverage batches:

```sh
node tools/first-pass-audit/build-sample.mjs
```
