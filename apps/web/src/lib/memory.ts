import { isoDate, parseISO } from './dates'

export interface MemoryItem {
  id: string
  ref: string
  text: string
  translation: string
  /** Index into MEMORY_INTERVALS: how far along the review schedule this verse is. */
  stage: number
  /** ISO date (YYYY-MM-DD) when the verse is next due for review. */
  due: string
  addedAt: string
}

/** Days until the next review after each successful recall. */
export const MEMORY_INTERVALS = [1, 3, 7, 14, 30, 60, 120]

export function addDaysISO(iso: string, days: number): string {
  const d = parseISO(iso)
  d.setDate(d.getDate() + days)
  return isoDate(d)
}

export function newMemoryItem(
  input: { id?: string; ref: string; text: string; translation: string },
  today: string = isoDate(),
): MemoryItem {
  return {
    id: input.id ?? `mem-${input.ref.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`,
    ref: input.ref,
    text: input.text,
    translation: input.translation,
    stage: 0,
    due: addDaysISO(today, MEMORY_INTERVALS[0]),
    addedAt: today,
  }
}

/**
 * Remembered: move one step along the intervals (capped at the last one).
 * Still learning: back to stage 0, due again tomorrow. No streaks, no penalty.
 */
export function reviewItem(item: MemoryItem, remembered: boolean, today: string = isoDate()): MemoryItem {
  const stage = remembered ? Math.min(item.stage + 1, MEMORY_INTERVALS.length - 1) : 0
  return { ...item, stage, due: addDaysISO(today, MEMORY_INTERVALS[stage]) }
}

export function dueItems(items: MemoryItem[], today: string = isoDate()): MemoryItem[] {
  return items.filter((i) => i.due <= today).sort((a, b) => a.due.localeCompare(b.due))
}

export function upcomingItems(items: MemoryItem[], today: string = isoDate()): MemoryItem[] {
  return items.filter((i) => i.due > today).sort((a, b) => a.due.localeCompare(b.due))
}

export function addMemoryItem(items: MemoryItem[], item: MemoryItem): MemoryItem[] {
  if (items.some((i) => i.ref === item.ref && i.translation === item.translation)) return items
  return [...items, item]
}

export function removeMemoryItem(items: MemoryItem[], id: string): MemoryItem[] {
  return items.filter((i) => i.id !== id)
}
