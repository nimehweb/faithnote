# Supabase — Phase 2 schema, RLS, storage

This folder holds the database changes for the Faith Note redesign.

**Status (2026-12-27): applied and verified on the dev project `iqktavpbqrvfunciqqbb`
(https://iqktavpbqrvfunciqqbb.supabase.co, region eu-west-2, owner: nimehweb's Org).**
Migrations `0001_phase2.sql` … `0007_live_notes_columns.sql` are pushed (tracked in
`supabase_migrations.schema_migrations`). The pgTAP suites pass **141/141** against the
hosted database (88 Phase 2 RLS/storage + 17 Phase 3 Bible search + 31 Phase 4 AI quotas
+ 5 Phase 5 session columns). The database password
is kept locally in `../.secrets/supabase-db-password.txt` (git-ignored).

**Bible data (Phase 3):** `bible_translations` and `bible_verses` are seeded with five
public-domain translations — KJV, WEB, BSB, ASV, YLT (~155,500 verses, 1,189 chapters each,
books 1–66). Re-run or add a translation with:

```bash
cd supabase/seed && npm install
node seed-bible.mjs            # all five (downloads to ./.cache if missing)
node seed-bible.mjs KJV BSB    # just some
```

The script cleans Strong's numbers/HTML tags, drops deuterocanonical extras (KJV Esther
11–16, WEB Psalm 151) so all translations share the same 66-book, 1,189-chapter canon, and
is idempotent (per-translation delete + insert in one transaction). Full-Bible search goes
through `search_bible(p_query, p_translation, p_limit, p_offset)` (migration 0004/0005),
granted to anon/authenticated; reading and offline packs use plain PostgREST selects on
`bible_verses`.

The friend's original project `wtaxlzrjnjyqklynefjg` still holds the legacy production
data and has **not** been migrated — the Phase 2 SQL is idempotent and can be applied there
later (see "Apply" below) when its data is ready to move.

| File | Purpose |
|---|---|
| `migrations/0001_phase2.sql` | Idempotent, additive migration: sync tables and columns, triggers, RLS, table grants, storage buckets/policies, `delete_my_account()`. |
| `migrations/0002_delete_account_storage_guard.sql` | Sets `storage.allow_delete_query` inside `delete_my_account()` so Supabase's `protect_delete` trigger permits removing the caller's own storage rows. |
| `migrations/0003_delete_account_revoke_anon.sql` | Revokes the default anon EXECUTE grant on `delete_my_account()` (and the trigger function) so anonymous calls are refused with 42501. |
| `migrations/0004_bible_search.sql` | `search_bible()` RPC: English full-text search over `bible_verses` with a substring fallback for short queries; public read. |
| `migrations/0005_bible_search_ranking.sql` | Ranks shorter verses first among equal full-text scores (so "shepherd" surfaces Psalm 23 near the top). |
| `seed/seed-bible.mjs` | Downloads and seeds public-domain translations into `bible_translations` / `bible_verses`. |
| `tests/phase3_bible.test.sql` | pgTAP suite for the Bible search RPC, grants and read-only client access (17 tests). |
| `migrations/0006_ai_quota.sql` | Phase 4: `ai_usage.units`, `ai_quota_limits` (per-feature daily allowances), `ai_ip_usage` (hashed-IP fixed windows), `consume_ai_quota()` and `get_ai_usage()` — service role only. |
| `tests/phase4_ai_quota.test.sql` | pgTAP suite for the quota RPCs: limits, IP window, unknown feature, grants and client lock-out (31 tests). |
| `migrations/0007_live_notes_columns.sql` | Phase 5: `ai_suggestions.title` and `sermons.summary` for live Smart Notes sessions. |
| `tests/phase5_sessions.test.sql` | pgTAP checks for the new columns and RLS on sermons/transcripts/ai_suggestions (5 tests). |
| `tests/phase2_rls.test.sql` | pgTAP suite: schema, owner-only RLS for every table, contact/referral rules, public Bible read, storage isolation, account deletion. Runs in a rolled-back transaction. |

