import { BOOKS } from '../books'
import { isoDate, parseISO } from '../dates'
import type { PlanDayRecord } from '../db/types'
import { TOPIC_PLANS, topicPlanDays } from './topic-plans'

export type PlanScope = 'bible' | 'nt' | 'book' | 'topic'

export interface PlanRequest {
  scope: PlanScope
  /** Desired length in days for reading plans. Ignored for topic plans (always 7). */
  days: number
  /** Book name for scope 'book' (must match BOOKS). */
  book?: string
  /** Topic key for scope 'topic' (see TOPIC_PLANS). */
  topic?: string
}

export interface BuiltPlan {
  title: string
  description: string
  type: 'reading' | 'topic'
  scope: string
  days: number
  planDays: PlanDayRecord[]
}

interface ChapterRef {
  book: string
  chapter: number
}

function chapterRange(startBookIndex: number, endBookIndex: number): ChapterRef[] {
  const out: ChapterRef[] = []
  for (let b = startBookIndex; b <= endBookIndex; b++) {
    const book = BOOKS[b]
    for (let c = 1; c <= book.chapters; c++) out.push({ book: book.name, chapter: c })
  }
  return out
}

/** "Genesis 1-3; Exodus 1" — consecutive chapters of one book collapse into a range. */
export function formatDayRef(chapters: ChapterRef[]): string {
  const parts: string[] = []
  let i = 0
  while (i < chapters.length) {
    const book = chapters[i].book
    const start = chapters[i].chapter
    let end = start
    while (
      i + 1 < chapters.length &&
      chapters[i + 1].book === book &&
      chapters[i + 1].chapter === end + 1
    ) {
      i += 1
      end = chapters[i].chapter
    }
    parts.push(start === end ? `${book} ${start}` : `${book} ${start}-${end}`)
    i += 1
  }
  return parts.join('; ')
}

/**
 * Build a reading plan by spreading contiguous chapters evenly over the requested days
 * (the same adaptive idea as the old app: every day gets a fair slice, and the last day
 * absorbs the remainder). Days are clamped to the number of chapters available.
 */
export function buildPlan(req: PlanRequest): BuiltPlan {
  if (req.scope === 'topic') {
    const topic = TOPIC_PLANS[req.topic ?? 'faith'] ?? TOPIC_PLANS.faith
    const planDays = topicPlanDays(topic.key) ?? []
    return {
      title: topic.title,
      description: topic.description,
      type: 'topic',
      scope: `topic:${topic.key}`,
      days: planDays.length,
      planDays,
    }
  }

  let chapters: ChapterRef[] = []
  let label = ''
  let scope = ''
  if (req.scope === 'bible') {
    chapters = chapterRange(0, BOOKS.length - 1)
    label = 'Whole Bible'
    scope = 'bible'
  } else if (req.scope === 'nt') {
    const ntStart = BOOKS.findIndex((b) => b.name === 'Matthew')
    chapters = chapterRange(ntStart, BOOKS.length - 1)
    label = 'New Testament'
    scope = 'nt'
  } else {
    const index = BOOKS.findIndex((b) => b.name === req.book)
    if (index < 0) throw new Error(`Unknown book: ${req.book ?? '(none)'}`)
    chapters = chapterRange(index, index)
    label = BOOKS[index].name
    scope = `book:${BOOKS[index].name}`
  }

  const days = Math.max(1, Math.min(Math.floor(req.days) || 1, chapters.length))
  const planDays: PlanDayRecord[] = []
  for (let d = 0; d < days; d++) {
    const from = Math.floor((d * chapters.length) / days)
    const to = Math.floor(((d + 1) * chapters.length) / days)
    const slice = chapters.slice(from, to)
    if (slice.length === 0) continue
    planDays.push({ title: `Day ${planDays.length + 1}`, ref: formatDayRef(slice) })
  }

  const perDay = Math.round((chapters.length / planDays.length) * 10) / 10
  return {
    title: `${label} in ${planDays.length} ${planDays.length === 1 ? 'day' : 'days'}`,
    description:
      req.scope === 'book'
        ? `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} across ${planDays.length} days`
        : `${chapters.length} chapters across ${planDays.length} days (about ${perDay} a day)`,
    type: 'reading',
    scope,
    days: planDays.length,
    planDays,
  }
}

/** Whole days between a plan's start date and today (negative before the start date). */
export function dayIndexForDate(startISO: string, todayISO: string = isoDate()): number {
  const start = parseISO(startISO)
  const today = parseISO(todayISO)
  return Math.round((today.getTime() - start.getTime()) / 86400000)
}

export type DayState = 'done' | 'today' | 'upcoming' | 'missed'

export interface PlanScheduleShape {
  start?: string
  days: number
  done: number[]
}

export function planDayState(
  plan: PlanScheduleShape,
  index: number,
  todayISO: string = isoDate(),
): DayState {
  if (plan.done.includes(index)) return 'done'
  const current = plan.start ? dayIndexForDate(plan.start, todayISO) : 0
  if (index === current) return 'today'
  return index < current ? 'missed' : 'upcoming'
}

/** Index of the day scheduled for today, or -1 when today is outside the plan. */
export function todayIndex(plan: PlanScheduleShape, todayISO: string = isoDate()): number {
  if (!plan.start) return 0
  const current = dayIndexForDate(plan.start, todayISO)
  return current >= 0 && current < plan.days ? current : -1
}
