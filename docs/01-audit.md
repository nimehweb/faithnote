# Faith Note — Audit of the Existing App

Baseline inspected: `faithnotes-site (10).zip` (extracted to `baseline/`), plus the live
deployment at https://faithnote.netlify.app (headers and files fetched 2026-12-26).

## 1. What exists today

| File | Size | Notes |
|---|---|---|
| `index.html` | 138,890 bytes / 887 lines | Whole app: 110 lines of inline CSS + ~125 KB of inline JS (767 lines). No modules, no build step. |
| `sw.js` | 943 bytes | Service worker, cache name `fn-v9`. |
| `manifest.webmanifest` | 386 bytes | `FaithNotes`, green `#1f4d3a` theme, standalone, 2 icons. |
| `_headers` | 629 bytes | CSP + security headers for Netlify. |
| `icon-192.png`, `icon-512.png` | small | App icons. |

**Zip vs live:** the deployed `index.html` is 75,055 bytes while the zip is 138,890 bytes.
The zip contains v10–v13 work (guest mode, trash/undo, reading plans, five translations,
streak/reminders, attachments/drawing) that is **not on the live site yet**. Confirm with
your friend which one is canonical before touching anything.

### What the app does today

- Email/password auth via Supabase (`signUp`, `signInWithPassword`), guest mode that
  merges local data into the account on first sign-in, account deletion via RPC
  `delete_my_account`, client-side PIN app lock.
- **Notes** ("Church notes"): free-text or line-by-line, rich editor built on
  `contenteditable` + `document.execCommand` (bold/italic/underline/highlight/heading/
  checklist/table), font + size, drawings (canvas → JPEG), photo/file attachments
  (IndexedDB blob store + Supabase Storage `attachments` bucket), pin, trash with undo,
  swipe-to-delete, scripture chips parsed from note text.
- **Bible**: 66-book picker, 5 translations (KJV/WEB from bible-api.com; BSB/ASV/YLT from
  bolls.life), compare two translations, verse highlight (4 colours), verse note, save
  verse, copy, cross-chapter navigation, word/phrase search (bolls.life API, or local
  IndexedDB scan after download), download whole translation for offline (bolls.life
  static JSON → IndexedDB `fnbible.b`).
- **Verses**: saved scriptures list.
- **Prayer journal**: topic + category, status cycling ongoing → answered → archived.
- **To-do**: tasks with due date/time, countdown timer, alarm (beep or user-uploaded
  song), snooze, daily reminder, completed section.
- **Reading plans**: 6 built-in 7-day topic plans + custom whole-Bible/book plans with
  adaptive daily allocation; stored as JSON inside the `marks` table.
- **Streak** (days with read/write/pray), **Search** across notes/verses/prayers/tasks/
  highlights, **Spiritual Guide / Contact** form (Supabase `contact_requests` + EmailJS
  fallback), **referrals** (`?ref=` invite code), **rate/suggestion** prompts, **data
  export** (JSON), **privacy** page, install prompts.

## 2. How it is built (the problem)

The file is a single global script with **13 layers of patches** (comments `v4` … `v13`).
Later layers do not refactor earlier ones; they wrap them:

```
var draw0 = draw; draw = function(){ draw0(); ... }     // 51 such wrapper chains
```

Measured in `index.html`:

- **40+ top-level functions are redefined 2–10 times**: `me` ×10, `home` ×5, `bible` ×5,
  `body` ×5, `draw` ×5, `editor` ×3, `tcard` ×3, `head` ×3, `renderNav` ×3, `setUser` ×3,
  `auth` ×3, `authView` ×3, `saveProfile` ×3, `paint` ×3, `prayer` ×3, `noteCard` ×3, plus
  `sync`, `toR`, `fromR`, `clean`, `getCh`, `loadCh`, `vtool`, `dlCard`, `hlt`, `ring`,
  `snooze`, `rm`, `del`, `shareApp`, `sendC`, `openRate`, `hp`, `pinOn` ×2.
- Behaviour depends on **script load order** and on which definition ran last. Several
  earlier definitions are dead code (e.g. `authView`/`auth` defined twice, `verses`
  patched twice, `TABS` never used).
