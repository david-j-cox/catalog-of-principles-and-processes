# Abstract mismatch and duplicate scan of the catalog (2026-09-21)

Scope: all 11,920 entries in `data.json` (the catalog the claim records were built from). Three checks were run:

1. Identical abstract text shared by more than one entry (first 300 alphanumeric characters).
2. JEAB DOI page number vs the entry's `pages` field (JEAB DOIs encode year, volume, and first page).
3. Species named in the title vs species named in the abstract (word-bounded terms for pigeon, rat, human, monkey, dog, mouse, fish, quail, chicken, horse, bee, ant, pig, vole, cat, goat, sheep).

## Findings

**Wrong abstracts (6 entries).** The stored abstract belongs to a different article. In each case the abstract's true owner is also in the catalog. Cause in one case is a wrong DOI (the manipulandum note's DOI points to page 305, the observing-responses paper); the 1961 and 1965 cases look like abstracts copied from a neighbouring article in the same issue.

| Entry | Year | Abstract belongs to |
|---|---|---|
| SIMPLE TRANSDUCERS TO DETECT OR RECORD OPERANT AMPLITUDE' (id 5ad50c4c) | 1961 | 'RELATIVE AND ABSOLUTE. STRENGTH OF RESPONSE AS A FUNCTIONOF ' (1961, pp. 267-272) |
| A WIDE-RANGE, CONSTANT-CURRENT SHOCK STIMULATOR (id e0265388) | 1961 | 'RELATIVE AND ABSOLUTE. STRENGTH OF RESPONSE AS A FUNCTIONOF ' (1961, pp. 267-272) |
| FREE-OPERANT A VOIDANCE CONDITIONING IN HUMAN SUBJECTS (id 608f4008) | 1961 | 'RELATIVE AND ABSOLUTE. STRENGTH OF RESPONSE AS A FUNCTIONOF ' (1961, pp. 267-272) |
| An Electronic Apparatus for Recording Movement in Small Anim (id 13b3a2ed) | 1965 | 'Differentiation of a precise timing response1' (1965, pp. 219-226) |
| Constraints on evolutionary shifts in cooperative breeding (id 6f00370e) | 2007 | 'On the further integration of cooperative breeding and coope' (2007, pp. 170-181) |
| A Force-Transducing Manipulandum for use with Dogs (id 6d4a1b7b) | 1965 | 'The distribution of observing responses' (1965, vol. 8, pp. 305-312); the catalog DOI points to page 305 |

Action taken: the six claim records (batches 113, 114, 140) had their scripted study removed, a note added, and a high-severity `extraction` flag asking whether to replace the abstract in the catalog and regenerate. They now behave like title-only records. The catalog itself was not edited.

**Duplicate catalog entries (44 groups, 88 entries).** The same article appears twice, usually once with a title-case title and once with a lowercase title ending in a footnote digit ("...responding in pigeons1"), from two ingestion passes of the 1965-1966 JEAB volumes; three BP pairs are an article and its formal reprint; one 1966 pair differs only by a page-range typo. Both entries in a pair carry a claim record, so the record corpus double-counts these articles.

