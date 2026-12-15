# Launch outreach drafts (2026-12-14)

Drafts for David to edit and post. Nothing here has been posted or sent.

Video: `~/Desktop/catalog-walkthrough-narrated.mp4` (126 s, 1280x720, H.264 + AAC, captions
burned in, narration in ElevenLabs voice DODLEQrClDo8wCz460ld (chosen by David), key from
oh-behave-podcast/.env, rendered with
`python3 -I docs/outreach/render-narration.py lines.tsv outdir VOICE_ID`). Silent version:
`~/Desktop/catalog-walkthrough.mp4`. Starts signed out and walks through sign-up with a
placeholder account (jordan.reviewer@example.org; all sign-up calls answered by the
recording script, no real account). Thumbnail: `~/Desktop/catalog-walkthrough-thumbnail.png`. Re-record with
`npm run demo` running (restart it first so the preview profile starts empty), then
`DURATIONS=durations.json node docs/outreach/record-walkthrough.cjs` (each scene is held until its narration line ends) (writes to
/tmp/catalog-video/raw; convert with ffmpeg as in the handoff).

Facts used below, checked against the live site on 2026-12-14: 11,320 articles; JEAB,
Behavioural Processes, JEP: Animal Learning and Cognition; 1958 to 2026; two independent
AI reviews per article; Research Grade = two or more people saved identical labels;
228 terms; moderator applications reviewed by David.

---

## LinkedIn post

Behavior analysis has more than 65 years of experimental literature. What we do not have
is a map of it: which behavioral processes and principles each experiment studied, and
which of them combine to make up a behavioral system.

The Catalog of Behavioral Principles and Processes is an attempt to build that map. It
indexes about 11,000 articles from JEAB, Behavioural Processes, and JEP: Animal Learning
and Cognition, published from 1958 to 2026. Every article has been labeled by two
independent AI reviews. Those labels are a first pass. The catalog becomes useful for
research only after people who know this literature check them.

That is where I could use help. If you are a faculty member, student, researcher, or
practitioner with a background in the experimental analysis of behavior, you can:

- Create a free account and review articles. You confirm or correct the AI labels; when
  two people independently save the same labels, the article is marked Research Grade.
- Add definitions from the literature, or suggest new terms, on the Terms page.
- Volunteer as a moderator to review suggested terms, definitions, and corrections.

The one-minute walkthrough below shows how each of these works.

bpcatalog.org

#BehaviorAnalysis #ExperimentalAnalysisOfBehavior #OpenScience

---

## Listserv email

Subject: Help check the Catalog of Behavioral Principles and Processes (about 11,000 EAB articles)

Colleagues,

I am writing to ask for help with a project that may interest people who work with the
basic behavior-analytic literature.

The Catalog of Behavioral Principles and Processes (bpcatalog.org) indexes about 11,000
articles from JEAB, Behavioural Processes, and JEP: Animal Learning and Cognition,
published from 1958 to 2026. The goal is to identify which behavioral processes and
principles each experiment studied, so that we can ask which of them combine to make up
a behavioral system, and so that anyone can search the literature by process, principle,
author, or equation.

Every article has already been labeled by two independent AI reviews. Those labels are a
starting point, not a result. The catalog needs people with training in behavior analysis
to check them. There are three ways to help:

1. Review articles. Create a free account and open Validate Articles. You see the article
   beside the AI labels and confirm or correct them. When two people independently save
   the same labels, the article is marked Research Grade.
2. Improve the vocabulary. The Terms page lists each catalog definition beside how
   Catania (2013) and Cooper, Heron, and Heward (2020) treat the same term. You can add a
   definition from the literature with a citation, or suggest a new term.
3. Moderate. Moderators review suggested terms, contributed definitions, and catalog
   corrections. You can apply from the Contributors page or your account menu; I review
   each application.

A one-minute walkthrough: [VIDEO LINK]

Contributors can choose to be credited by name on the site. Questions and suggestions are
welcome at contact@bpcatalog.org.

Thank you for considering it, and please forward this to students or colleagues who
might be interested.

David J. Cox

---

## Narration (each line starts when its caption appears)

- 1 s: This is the Catalog of Behavioral Principles and Processes: about eleven thousand articles from three journals.
- 7 s: What processes and principles did each experiment study, and which combine to make up a behavioral system?
- 14 s: Every article was labeled by two independent AI reviews. The colors show how many people have checked it.
- 20 s: Anyone can search the catalog by process, principle, author, or equation.
- 26 s: The Terms page defines every label, beside how two standard textbooks treat it.
- 33 s: These AI labels need checking by people who know this literature.
- 37 s: Sign up with Google, or with your email and a password.
- 42 s: Enter the code we email you.
- 46 s: Add your name, and choose whether to be credited.
- 50 s: Each article opens beside the AI labels. Add or remove labels.
- 55 s: Then select Confirm. When two people agree, the article becomes Research Grade.
- 61 s: Want to do more? Volunteer as a moderator.
- 64 s: Tell us about your experience, and submit.
- 70 s: Get started at bpcatalog.org.
