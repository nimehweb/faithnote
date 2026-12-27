# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React 19 + TypeScript + Vite (user decision, Dec 2026). Supabase (kept) for auth, Postgres, storage; Netlify for hosting; Cloudflare Worker + Workers AI for AI. Local-first: Dexie/IndexedDB in the full build; this front-end milestone persists to localStorage until the data layer lands.

## Users

Christians who take sermon notes and study Scripture personally — students, workers and church members on Android phones (Nigeria first), often on limited data and unreliable connections. Secondary: church workers and small-group leaders who prepare or share study material.

## Product Purpose

Faith Note helps a person record what they learn from church services, Bible study and personal meditation, understand Scripture, organise prayer, and apply what they learn. Success means a user can attend a sermon, write their own notes, get useful AI suggestions they control, study the passages, develop prayer points and revisit everything later — offline included.

## Positioning

A personal Bible study notebook with an intelligent study companion, where the user stays in control: "The user writes. The AI listens. The AI suggests. The user decides." It is one calm workspace for notes, Bible, prayer and growth — not another crowded Bible app with dozens of unrelated features, and not an AI authority that replaces Scripture.

## Operating Context

Used during live church services (phone in hand, sometimes recording), in personal devotions, and in small-group study. Works as an installed PWA on Android Chrome and iPhone Safari. Must work offline; AI is unavailable offline and must never block writing, reading or prayer. Existing users already have notes, verses, prayers, tasks, highlights and reading plans stored in Supabase and localStorage — none of it may be lost.

## Capabilities and Constraints

Confirmed scope from the product brief: five primary destinations (Home, Notes, Bible, Prayer, More); manual notes and Smart Notes (live listening with separate AI suggestions the user accepts, edits or rejects); optional permanent sermon recording (off by default); Faith AI for explaining passages, related scriptures, topics, sermon points, meditation, prayer and action points; Bible reader with search, highlights, bookmarks, verse notes, translations and offline packs; prayer journal; growth centre; reading plans; auth, sync, guest mode, account deletion; PWA install; per-user AI quotas.

Constraints: keep Supabase and Netlify; public-domain Bible translations only unless licensed (KJV, WEB, BSB, ASV, YLT); AI keys server-side only; references verified against a Bible database; recording consent and privacy; low-data, mobile-first, free/cheap to run. Cloudflare Workers AI free tier ≈ 3 full sermons/day; paid $5/mo ≈ 130/month.

## Brand Commitments

Approved visual direction: premium, modern, minimalist navy-and-gold — deep navy for background and navigation, gold for important actions, icons and highlights, white for primary text and readable surfaces, light grey for secondary information. Supports light and dark modes; the dark navy-and-gold experience is the reference. Tone: calm, spiritual, organised, plain-spoken, never hyped or gamified. Name: Faith Note (existing site uses "FaithNotes").

## Evidence on Hand

- `baseline/` — the existing app zip (index.html v13, sw.js, manifest, icons) and live site https://faithnote.netlify.app (older 75 KB build).
- `docs/01-audit.md`, `docs/02-architecture.md`, `docs/03-roadmap.md`, `architecture.html` — audit, target architecture and roadmap.
- The brief's Smart Notes example (Proverbs 4:20–22; Hebrews 2:1) used as authored demo content.
- No real user accounts, recordings or AI responses are available in this environment; demo notes/prayers/plan are synthetic and labelled in code.

## Product Principles

1. The user writes; the AI listens, suggests and never writes into the user's notes without permission.
2. Scripture is the centre — AI answers cite verified passages and never invent quotations.
3. Works offline first; the network and AI are enhancements, never dependencies for writing, reading or prayer.
4. Calm over crowded: dedicated screens, progressive disclosure, one clear primary action per screen.
5. Honest about limits: quotas, privacy, recording consent and AI fallibility are stated plainly.

## Accessibility & Inclusion

Readable body sizes (16 px+), ≥ 4.5:1 text contrast, 44 px minimum touch targets, keyboard focus visible, reduced-motion support, semantic landmarks and labelled controls. Designed for mid-range Android phones and slow connections.
