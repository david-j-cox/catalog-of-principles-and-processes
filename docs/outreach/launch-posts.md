# Launch outreach drafts (holiday version, updated 2026-12-16; to send the weekend of Dec 19-20)

Drafts for David to edit and post. Nothing here has been posted or sent.

Video: `~/Desktop/catalog-walkthrough-narrated.mp4` (134.6 s after trimming the first 0.8 s, which showed the local-preview banner; 1280x720, H.264 + AAC, captions
burned in, narration in ElevenLabs voice DODLEQrClDo8wCz460ld (chosen by David), key from
oh-behave-podcast/.env, rendered with
`python3 -I docs/outreach/render-narration.py lines.tsv outdir VOICE_ID`). Silent version:
`~/Desktop/catalog-walkthrough.mp4`. Starts signed out and walks through sign-up with a
placeholder account (jordan.reviewer@example.org; all sign-up calls answered by the
recording script, no real account). Thumbnail: `~/Desktop/catalog-walkthrough-thumbnail.png`. Working files (live map data, audio, raw recording) are in
~/Documents/campus-worktrees/catalog-video-work (outside /tmp; the script's WORK_DIR
placeholder points there). Re-record with
`npm run demo` running (restart it first so the preview profile starts empty), then
`DURATIONS=durations.json node docs/outreach/record-walkthrough.cjs` (each scene is held until its narration line ends) (writes to
/tmp/catalog-video/raw; convert with ffmpeg as in the handoff).

Facts used below, checked 2026-12-16 against the live site: 11,320 articles (live review map); JEAB, Behavioural
Processes, JEP: Animal Learning and Cognition; 1958 to 2026; two independent AI reviews per
article; 228 terms; Terms page compares Catania (2013) and Cooper, Heron, and Heward (2020);
Research Grade = two or more people saved identical labels; sign-in with Google or email
(8-digit code); contributor profiles; each article page lists its human reviews (reviewer
name only with public credit);  moderator applications
reviewed by David; code is public at github.com/david-j-cox/catalog-of-principles-and-processes.

Replace [VIDEO LINK] with the hosted video (YouTube unlisted or similar). Listservs usually
strip attachments, so the email needs a link, not the file.

---

## A. Listserv email (full version)

Subject: A gift for the holidays: an open catalog of 11,000 behavior-analytic experiments
(Chosen by David, 2026-12-16.)

Colleagues,

As the year winds down, I want to share something I have been building, and ask for a
little of your help with it.

