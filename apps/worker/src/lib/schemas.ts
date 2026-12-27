import { z } from 'zod'

export const ALLOWED_TRANSLATIONS = ['KJV', 'WEB', 'BSB', 'ASV', 'YLT'] as const

export function resolveTranslation(value: string | undefined, fallback: string | undefined): string {
  const upper = (value ?? '').trim().toUpperCase()
  if ((ALLOWED_TRANSLATIONS as readonly string[]).includes(upper)) return upper
  const fb = (fallback ?? '').trim().toUpperCase()
  return (ALLOWED_TRANSLATIONS as readonly string[]).includes(fb) ? fb : 'KJV'
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

export const SuggestRequestSchema = z.object({
  transcript: z.string().trim().min(1, 'transcript is required').max(12000, 'transcript is too long'),
  context: z.string().trim().max(2000).optional(),
  existing: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
  translation: z.string().trim().max(10).optional(),
})

export const ASK_MODES = [
  'explain',
  'related',
  'topic',
  'sermon_point',
  'meditation',
  'prayer',
  'action',
  'continue',
] as const

export const AskRequestSchema = z.object({
  mode: z.enum(ASK_MODES),
  input: z.string().trim().min(1, 'input is required').max(4000, 'input is too long'),
  ref: z.string().trim().max(80).optional(),
  translation: z.string().trim().max(10).optional(),
  context: z.string().trim().max(2000).optional(),
})

// ---------------------------------------------------------------------------
// Model output shapes
// ---------------------------------------------------------------------------

export const SUGGESTION_KINDS = [
  'teaching',
  'point',
  'scripture',
  'definition',
  'prayer',
  'action',
  'question',
  'topic',
] as const

export const SUGGESTION_SOURCES = ['said', 'inferred', 'recommended'] as const

export const SuggestOutputSchema = z.object({
  summary: z.string().max(800).default(''),
  suggestions: z
    .array(
      z.object({
        kind: z.enum(SUGGESTION_KINDS),
        title: z.string().trim().min(1).max(140),
        content: z.string().trim().min(1).max(800),
        source: z.enum(SUGGESTION_SOURCES),
        scripture_ref: z.string().trim().max(60).nullable().optional(),
      }),
    )
    .max(8)
    .default([]),
})

export type SuggestOutput = z.infer<typeof SuggestOutputSchema>

export const AskOutputSchema = z.object({
  answer: z.string().trim().min(1).max(3000),
  scriptures: z
    .array(
      z.object({
        ref: z.string().trim().max(60),
        quote: z.string().max(1500).nullable().optional(),
        why: z.string().max(400).nullable().optional(),
      }),
    )
    .max(6)
    .default([]),
  context: z.string().max(1800).nullable().optional(),
  application: z.string().max(1400).nullable().optional(),
  meditation_questions: z.array(z.string().trim().max(320)).max(5).default([]),
  prayer_points: z.array(z.string().trim().max(320)).max(5).default([]),
  follow_up: z.array(z.string().trim().max(220)).max(5).default([]),
})

export type AskOutput = z.infer<typeof AskOutputSchema>