| Group | Entries |
|---|---|
| Some Properties of Spaced Responding in Pigeo (1965, id 31607013, JEAB) / Some properties of spaced responding in pigeo (1965, id 79a11b3a, JEAB) |
| Motivational Aspects of Escape from Punishmen (1965, id 6d8d9ee6, JEAB) / Motivational aspects of escape from punishmen (1965, id 4679e1a9, JEAB) |
| Elicitation of Aggression by a Physical Blow  (1965, id a4cc4cbb, JEAB) / Elicitation of aggression by a physical blow1 (1965, id bea4f60b, JEAB) |
| Brain Stimulation as a Reinforcer: Intermitte (1965, id 8c8be6ce, JEAB) / Brain stimulation as a reinforcer: intermitte (1965, id 89b6b549, JEAB) |
| Stimulus Aspects of Aversive Controls: The Ef (1965, id 28e0117d, JEAB) / Stimulus aspects of aversive controls: the ef (1965, id 2c44f39a, JEAB) |
| Overt Mediating Behavior during Temporally Sp (1965, id bc07dbb8, JEAB) / Overt “mediating” behavior during temporally  (1965, id 599a763c, JEAB) |
| Escape Behavior Under Different Fixed Ratios  (1965, id 5a91d3db, JEAB) / Escape behavior under different fixed ratios  (1965, id 13db48aa, JEAB) |
| Facilitation of Large Ratio Performance by th (1965, id 4fb7f1bf, JEAB) / Facilitation of large ratio performance by us (1965, id 109fbae6, JEAB) |
| Interocular Transfer of Discrimination in the (1965, id e53b1ad5, JEAB) / Interocular transfer of discriminations in th (1965, id 79fb44fe, JEAB) |
| A Fourty-Three Day Avoidance Session (1965, id 5c2f58a9, JEAB) / A forty-three day avoidance session1 (1965, id e48c04fe, JEAB) |
| Temporal Alternation in the White Rat (1965, id 5011f9ed, JEAB) / Temporal alternation in the white rat? (1965, id e92c46b3, JEAB) |
| The Opportunity for Aggression as an Operant  (1965, id 7968a3c5, JEAB) / The opportunity for aggression as an operant  (1965, id e7c730a3, JEAB) |
| Punishment by Sd Associatied with Fixed-Ratio (1965, id 183017fd, JEAB) / Punishment by SD associated with fixed-ratio  (1965, id 031419f3, JEAB) |
| Relative Rate of Response and Relative Magnit (1965, id 221aef85, JEAB) / Relative rate of response and relative magnit (1965, id 0b4950e6, JEAB) |
| Wind as an Aversive Stimulus (1965, id d8dded26, JEAB) / Wind as an aversive stimulus1 (1965, id a624adba, JEAB) |
| Modification of Observing Behavior (1965, id 3c5f06d6, JEAB) / Modification of observing behavior1 (1965, id 2c4f8e7d, JEAB) |
| Force Gradients in Stimulus Generalization (1965, id 032122fe, JEAB) / Force gradients in stimulus generalization1 (1965, id c97fc3c9, JEAB) |
| Variables Determining the Effects of Delay in (1965, id f8061219, JEAB) / Variables determining the effects of delay in (1965, id d63a8742, JEAB) |
| Sequential Response Effects in the White Rate (1965, id 79aa4f3f, JEAB) / Sequential response effects in the white rat  (1965, id 97239b88, JEAB) |
| Solution of the Intermediate Size Problem by  (1965, id d3192fab, JEAB) / Solution of the intermediate size problem by  (1965, id 278a76ea, JEAB) |
| Behavioral Contrast During Multiple Avoidance (1965, id 42103af8, JEAB) / Behavioral contrast during multiple avoidance (1965, id 74368b26, JEAB) |
| Conditioned Punishment (1965, id e7866b85, JEAB) / Conditioned punishment1 (1965, id c09918a6, JEAB) |
| Saline Preference in Rats Determined by Conti (1965, id 4eb6c92a, JEAB) / Saline preference in rats determined by conti (1965, id 3a1bf3ff, JEAB) |
| The Effect of Acceleration on Food-Reinforced (1965, id f133568b, JEAB) / The effect of acceleration on food-reinforced (1965, id 44af5e2e, JEAB) |
| Escape Behavior Under Continuous Reinforcemen (1965, id 4de78b09, JEAB) / Escape behavior under continuous reinforcemen (1965, id 0d48ca89, JEAB) |
| Antagonism of a Behavioral Effect of d-Amphet (1965, id 6d9fb9b9, JEAB) / Antagonism of a behavioral effect of d-amphet (1965, id 2cc4c3df, JEAB) |
| Discriminated Time-Out Avoidance in Pigeons  (1965, id 16a6410d, JEAB) / Discriminated time-out avoidance in pigeons1 (1965, id b5e23ddd, JEAB) |
| Visual-Reinforcer Color, and Operant Behavior (1965, id 20a8c3f2, JEAB) / Visual-reinforcer color-and operant behavior  (1965, id 2c6243bb, JEAB) |
| Frequency Distribution of Interresponse Times (1965, id 9627bd9c, JEAB) / Frequency distribution of interresponse times (1965, id 4e0408f9, JEAB) |
| The Measurement and Reinforcement of Behavior (1965, id b42f6f28, JEAB) / The measurement and reinforcement of behavior (1965, id 8b00eedf, JEAB) |
| Supplementary Knowledge of Results (1965, id 20f973c5, JEAB) / Supplementary knowledge of results1 (1965, id 41eeec02, JEAB) |
| Punishment Shock Intensity and Basal Skin Res (1965, id fb19c45f, JEAB) / Punishment shock intensity and basal skin res (1965, id f759c3ae, JEAB) |
| Classical Conditioning of Aggressive Display  (1965, id 37e0f50f, JEAB) / Classical conditioning of aggressive display  (1965, id 35d367ae, JEAB) |
| Operant Discrimination of an Interoceptive St (1965, id 5f4c5af3, JEAB) / Operant discrimination of an interoceptive st (1965, id 21771c4b, JEAB) |
| Effects of Delayed Reinforcement in a Concurr (1965, id fbd8564a, JEAB) / Effects of delayed reinforcement in a concurr (1965, id 857ee3e8, JEAB) |
| Attention and Cue-Producing Behavior in the M (1966, id d671f3a1, JEAB) / Attention and cue-producing behavior in the m (1966, id 75ce7384, JEAB) |
| Variable-Interval Punishment during Variable- (1966, id 38d5d8d2, JEAB) / Variable-interval punishment during variable- (1966, id bc7ff433, JEAB) |
| Stimulus Factors in Aversive Controls: Condit (1966, id f5331f1e, JEAB) / Stimulus factors in aversive controls: condit (1966, id ee5980f5, JEAB) |
| Timing, memory for intervals, and memory for  (2005, id 0b3e3ff6, BP) / Timing, memory for intervals, and memory for  (2006, id 29477c42, BP) |
| The perception of empty and filled time inter (2005, id 8efa902c, BP) / The perception of empty and filled time inter (2006, id 8526443d, BP) |
| Suboptimal choice by pigeons: An analog of hu (2014, id 32e77dc3, BP) / Reprint of “Suboptimal choice by pigeons: An  (2014, id d465ed13, BP) |
| Mathematics as verbal behavior (2015, id ad6156c2, BP) / Reprint of “Mathematics as verbal behavior” (2015, id cb8379c3, BP) |
| Acquisition of choice in concurrent chains: A (2016, id 20cad831, BP) / Reprint of “Acquisition of choice in concurre (2016, id 6c7e8f82, BP) |
| Attention and Cue-Producing Behavior in the M (1966, id d671f3a1, JEAB) / Attention and cue-producing behavior in the m (1966, id 75ce7384, JEAB) |