Students and researchers increasingly ask large language models what the literature says
about published articles. The answers can sound confident and still be wrong. And, there is
no easy way to check them against the published experimental literature. The Catalog of Behavioral
Principles and Processes (https://bpcatalog.org) is meant to be the alternative: a free,
open catalog of the basic behavior-analytic literature, curated by people who know it.

The catalog indexes 11,320 articles from JEAB, Behavioural Processes, and JEP: Animal
Learning and Cognition, published from 1958 to 2026. Each article is labeled with the
operant and respondent processes and principles it studied, along with the measures,
phenomena, models, and apparatus involved, and, where available, the equations that
describe the environment-behavior relations. You can search by process, principle, author,
or equation, and the Terms page gives the working definition of each of the 228 labels
beside how Catania (2013) and Cooper, Heron, and Heward (2020) define the same term.

To be clear about what the catalog is not: it does not host, display, or provide access to
the articles themselves. Each entry has the citation, the abstract where one is available, a
link to the article at its publisher or PubMed Central, and the labels and reviews. To read
or review an article, you use your own access, such as a library subscription or an
open-access copy.

Every article starts with labels from two independent AI reviews. Those labels are a first
pass, not the catalog. The catalog is what experts confirm: an article becomes Research
Grade only when two people independently save the same labels, and every review is shown
on the article's page. That is the part of the gift that needs some assembly:

1. Review articles. Create a free account (Google or email), open Validate Articles, and
   read an article (through its link, with your own access) beside its AI labels. Add or remove labels, then select Confirm.
2. Improve the vocabulary. On the Terms page you can add a definition from the literature
   with its citation, suggest a new term, or propose a change to a working definition.
3. Moderate. Moderators review suggested terms, contributed definitions, and catalog
   corrections. You can volunteer from the Contributors page; I review each application.

Your profile keeps track of what you have reviewed, the principles and processes you have
worked on most, and your Research Grade articles. Public credit by name is optional.

A two-minute walkthrough: [VIDEO LINK]

If you have a quiet hour over the break, reviewing even a few articles helps. If you teach
learning or the experimental analysis of behavior, please consider passing this along to
your students. Questions and suggestions are welcome at contact@bpcatalog.org.

Happy holidays, and thank you,
David J. Cox

---

## B. Listserv email (short version, for digests or lists with length limits)

Subject: A holiday gift: an open catalog of 11,000 EAB articles (and a request for help)

Colleagues,

For the holidays, a free resource: the Catalog of Behavioral Principles and Processes
(https://bpcatalog.org), an open catalog of 11,320 articles from JEAB, Behavioural
Processes, and JEP: Animal Learning and Cognition (1958 to 2026), labeled by the operant
and respondent principles and processes each one studied. Rather than relying on whatever
an AI tool returns, the catalog is curated by people who know this literature: every
article starts with AI labels, and an article becomes Research Grade only when two
reviewers independently agree on its labels. The catalog does not host or provide access to
the articles themselves; it links to each one at its publisher or PubMed Central.

With a free account you can review articles (confirm or correct the AI labels), add
definitions from the literature on the Terms page, or volunteer as a moderator.

Two-minute walkthrough: [VIDEO LINK]
Questions: contact@bpcatalog.org

Happy holidays,
David J. Cox

---

## C. Note for faculty to forward to students (optional)

Subject: Something to explore over the break: an expert-curated catalog of EAB research

The Catalog of Behavioral Principles and Processes (https://bpcatalog.org) is an open,
searchable catalog of 11,320 basic behavior-analytic articles, labeled by the principles
and processes each one studied. The labels start as AI suggestions and are checked by
people who know the literature, so you can see what reviewers confirmed rather than relying
on an AI summary. The catalog does not provide the articles themselves; it links to each one, and you read it
through your own or your library's access. Reviewing an article means reading it beside its labels and confirming or
correcting them, which is good practice in identifying principles and processes in
experimental work. Your profile records what you have reviewed, and you can choose whether
your name appears publicly.

Two-minute walkthrough: [VIDEO LINK]

---

## D. LinkedIn post (upload the video file directly to the post)

A gift for the behavior analysis community this holiday season.

Students and researchers increasingly ask LLMs what the literature says about published articles. The answers can sound confident and still be wrong. And, there is no easy way to check them against the published experimental literature.

The Catalog of Behavioral Principles and Processes is a free, open, expert-curated alternative. It catalogs 11,320 articles from JEAB, Behavioural Processes, and JEP: Animal Learning and Cognition (1958 to 2026) by the operant and respondent principles and processes each experiment studied, how they were studied, and, where available, the equations that describe the environment-behavior relations involved. Anyone can search it by process, principle, author, or equation.

To be clear: the catalog does not host, display, or provide access to the articles themselves. Each entry has the citation, the abstract where available, a link to the article at its publisher or PubMed Central, and the labels and reviews. You read the articles through your own access.

Every article starts with labels from two independent AI reviews. Those are a first pass, not the catalog. The catalog is what experts confirm: an article becomes Research Grade only when two people who know this literature independently agree on its labels, and every review is shown on the article's page.

Like most good gifts, this one needs some assembly. If you are a faculty member, student, researcher, or practitioner, you can help curate it:

- Review articles: confirm or correct the AI labels.
- Add definitions from the literature, or suggest new terms, on the Terms page.
- Volunteer as a moderator.

The video walks through all of it in two minutes. Free account, Google or email sign-in.

https://bpcatalog.org

Happy holidays.

#BehaviorAnalysis #ExperimentalAnalysisOfBehavior #OpenScience

---

## Narration

The current narration (16 lines with start times) is in `docs/outreach/narration.txt`.