- **265 inline `onclick`/`oninput`/`onchange` handlers** built by string concatenation,
  37 `innerHTML` assignments. Every state change re-renders the whole app via `draw()`
  (focus and scroll are patched around, not solved).
- **65 `try {} catch(e){}` blocks**, most swallowing the error. `lastErr` is the only
  error surface; there is no logging or reporting.
- No TypeScript, no tests, no linter, no CI, no build, no dependency pinning (Supabase JS
  2.45.4 loaded from jsDelivr at runtime).

## 3. Data storage (must be preserved)

**localStorage** — 28 keys. The important ones:

| Key | Content |
|---|---|
| `fn` | Entire app state as one JSON blob: `{notes, verses, prayers, tasks, marks}`. Rewritten on **every keystroke** (`persist()`). |
| `fns` | Sync snapshot/signatures (`SNAP`) used for LWW conflict detection. |
| `fnu`, `fne`, `fnn`, `fna`, `fnp` | user id, email, display name, avatar (base64 data URL), phone. |
| `fnr` | Bible reading position `{b,c,t,t2,cmp}`. |
| `fnpin`, `fnps` | App-lock PIN hash (SHA-256 of `fn|salt|pin`) and salt. |
| `fndlKJV`, `fndlWEB`, `fndlBSB`, `fndlASV`, `fndlYLT` | "translation downloaded" flags. |
| `fnsong`, `fnrem`, `fnremlast` | alarm song name, daily reminder config, last reminder day. |
| `fnref`, `fnnew`, `fnrt`, `fnop`, `fnrn`, `fnlp`, `fnsn`, `fnsd`, `fnin`, `fnid`, `fninst`, `fnacct`, `fnat`, `fnc` | referral, rating/pop-up counters and timers. |
| `fnt` | theme. |

**IndexedDB `fnbible` (version 2)**

- `b` — downloaded Bible translations, key `T:bookIndex`, value = chapters array of
  `[verse, text]`.
- `att` — attachment blobs keyed by attachment id, plus the alarm song under key `alarm`.

**Note body format**: `<!--r2{meta}-->` + sanitised HTML. `meta` holds font/size and the
attachment list (`id, name, type, size, path`). Older notes start with `<!--r-->` or are
plain text — the parser handles all three, keep it that way.

**`marks` collection is overloaded** (same table, three unrelated purposes):

- `b<book>.<chapter>.<verse>` → verse highlight colour + verse note.
- `dYYYY-MM-DD` → bitmask of daily activity (read=1, write=2, pray=4) for the streak.
- `p<uid>` with `ref:'plan'` → reading plan JSON in the `note` column.

**Supabase**

- Tables: `profiles`, `notes`, `verses`, `prayers`, `tasks`, `marks`, `contact_requests`,
  `referrals`.
- Storage bucket: `attachments`, object path `<user_id>/<attachment_id>`.
- RPC: `delete_my_account`.
- Client config hardcoded: project URL `wtaxlzrjnjyqklynefjg.supabase.co` and a
  `sb_publishable_…` key (publishable keys are meant to be public; security depends
  entirely on RLS, which we cannot see from the zip).

## 4. Findings, by severity

### Blockers for the brief

1. **Microphone is blocked on the deployed site.** `_headers` sends
   `Permissions-Policy: camera=(), microphone=(), geolocation=()`. Smart Notes cannot get
   mic access until this becomes `microphone=(self)`. (Confirmed live, 2026-12-26.)
2. **CSP will block the AI backend.** `connect-src` lists only Supabase, bible-api.com,
   bolls.life, api.emailjs.com and jsDelivr. The Cloudflare Worker origin (and a custom
   domain if used) must be added. `script-src` also allows `'unsafe-inline'`, which a Vite
   build lets us remove.
3. **Sync selects whole tables with no user filter and no pagination.**
   `sb.from(k).select('*')` for 5 collections, relying only on RLS. PostgREST caps at
   1,000 rows per request, so a heavy user silently loses rows beyond that. It also
   downloads everything on every sync (every 30 s), which is expensive on Nigerian data.