Action taken: each duplicate's claim record got a note naming its partner. No record was deleted; deduplicating the catalog is a catalog decision (which id to keep), not a record decision.

**DOI page mismatches (9 JEAB entries).** Apart from the manipulandum case above, these are truncated or mistyped DOIs (e.g. `jeab.1958.1-24` for pages 245-263) or a page-range typo, not abstract mismatches. Listed for the catalog maintainer:

- 1958, pages 245-263, DOI page 24: BEHAVIOR UNDER EXTENDED EXPOSURE TO A HIGH-VALUE FI
- 1959, pages 151-160, DOI page 15: DELAYED MATCHING IN THE PIGEON
- 1959, pages 367-361, DOI page 357: GENERALIZATION OF CONDITIONED SUPPRESSION
- 1962, pages 1-13, DOI page 3: OBSERVING RESPONSES IN PIGEONS
- 1966, pages 65-85, DOI page 69: Operant Conditioning of a Small Scale Muscle Response
- 1966, pages 305-473, DOI page 469: Attention and Cue-Producing Behavior in the Monkey (pages typo; duplicate of the 469-473 entry)
- 1966, pages 561-571, DOI page 567: Investigations of a Mirror-Image Transfer Effect
- 1982, pages 293-300, DOI page 295: Changeover Delay Effects on Topographically Tagged Responses

**Species mismatch scan.** Nine title/abstract species disagreements were flagged; eight are legitimate (a chimpanzee paper whose abstract discusses pigeon simulations, quail papers whose abstracts say 'chicks', an ant paper whose abstract opens with general decision theory, and so on). The only real mismatch is the manipulandum entry already listed.

Not checked: entries without an abstract (title-only tier, 1,715) and abstracts that are wrong but unique in the catalog (the scan can only catch an abstract that also appears under its true owner or that names a different species).

## Actions taken on the catalog (2026-09-21, on David's instruction)

- 40 duplicate entries marked `"excluded": "duplicate"` in `data.json`
  (the three BP reprint pairs were left as distinct entries, since a
  reprint is a separate publication). For each pair the kept entry is
  the title-case one (or the one with full text); the dropped entry's
  process tags were merged into it, and where the dropped entry carried
  the verified abstract the kept entry's evidence tier was raised to
  `verified_abstract` (33 entries). One kept entry's page range was
  corrected (Attention and cue-producing behavior in the monkey,
  305-473 -> 469-473). Nothing was deleted; ids persist.
- The six wrong abstracts were blanked in `data.json`. The correct
  abstracts are not in the catalog (the catalog held the other
  article's abstract, not these articles' own), so these six entries
  are now title-only. Their evidence index entries and text files were
  changed to the title-only tier.
- Claim records: the 40 duplicates' records were removed (11,359 ->
  11,319 records, matching the evidence index), 33 kept records had
  their tier raised, and the six wrong-abstract records were rewritten
  as title-only records with the standard article-kind flag.
- `node tools/release/validate-data.mjs` reports the catalog valid;
  `npm run test:integrity` passes (10/10).