Dev project ref: `iqktavpbqrvfunciqqbb` (`https://iqktavpbqrvfunciqqbb.supabase.co`).
Legacy project (friend's, original data): `wtaxlzrjnjyqklynefjg`.

## 1. Before you apply

1. **Back up first.** Take a dashboard database backup, or run
   `supabase db dump --db-url "$DATABASE_URL" -f before_phase2.sql`.
2. The migration **replaces policies** on the tables it manages so the app never depends on
   unknown legacy policies:
   - owner-only policy on `notes`, `verses`, `prayers`, `tasks`, `marks`, `highlights`,
     `plans`, `activity`, `profiles`, `sermons`, `transcripts`, `ai_suggestions`,
     `user_settings`;
   - `contact_requests` becomes insert-only for `anon`/`authenticated` (previously it may
     have been readable — check whether anything besides the service role reads it);
   - `referrals`: insert for visitors, select only rows whose `referrer` is the caller's
     own code (`left(uid::text, 8)`);
   - `ai_usage`: select own rows only;
   - `bible_translations` / `bible_verses`: public read only;
   - any policy on `storage.objects` that mentions the `attachments` or `sermon-audio`
     buckets is dropped and replaced with owner-folder policies.
3. Existing data is kept. The migration only adds columns/tables and:
   - maps legacy `notes.type` values into `notes.category` where `category` was empty or
     still the default `'sermon'`;
   - converts `tasks.due` to `text` if it was a timestamp (the new client writes `''` or
     date strings);
   - leaves the legacy `marks` table untouched (read-only legacy), and never drops or
     rewrites `notes.type`, `notes.scriptures`, `notes.mode`, `deleted`.
4. If the production tables have duplicate `(user_id, id)` rows, creating the unique index
   for `onConflict: 'user_id,id'` will fail and roll the whole migration back. Check first:
   `select user_id, id, count(*) from public.notes group by 1,2 having count(*) > 1;`

## 2. Apply

```bash
# 1. Hosted project (applies every migration in migrations/)
#    On networks without IPv6, use the Supabase pooler URL (aws-1-eu-west-2.pooler.supabase.com)
#    with the user postgres.<project-ref> and the database password.
supabase login
supabase link --project-ref iqktavpbqrvfunciqqbb
supabase db push
# or, without linking:
supabase db push --remote="postgresql://postgres.<ref>:<db-password>@aws-1-eu-west-2.pooler.supabase.com:5432/postgres?sslmode=require" --include-all --yes

# 2. pgTAP suite against a LOCAL Supabase stack (needs Docker; hosted projects are never
#    touched by `supabase test db`)
supabase start
supabase db reset          # applies migrations/0001_phase2.sql to the local database
supabase test db           # runs tests/phase2_rls.test.sql
```

No Docker? Run the migration through the dashboard SQL editor or
`psql "$DATABASE_URL" -f supabase/migrations/0001_phase2.sql`, and run the test file the
same way against a **staging/branch** database (the tests roll back, but never point
potentially destructive experiments at production without a backup). The test file relies
on the `pgtap` extension and the `auth`/`storage` schemas that every Supabase project has.

The migration is wrapped in `begin; … commit;` and is safe to re-run. It expects the
migration role to own the `public` tables and `delete_my_account()` (true for `postgres` in
a standard Supabase project). If `create or replace function public.delete_my_account`
fails with an ownership error, inspect the existing function owner before replacing it.

After the tests pass locally, re-run the two-device and delete-account checks in section 3
against the hosted project (or a Supabase preview branch first).

## 3. Verify after applying

```sql
-- Every application table has RLS enabled.
select c.relname, c.relrowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
-- Expect zero rows.

-- Policy inventory.
select tablename, policyname, roles, cmd
from pg_policies
where schemaname in ('public', 'storage')
order by schemaname, tablename, policyname;

-- Legacy data mapped as expected.
select category, count(*) from public.notes group by 1 order by 1;
select data_type from information_schema.columns
where table_schema = 'public' and table_name = 'tasks' and column_name = 'due';  -- text

-- Server owns updated_at.
update public.notes set title = title where false;  -- no-op; use a scratch account to test a real update
```

Also check by hand once in the app (staging):

1. Sign in on two browsers with the same account; create a note, a prayer, a task, a
   highlight and a task with an attachment on one; confirm they appear on the other after
   sync.
2. Go offline, edit the same note on both, come back online on both: both versions survive
   (one becomes "Conflicted copy — …"), and attachments still open.
3. Delete a note on one device, sync the other: it disappears there too.
4. Delete a test account from Settings → account deletion: the auth user, all rows and the
   storage objects under `<uid>/` are gone; another test account is untouched.

## 3b. Verification results (2026-12-27, dev project `iqktavpbqrvfunciqqbb`)

- `supabase db push` applied 0001, 0002 and 0003 (tracked in `supabase_migrations.schema_migrations`).
- pgTAP suite: **88/88 tests pass** against the hosted database (run over the pooler connection
  inside a rolled-back transaction). Two fixes were needed and are in migrations 0002/0003:
  `storage.allow_delete_query` inside `delete_my_account()` and revoking the default anon
  EXECUTE grant.
- End-to-end API checks: two confirmed test users signed in through GoTrue; user A inserted a
  note via PostgREST (201, server `updated_at` stamped); user B saw 0 of A's rows (list and
  direct id query); B's spoofed insert was rejected (42501); anon reads were denied (401);
  `rpc/delete_my_account` returned 204 and removed A's auth user, rows and storage metadata
  while B's data stayed intact.