4. **Sync conflict handling is last-write-wins per item, decided on the client.** A device
   that was offline and edits an old item will overwrite newer server data with no merge
   or warning. Deletions are soft (`deleted:true`) but only the deleting client knows;
   the other client's edit resurrects nothing and is discarded.
5. **Schema drift is handled by a runtime probe.** `V3` checks for `notes.pinned` and
   `notes.trashed_at`; if the SQL was never run on the project, those features silently
   stop syncing. There are no migration files in the repo.

### Security and privacy

6. **EmailJS credentials are in the client** (`service_id`, `template_id`, `user_id`) for
   `sendC` and `sendFB`. Anyone can extract them and send mail through the template.
   Dead `formsubmit.co` code with a personal Gmail address is still in the file.
7. **`contact_requests` is inserted directly from the browser** — the RLS policy must
   allow anonymous insert and must forbid select; if it allows select, every user's name,
   phone and message is readable. Needs verification in the dashboard.
8. **`referrals` counting reads the whole table** (`select('*', {count:'exact', head:true})`)
   — again RLS-dependent, and it counts everyone's referrals, not the user's, unless RLS
   filters by referrer.
9. **PIN lock is a convenience, not security.** It is a SHA-256 of a public salt + 4–6
   digits stored in localStorage, checked in JS. Data is not encrypted. The privacy copy
   should not imply otherwise.
10. **Avatar stored as a base64 data URL** in localStorage and in `profiles.avatar` —
    bloats every sync and the 5 MB localStorage quota.
11. **User HTML is re-rendered with `innerHTML`** after `clean()` allow-listing. The
    allow-list is reasonable (drops scripts, keeps classes `ck cb on done tbl`), but it is
    a hand-written sanitiser maintained in the same file; use a tested sanitiser/schema.

### Reliability and maintainability

12. **Service worker is network-first for every GET** and caches everything it sees
    (unbounded cache, no expiry). On a flaky connection the app waits for the network
    before showing cached content; offline it only works after the request fails.
    `skipWaiting()` + `clients.claim()` means a new version can take over mid-session.
13. **`execCommand` is deprecated** and behaves differently on iOS Safari; the editor is
    the riskiest part of the UI on iPhone.
14. **Whole-state persistence on every keystroke** (JSON.stringify of all notes to one
    localStorage key). A few large notes hit the 5 MB quota; `persist()` then fails
    silently (`catch(e){}`), so notes stop saving with no message.
15. **Attachments upload sequentially** inside sync with `upsert:true`, no retry/backoff,
    no server-side size/type limits, no cleanup of orphaned storage objects on note
    delete (only per-attachment delete removes the object).
16. **Bible data comes from two free third-party APIs** with no SLA; chapter text is
    cached in Cache API, search only works offline after downloading a whole translation.
    Translation licensing for redistribution is not documented anywhere in the repo.
17. **Live and zip differ** (75 KB vs 139 KB) — deploying the zip as-is would ship
    untested changes.

### What is good and should be kept

- The feature set is genuinely useful and the local-first instinct is right.
- Sync snapshot signatures (`SNAP`) are a sound idea, just implemented coarsely.
- Guest mode + merge on sign-in is the right onboarding for this audience.
- Offline Bible download into IndexedDB and local search is the right shape.
- Soft delete + trash + 30-day purge, undo toast, data export, delete-account RPC,
  privacy page — all exist and should survive the redesign.
- Reading-plan adaptive "spread what is left over the remaining days" logic is thoughtful.
- No `eval`, no `new Function`, `esc()` used on most interpolated text.

## 5. Unknowns we need from your friend

- Supabase dashboard access (or a read-only SQL dump): actual table definitions, RLS
  policies, storage policies, the `delete_my_account` function body, and row counts.
- Which deployment is canonical: live (75 KB) or zip (139 KB).
- Netlify account (site settings, build/deploy method — drag-and-drop or Git?).
- Cloudflare account for Workers AI, and whether the free plan is acceptable.
- Who pays for what, and whether a custom domain exists.
