# Surface brief — app shell and core screens (Phase 1)

- **Scope:** Faith Note front-end rebuild (React 19 + TS + Vite), five destinations
  (Home, Notes, Bible, Prayer, More) plus Note editor, Smart Notes, Faith AI, Plans,
  Growth, Settings, Welcome, Privacy.
- **Mode:** Operate (the visitor completes a task: write, read, pray, listen).
- **Audience:** Christians taking sermon notes and studying Scripture on Android phones,
  often offline or on limited data.
- **Job:** Capture what was learned, understand Scripture, pray, and come back to it.
- **Constraints:** navy-and-gold visual direction is pinned by the brief; no gamification;
  AI is a suggestion layer; demo data is synthetic and labelled; auth/Supabase/AI wiring
  arrives in later phases.
- **Open decisions:** Supabase project access, canonical deployment (zip v13 vs live 75 KB).

## Direction contract

**THESIS:** The study is the interface — a quiet navy-and-gold study desk where Scripture,
notes and prayer share one calm surface, refusing both the feature-dashboard and the
gamified Bible-app look.

**OWN-WORLD:** Deep navy ground (`#08132A`), elevated navy surfaces, warm ivory text,
restrained gold (`#D9B25F`) as the single accent for action and emphasis; Literata serif
for Scripture and headings, Manrope for UI; 1px hairline borders, 16–20px radii, line
icons at 1.75 stroke, no decorative shadows or gradients.

**STORY:** The user opens to today's verse and one clear next action (write a note or
record a sermon), sees where their study left off, and trusts that everything they write
is saved on the device.

**FIRST VIEWPORT (390×844, Home):** greeting and date; the verse of the day in Literata
with a gold rule and reference; full-width gold "New note" beside "Record sermon";
"Continue studying" with the active plan and a thin gold progress bar; recent notes as
list rows; bottom tab bar (Home, Notes, Bible, Prayer, More).

**FORM:** code-led; seed: none (pinned) — the brief pins navy-and-gold, premium,
minimalist.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish
review, the verdict, DESIGN.md, and every shipping raster carrying its provenance".
