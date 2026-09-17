# JEAB Manuscript Submission Notes

Prepared September 12, 2026. These are author-facing preparation notes, not part
of the manuscript or supplement.

## Draft Package

- `manuscript.docx`: Technical Report with 1,511 words of main text, a 153-word
  abstract, five keywords, six references, and one two-panel figure. The main
  text count includes Data and Code Availability but excludes headings,
  references, and the figure caption.
- `title-page.docx`: Separate author information, declarations, AI disclosure,
  and identifying access links. Bracketed items require author completion.
- `supplement-s1.docx`: Detailed account connection and contribution workflow.
- Matching Markdown files preserve editable prose sources. The Word files are
  independently editable; edits in Word do not automatically update Markdown.

The documents use US Letter pages, one-inch margins, Times New Roman 12 point,
double-spaced text, running titles, page numbers, and hanging reference indents.
Rendered lengths are nine, three, and five pages, respectively. Every page was
visually checked. The figure's image paragraphs are single-spaced; surrounding
text is double-spaced. The abstract, references, and figure start on separate
pages in the main file.

## Before Submission

1. Complete author order, affiliations, ORCIDs, correspondence, CRediT roles,
   funding, conflicts, acknowledgments, permissions, and other declarations.
   All authors should approve the manuscript and AI-use disclosure.
2. Publish and archive the interface illustrated in Figure 1 with its data and
   audit reports. The figure shows local UI changes that are not included in
   the linked data commit, `2008fc0834da7a4ea91d05674b1ef3251c63984a`. Record
   the final release identifier and update the snapshot counts if data change.
3. Test a new contributor's connection, edit, verification, and maintainer
   merge on the intended deployment. This drafting task checked local UI
   behavior and source code; it did not submit a live contribution or test
   real credentials. The figure's connected state was simulated in an
   isolated browser. No article data were changed to create the figure.
4. Select and document appropriate code and data licenses, with attention to
   third-party abstracts and other source material. No explicit repository
   license file was found during this review. Public visibility alone should
   not be described as permission for unrestricted reuse.
5. Confirm anonymous access arrangements with the editor. Identifying links
   currently appear only in the separate title file. Naming a public resource
   can still make its authors discoverable; the main file is not guaranteed
   anonymous merely because links and author metadata were removed. Supply a
   suitable review copy or link, then restore public links for publication.
6. Recheck the journal's current submission fields and article category at
   upload. The proposed category is Technical Report. This is a first draft,
   not a claim that editorial suitability or acceptance has been established.

## Scientific and Citation Checks

The main text distinguishes AI coding from human review, review counts from
independent agreement, and potential research uses from demonstrated benefits.
It does not claim every article is coded, that three signoffs establish
accuracy, or that AI audit agreement provides independent human validation.
Historical classroom markers and signoffs that persist after edits are
explicit limitations. Retain these distinctions in revision.

Miltenberger and Flores (2024) examined principles versus procedures; the
manuscript does not recast this as a direct survey of principles versus
processes. The behavioral-process definition is cited to page 6 of Perez,
McNulty, and Cox's 2025 preprint, *Keystone contingencies & the organization of
behavior repertoires*. The existing repository README gives different
bibliographic details; those were not carried into the manuscript. Check for
a published replacement before submission and correct the README separately.

The September 12 inventory was recomputed from local `data.json`: 11,920 raw
records, 560 exclusions, and 11,360 displayed records. The figure's status
counts sum to that displayed total. The worked example illustrates questions
to ask when reviewing Bijou (1958); it does not represent a fresh full-text
validation of that record.

## Key Source Links

- [Current JEAB author guidelines](https://onlinelibrary.wiley.com/page/journal/19383711/homepage/forauthors.html)
- [Miltenberger and Flores](https://doi.org/10.1007/s40614-024-00416-2)
- [Perez and colleagues preprint](https://doi.org/10.13140/RG.2.2.16981.95205)
- [iNaturalist Data Quality Assessment](https://help.inaturalist.org/en/support/solutions/articles/151000169936)
- [GitHub token management](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)

All six main-text references and both supplementary references have matching
in-text citations. Bibliographic details and procedural claims were checked
against primary sources and the implementation; this does not substitute for
the authors' final scientific review.