- Browser check: injected a real session into the app, created a note in the UI → row appeared
  in Postgres; a note inserted directly in Postgres appeared in the app after "Sync now".
- Dev auth config: `mailer_autoconfirm=true`, `password_min_length=8`,
  `site_url=http://127.0.0.1:5173`, redirect allow-list for localhost/127.0.0.1:5173. Turn
  confirmation back on before production.

## 4. What is created

**Synced tables** (all keyed by a unique `(user_id, id)` index, `updated_at` stamped by
`fn_set_updated_at()` on insert and update, RLS owner-only):

| Table | Columns besides `id`, `user_id`, `created_at`, `updated_at`, `deleted`, `deleted_at` |
|---|---|
| `notes` | `title`, `church`, `preacher`, `note_date`, `type` (legacy label), `category`, `scriptures`, `mode`, `body`, `plain_text`, `pinned`, `meta` jsonb, `trashed_at` |
| `verses` | `ref`, `text`, `translation`, `book`, `chapter`, `verse_start`, `verse_end` |
| `prayers` | `topic`, `category`, `status`, `answered_at`, `scripture_refs` jsonb, `reflections`, `trashed_at` |
| `tasks` | `title`, `done`, `due` text, `timer_mins`, `trashed_at` |
| `highlights` | `translation`, `book`, `chapter`, `verse`, `color`, `note` |
| `plans` | `type`, `scope`, `days`, `start`, `done` jsonb, `title`, `description`, `plan_days` jsonb |
| `activity` | `day`, `bits` |

All timestamps are `timestamptz`; clients send/read ISO strings and keep milliseconds
locally. Sync never sends `dirty` or `base_updated_at` (local-only columns).

**Supporting tables:** `profiles`, `marks` (legacy), `contact_requests`, `referrals`,
`sermons`, `transcripts`, `ai_suggestions`, `ai_usage`, `user_settings`,
`bible_translations`, `bible_verses` (with generated `search_vector` + GIN index).

**Storage buckets** (private): `attachments` (object path `<uid>/<attachment id>`, 8 MiB
object limit) and `sermon-audio` (`<uid>/<sermon id>`, 50 MiB, audio MIME types).

**RPC:** `delete_my_account()` — `security definer`, callable only by `authenticated`.
Deletes the caller's storage object rows in both buckets, then their rows in every
user-scoped table, then the `auth.users` row. Note: removing `storage.objects` rows makes
objects unreachable immediately; Supabase does not delete the underlying bytes from the
storage backend via SQL, so a periodic bucket sweep (or the storage API) is still the way
to reclaim space. The Worker/service role can list and remove orphaned objects by key.

## 5. Notes and follow-ups

- **Legacy `marks` are not backfilled** into `highlights`/`plans`/`activity`. Devices that
  upgrade run the local `fn` migration and push the converted rows; a truly fresh device
  signing in to an old account would only see the new tables. If that matters, add a
  one-off backfill script after inspecting real mark keys.
- `user_settings` / `sermons` / `transcripts` / `ai_suggestions` are created now but are
  not synced by the Phase 2 client (local tables only). Phase 3–5 will wire them up.
- Bible translation seeding is Phase 3; only public-domain texts belong in `bible_*`.
- Never put the `service_role` key in the web app; only the publishable key belongs in
  `apps/web/.env` (or the built-in defaults in `src/lib/supabase/client.ts`).
