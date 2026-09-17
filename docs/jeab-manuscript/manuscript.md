# An Open Community Catalog of Behavioral Processes and Principles

## Abstract

The experimental analysis of behavior has produced a substantial literature, but locating and comparing the operations studied across articles remains difficult. Terminological disagreement adds to this problem when the same label can refer to a procedure, an observed change, or a generalized functional relation. We introduce the Behavioral Process Catalog, a publicly accessible resource linking article records to provisional process and principle classifications. Its design adapts iNaturalist's community identification approach: initial classifications remain open to inspection, correction, and additional review. An interactive article map displays coding and human review status, and an article-level interface supports contributions through GitHub. We describe the working definitions, distinguish artificial intelligence coding from human signoffs, and demonstrate how a reader can inspect and contribute to an existing record. The catalog is an evolving index rather than an exhaustive taxonomy or a validated measure of scientific agreement. Its immediate purpose is to make classification work visible, reusable, and correctable.

Keywords: behavioral processes, behavioral principles, open science, community review, research infrastructure

## Main Text

What behavioral processes have been studied, and how might they combine to produce a behavioral system? Answering these questions requires more than locating articles that use familiar terms. A researcher must identify the operations arranged in each study, distinguish those operations from the relations observed, and determine whether different labels describe comparable arrangements. These judgments are often made privately while reading. A shared catalog provides a place to record them so that the next reader can inspect, reuse, or challenge the classification rather than start again.

Terminology makes this task consequential. Miltenberger and Flores (2024) asked doctoral-level behavior analysts to classify textbook terms as basic behavioral principles or behavioral procedures and found limited consensus among respondents. Their study did not establish how the entire field distinguishes principles from processes. It does, however, caution against treating familiar terms as if their classification were unambiguous. Disagreement could reflect different definitions, different levels of analysis, or different readings of the evidence. Making the particular article and proposed classification available together gives researchers something more specific to examine than a list of terms alone.

The Behavioral Process Catalog applies open science practices to this classification work. Transparency makes the basis of a claim available for scrutiny; it does not make the claim correct (Munafò et al., 2017). GitHub provides practical mechanisms for sharing research materials and reviewing changes, as Gilroy and Kaplan (2019) demonstrated for behavior analysts. Here, the shared materials are article records, proposed classifications, and their revision histories. This report introduces the resource and demonstrates participation. It does not report a test of classification accuracy or a completed synthesis of the behavioral literature.

## What the Catalog Records

Following Perez et al. (2025), we use *behavioral process* to mean "the series of actions or operations that produce or maintain an environment-behavior pattern" (p. 6). This intentionally broad working definition directs attention to what a researcher arranges. For cataloging purposes, a *principle* identifies a generalized functional relation relevant to interpreting the resulting behavior. For example, a fixed-interval schedule specifies an arrangement for delivering consequences, whereas positive reinforcement describes a relation between consequences and subsequent responding. These are working distinctions, not claims that the field has adopted a single vocabulary. An informative classification should help a reader find and compare the relevant operations and relations.

Each record can contain citation metadata, a source link, an abstract or stored summary, process and principle labels, and mathematical expressions with variable definitions. Not every field is populated, and a blank field does not establish that the corresponding process or relation is absent. The underlying data also preserve topics and terms awaiting classification. The September 12, 2026, snapshot contained 11,920 records, of which 11,360 were displayed after 560 exclusions. Displayed records spanned 1958–2026 and included the *Journal of the Experimental Analysis of Behavior*, *Behavioural Processes*, and the *Journal of Experimental Psychology: Animal Learning and Cognition* collection, including earlier journal titles. These are inventory counts, not counts of fully coded or independently validated studies. Inclusion and exclusion decisions remain revisable.

## Community Review and Provisional Coding

iNaturalist offers a useful organizational example. Contributors supply observations, others propose identifications, and the community identification can change as additional judgments accumulate. Its Research Grade designation depends on identification agreement and other data-quality criteria (iNaturalist, 2026). The useful analogy is the relationship between a public record, a proposed classification, and opportunities for correction. The catalog adapts that relationship rather than reproducing iNaturalist's taxonomic algorithm or importing its quality designation into behavior analysis. Agreement about the classification of an article requires examination of the article, not merely endorsement of an existing label.

Artificial intelligence (AI) can supply initial classifications and identify cases requiring closer inspection. These classifications remain provisional and are recorded separately from human signoffs. In one recent batch, 480 first-pass records each received a second AI audit that could accept, revise, or refer the classification for human review. Both stages retained proposed labels and reasoning. Some judgments relied on titles or stored abstracts rather than full texts. A second AI judgment is therefore an additional check, not independent human validation. The catalog as a whole has not completed first-pass coding, and agreement between AI passes is not an estimate of accuracy.

Human contributors can propose corrections or submit a verification after checking a record. Changes are submitted as pull requests: publicly inspectable proposals that a maintainer can discuss and merge into the shared data. Three recorded human signoffs constitute the current review threshold. This is a workflow rule, not an empirically established guarantee of correctness. Historical review markers also include unattributed classroom reviews, so a displayed count should not be interpreted as a formal measure of independent agreement. Contributor records and the public leaderboard acknowledge submissions, corrections, and reviews. These recognize work performed; they are not measures of expertise or scientific authority.

## From Browsing to a Contribution

