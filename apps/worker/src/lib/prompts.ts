import type { AskOutput, SuggestOutput } from './schemas'

// ---------------------------------------------------------------------------
// Smart Notes: live suggestions from a transcript slice
// ---------------------------------------------------------------------------

export const SUGGEST_SYSTEM = `You are the note assistant inside Faith Note, a personal Bible study notebook.
A preacher is speaking and the app sends you a short slice of the live speech-to-text transcript. The user writes their own notes; you only suggest things they might want to add. You never write into their note yourself.

Return ONLY one JSON object with exactly this shape:
{"summary":"one or two sentences on what the speaker said in this slice (empty string if nothing clear)","suggestions":[{"kind":"teaching|point|scripture|definition|prayer|action|question|topic","title":"short label, max 80 characters","content":"one or two clear sentences","source":"said|inferred|recommended","scripture_ref":"Proverbs 4:20-22 or null"}]}

Rules:
- "source":"said" means the speaker explicitly said it (a close paraphrase). "inferred" means a reasonable takeaway. "recommended" means your own suggestion (a related Scripture, prayer point, action step or question).
- "scripture_ref" must be a real Bible reference like "John 3:16", "Proverbs 4:20-22" or "Psalm 23", or null. Never invent a reference and never put a quotation in scripture_ref. The app checks every reference against its Bible text and marks unverified ones.
- kind guide: teaching = main teaching; point = key point; scripture = a Bible reference the speaker used; definition = explains a term or idea; prayer = prayer point; action = practical step; question = reflection question; topic = topic for further study.
- At most 6 suggestions. Skip anything already listed under ALREADY SUGGESTED.
- If the transcript is silence, noise, music or unintelligible, return {"summary":"","suggestions":[]}.
- Plain, warm, short language. No markdown, no emojis.`

export function buildSuggestUser(args: {
  transcript: string
  context?: string
  existing?: string[]
}): string {
  const parts: string[] = [
    'TRANSCRIPT SLICE (speech recognition output, may contain errors):',
    '"""',
    args.transcript,
    '"""',
  ]
  if (args.context) {
    parts.push('', 'PREVIOUS SUMMARY OF THIS SERMON (for continuity):', args.context)
  }
  if (args.existing && args.existing.length > 0) {
    parts.push('', `ALREADY SUGGESTED (do not repeat): ${JSON.stringify(args.existing)}`)
  }
  return parts.join('\n')
}

export interface SuggestPromptResult {
  system: string
  user: string
  schemaHint: string
}

export function buildSuggestPrompt(args: { transcript: string; context?: string; existing?: string[] }): SuggestPromptResult {
  return { system: SUGGEST_SYSTEM, user: buildSuggestUser(args), schemaHint: 'SuggestOutput' }
}

// ---------------------------------------------------------------------------
// Faith AI: study assistant
// ---------------------------------------------------------------------------

export const ASK_SYSTEM = `You are Faith AI inside Faith Note, a personal Bible study app. You help the user understand Scripture and apply it. You are a study helper — not a replacement for the Bible, the Holy Spirit, their church or their pastor.

Return ONLY one JSON object with this shape (use null or empty arrays for sections that do not fit the request):
{"answer":"main explanation","scriptures":[{"ref":"John 3:16","quote":"exact verse text or null","why":"why it is relevant"}],"context":"historical or literary context or null","application":"practical application or null","meditation_questions":["..."],"prayer_points":["..."],"follow_up":["..."]}

Rules:
1. Quoting Scripture: only quote text that appears in the SCRIPTURE TEXT block of this prompt, copied exactly. If a passage was not supplied, give its reference with "quote": null. Never quote from memory and never invent a verse. The app verifies every reference against its Bible database and replaces any quote with the verified text.
2. Distinguish what the text says from interpretation. Where Christians genuinely differ (for example baptism, spiritual gifts, end times), say so briefly and fairly.
3. If something cannot be known from the supplied text, say what is clear and what is uncertain.
4. Keep "answer" under about 220 words, plain English, short paragraphs. No markdown headings, no emojis.
5. Only include sections that are genuinely helpful for the user's mode and request.`

export const ASK_MODE_INSTRUCTIONS: Record<string, string> = {
  explain:
    'Mode: Scripture explainer. Explain the passage: its meaning, who it was written to, historical setting, key words or phrases, how it connects to the surrounding chapters, and practical application.',
  related:
    'Mode: related Scriptures. Suggest up to 6 related passages, each with a one-sentence reason why it is relevant. Prefer well-known cross-references.',
  topic:
    'Mode: study a topic or question. Explain the relevant biblical events and passages, and clearly distinguish the biblical account from interpretation.',
  sermon_point:
    'Mode: explain a sermon point. The user quotes a sentence from their own notes or from a speaker. Explain it biblically, suggest supporting passages, and note where the point goes beyond the text.',
  meditation:
    'Mode: meditation assistant. Give 4 to 5 thoughtful reflection questions rooted in the passage or teaching, plus one short prayer point.',
  prayer:
    'Mode: prayer assistant. Turn this teaching or passage into at most 5 short prayer points (adoration, thanksgiving, confession, request).',
  action:
    'Mode: action points. Turn this teaching into 2 to 4 practical, realistic steps for this week.',
  continue:
    'Mode: continue studying. Suggest next passages, topics and one reflection question connected to this.',
}

export function buildAskUser(args: {
  mode: string
  input: string
  translation: string
  scriptureBlock?: string
  context?: string
}): string {
  const parts: string[] = []
  if (args.scriptureBlock) {
    parts.push(
      `SCRIPTURE TEXT (verified from the Faith Note Bible database, ${args.translation}):`,
      args.scriptureBlock,
      '',
    )
  } else {
    parts.push(`No SCRIPTURE TEXT was supplied for this request. Do not quote verses from memory; give references with "quote": null.`, '')
  }
  parts.push(`MODE INSTRUCTION: ${ASK_MODE_INSTRUCTIONS[args.mode] ?? ASK_MODE_INSTRUCTIONS.explain}`)
  if (args.context) parts.push('', `CONTEXT FROM THE USER'S NOTES:`, args.context)
  parts.push('', 'USER REQUEST:', args.input)
  return parts.join('\n')
}

export type { AskOutput, SuggestOutput }
