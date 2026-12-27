# Faith Note — Design System (DESIGN.md)

Written 2026-12-26 after the Phase 1 rebuild. Source of truth for the React app in
`apps/web`. Tokens live in `apps/web/src/styles/tokens.css`.

## Direction

Navy-and-gold study desk, pinned by the product brief: deep navy ground and navigation,
gold for important actions, icons and highlights, warm ivory text, calm spacing. The dark
theme is the reference; light is a warm-paper variant, not an inversion. Mode: Operate
(the visitor writes, reads, prays, listens).

## Colour

| Role | Dark (reference) | Light |
|---|---|---|
| Ground `--bg` | `#08132A` | `#F5F2EA` |
| Surface `--bg-elev` | `#0D1B36` | `#FFFFFF` |
| Raised `--bg-elev-2` | `#132445` | `#FBF9F3` |
| Inset field `--bg-inset` | `#060F22` | `#EBE6D9` |
| Text `--text` | `#F3F1EA` | `#0B1B33` |
| Secondary `--text-2` | `#B9C2D6` | `#44526B` |
| Tertiary `--text-3` | `#8D99B3` | `#5B6980` |
| Gold `--gold` | `#D9B25F` | `#86601A` |
| Gold ink (on gold) `--gold-ink` | `#1A1406` | `#FFFFFF` |
| Gold soft `--gold-soft` | `rgba(217,178,95,.12)` | `rgba(134,96,26,.10)` |
| OK / Danger | `#7FD1A8` / `#F08A7E` | `#1F7A52` / `#B03A2E` |

Measured contrast (dark): text 16.3:1, secondary 10.3:1, tertiary 6.5:1, gold 9.2:1,
gold ink on gold 9.1:1. Light: text 15.4:1, secondary 7.0:1, tertiary 5.0:1, gold 5.1:1,
white on gold 5.7:1.

Gold is the single accent and only does jobs: primary action, active navigation, links,
verse reference, highlight, progress. No decorative gradients, no coloured glows.

## Type

- **UI:** Manrope Variable (`@fontsource-variable/manrope`), 450 body, 650–700 for
  controls and titles. Base 16px, line-height 1.55.
- **Scripture and headings:** Literata Variable (`@fontsource-variable/literata`, normal +
  italic). H1 `clamp(1.45rem, 1.2rem + 1vw, 2rem)`, verse text 1.16–1.42rem at 1.68–1.75
  line-height.
- Section labels: 0.74rem uppercase, 0.11em tracking, `--text-3`. Body measure capped by
  the 820px column; prose capped at 68ch.

## Shape and depth

- Radii: 10 / 14 / 18 / 24px, pills for chips and toasts.
- Hairline borders `--line` on every surface; no shadows except the sheet and toast.
- Icons: lucide-react, 1.75–2.2 stroke, 18–22px. No emoji as icons.
- Motion: one authored moment per screen — the gold rule under the daily verse draws in
  (`rule-draw`), screens enter 10px with a 0.42s exponential ease-out (fill `backwards`,
  never lingering transforms so fixed docks stay anchored), sheet slides up, mic ring
  pulses only while listening. `prefers-reduced-motion` disables all of it.

## Layout

- Mobile (<1024px): single column, 20px gutters, max 760px; bottom tab bar 64px + safe
  area; dedicated workspaces (note editor, Smart Notes, Faith AI) drop the tab bar and
  use a sticky top bar with a back action.
- Desktop (≥1024px): 256px left rail (brand, New note, five destinations, account +
  theme); content column centred at 820px; workspace routes centred at 900px with fixed
  docks constrained to a 780px inner width.
- Smart Notes: editor + AI panel side by side on desktop; on mobile the panel is a bottom
  sheet behind an "AI" button in the mic dock.

## Components

- `Button` (`.btn`): primary gold, secondary raised surface, ghost, danger, icon 44px;
  sizes sm 40px / md 44px / lg 52px. Disabled drops to 45% (send button swaps to inset).
- `Card` (`.card`): surface, hairline border, 18px radius, 18px padding.
- List rows (`.list-row`): 64px+ rows with hairline dividers; used for notes, saved
  verses, search results. Pinned notes show a gold pin in a trailing column, not inline
  with the title.
- Chips / segmented control for filters, categories, prayer status and theme.
- Fields: inset background, 12px radius, gold focus ring (`box-shadow: 0 0 0 3px
  --gold-soft`), 46px min height, 16px font (no iOS zoom).
- Sheet: bottom sheet under 720px, centred dialog above; Escape closes; body scroll locks.
- Toast: pill, inverted text colour, above the tab bar, `aria-live="polite"`.
- Verse reader: serif verses, gold verse numbers, highlight tints (`--hl-gold/green/blue/
  rose`), selected verse gold-soft, contextual bottom sheet for highlight/save/copy/note/
  Ask Faith AI.
- Smart Notes suggestion card: kind label, text, optional verified reference block, source
  label (said / inferred / recommended), Add to note / Added state, dismiss.
- Empty states: 56px gold-soft icon disc, serif title, one sentence, one action.

## Content rules

- Scripture shown in full with translation label; KJV / WEB are public-domain preview
  data fetched from bible-api.com and cached; five chapters are bundled for offline.
- Preview features are labelled: Smart Notes listening is simulated, Faith AI answers are
  labelled "Preview answer", and preview-only links say so instead of dead-ending.
- No streaks or competitive framing; the Growth centre states "no streaks, no pressure".

## Known gaps (next phases)

- Data layer: localStorage preview store → Dexie + sync engine (Phase 2).
- Auth: Supabase accounts, reset, delete account (Phase 2).
- Bible: own `bible_verses` tables, full-Bible search, offline packs (Phase 3).
- Smart Notes: real MediaRecorder capture, optional saved recordings (Phase 4); Worker
  transcription + analysis and Faith AI streaming (Phases 5–6).
- Precache currently ~988 KiB (entry 307 kB + TipTap 412 kB + fonts 135 kB); split the
  editor chunk out of precache before launch for low-data users.