Browsing requires no account. The default Map of Articles arranges years in columns and individual records vertically within each year (Figure 1). A row position has no common scientific meaning across columns; each square represents one article, not a process or an effect size. Color distinguishes uncoded records, AI coding, and successive levels of recorded human review. An additional outline marks records requesting human attention. Scrolling over the grid changes magnification, clicking and dragging moves around it, and selecting a square opens the article record. The Catalog Database tab provides text search, journal and year filters, process and principle filters, and export of the filtered records.

To contribute, a reader creates or uses a GitHub account and connects it to the catalog. The present implementation uses a GitHub personal access token rather than a separate catalog account or password. Signed-out readers can inspect records but cannot use the editing controls. Selecting Connect to verify opens the connection controls; after connection, Edit Here opens the record's contribution form. Supplementary Material S1 provides the account, token, and submission instructions. No programming or manual editing of the repository's data file is required for this form-based workflow.

Consider the record for Bijou's (1958) study of operant extinction after fixed-interval schedules with young children. Its provisional process labels include Extinction and Schedule: Fixed Interval. A useful contribution begins by opening the source article and checking the operations, rather than treating these labels or the stored summary as evidence. Did the study arrange fixed-interval reinforcement? What was discontinued during extinction? Does the proposed principle describe a demonstrated functional relation, or merely a plausible interpretation? The source sections supporting the answers should govern the coding. The example illustrates questions a contributor should ask; it is not a new validation of that article's record.

If a label is missing, inaccurate, or too broad, the contributor can edit the Processes or Principles field and select Submit Contribution. Multiple labels can be separated by commas. The resulting pull request provides a place to explain the change and identify supporting pages or sections. If the existing record is accurate, the contributor can instead select Verify. Both actions propose changes for maintainer review; neither immediately changes the public catalog. A reader who cannot assess the source should leave the entry unverified and use the repository discussion associated with an issue or pull request to describe the uncertainty. The smallest useful contribution may be one well-supported correction.

## Utility and Limits

The catalog could support several ordinary research activities. A researcher examining extinction could locate studies with different reinforcement histories and then compare their arrangements in the original reports. A laboratory could use a set of records to teach students to distinguish operations from interpretations. Researchers interested in behavioral systems could examine which processes have been studied together and identify combinations worth investigating. These are proposed uses, not demonstrated improvements in literature-search performance or scientific inference. Tag co-occurrence alone does not establish that processes interacted experimentally or causally.

Several limitations matter immediately. Coverage is restricted to the collections ingested, metadata and summaries can be incomplete, and some exclusion decisions have only limited source support. Counts by year or process therefore should not be treated as unbiased estimates of the literature. Review activity is also not a substitute for validation against source material. The current interface does not implement blinded coding or bind each signoff to a particular version of every field; substantive corrections consequently require renewed review rather than reliance on accumulated signoffs. A future accuracy study should use prespecified definitions, independent source-based judgments, and explicit adjudication, including cases in which no proposed label is supported.

Making participation convenient and making contributions accountable are both necessary. Token-based connection adds effort and requires careful credential handling; broader adoption would benefit from a simpler authentication workflow. Similarly, a publicly accessible repository supports inspection, but durable reuse also requires clear licensing, stable releases, and sustained maintenance. These are infrastructure commitments, not consequences of placing files online. The immediate invitation is modest: find an article you know, inspect its classification against the source, and contribute a correction or a justified verification. Repeating that work across readers can turn isolated classification decisions into a shared record that the field can examine and improve.

## Data and Code Availability

The catalog data, source code, and AI audit reports are publicly accessible. Identifying access links are supplied separately during double-anonymized review.

## References

Bijou, S. W. (1958). Operant extinction after fixed-interval schedules with young children. *Journal of the Experimental Analysis of Behavior, 1*(1), 25–29. https://doi.org/10.1901/jeab.1958.1-25

Gilroy, S. P., & Kaplan, B. A. (2019). Furthering open science in behavior analysis: An introduction and tutorial for using GitHub in research. *Perspectives on Behavior Science, 42*(3), 565–581. https://doi.org/10.1007/s40614-019-00202-5

iNaturalist. (2026, July 6). *What is the Data Quality Assessment (DQA) and how do observations qualify to become "Research Grade"?* https://help.inaturalist.org/en/support/solutions/articles/151000169936

Miltenberger, R. G., & Flores, A. M. (2024). Evaluating experts' consensus on behavioral principles. *Perspectives on Behavior Science, 47*(3), 627–642. https://doi.org/10.1007/s40614-024-00416-2

Munafò, M. R., Nosek, B. A., Bishop, D. V. M., Button, K. S., Chambers, C. D., Percie du Sert, N., Simonsohn, U., Wagenmakers, E.-J., Ware, J. J., & Ioannidis, J. P. A. (2017). A manifesto for reproducible science. *Nature Human Behaviour, 1*, Article 0021. https://doi.org/10.1038/s41562-016-0021

Perez, N., McNulty, A., & Cox, D. J. (2025). *Keystone contingencies & the organization of behavior repertoires* [Preprint]. ResearchGate. https://doi.org/10.13140/RG.2.2.16981.95205

## Figure 1

*Viewing Review Coverage and Editing an Article Record*

A. Article map

![Article map showing years and coding status](figure/map.png)

B. Article contribution form

![Article contribution form for the Bijou record](figure/editor.png)

*Note.* Panel A shows the upper portion of the map, not the complete inventory. Panel B shows the contribution form for the Bijou (1958) record with provisional labels. The connected state is illustrative; no contribution was submitted. Images show the interface described in this report.
