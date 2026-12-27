import { describe, expect, it } from 'vitest'
import {
  MEMORY_INTERVALS,
  addDaysISO,
  addMemoryItem,
  dueItems,
  newMemoryItem,
  removeMemoryItem,
  reviewItem,
  upcomingItems,
  type MemoryItem,
} from '../memory'

const verse = { ref: 'Psalms 23:1', text: 'The LORD is my shepherd; I shall not want.', translation: 'KJV' }

describe('memory schedule', () => {
  it('adds days across month boundaries', () => {
    expect(addDaysISO('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDaysISO('2026-02-27', 2)).toBe('2026-03-01')
  })

  it('starts a new item due tomorrow', () => {
    const item = newMemoryItem(verse, '2026-12-27')
    expect(item.stage).toBe(0)
    expect(item.due).toBe('2026-12-28')
    expect(item.id).toBe('mem-psalms-23-1')
  })

  it('does not duplicate the same verse and translation', () => {
    const a = newMemoryItem(verse, '2026-12-27')
    const b = newMemoryItem({ ...verse, translation: 'WEB' }, '2026-12-27')
    expect(addMemoryItem([a], b)).toHaveLength(2)
    expect(addMemoryItem([a, b], a)).toHaveLength(2)
  })

  it('advances the interval when remembered and resets when not', () => {
    let item = newMemoryItem(verse, '2026-12-27')
    item = reviewItem(item, true, '2026-12-28')
    expect(item.stage).toBe(1)
    expect(item.due).toBe(addDaysISO('2026-12-28', MEMORY_INTERVALS[1]))

    item = reviewItem(item, true, '2027-01-01')
    expect(item.stage).toBe(2)

    item = reviewItem(item, false, '2027-01-05')
    expect(item.stage).toBe(0)
    expect(item.due).toBe('2027-01-06')
  })

  it('caps the stage at the last interval', () => {
    let item = newMemoryItem(verse, '2026-01-01')
    for (let i = 0; i < 20; i++) item = reviewItem(item, true, item.due)
    expect(item.stage).toBe(MEMORY_INTERVALS.length - 1)
    const again = reviewItem(item, true, '2027-01-01')
    expect(again.stage).toBe(MEMORY_INTERVALS.length - 1)
    expect(again.due).toBe(addDaysISO('2027-01-01', MEMORY_INTERVALS[MEMORY_INTERVALS.length - 1]))
  })

  it('splits due and upcoming items around today', () => {
    const due: MemoryItem = { ...newMemoryItem(verse, '2026-12-20'), due: '2026-12-27' }
    const future: MemoryItem = { ...newMemoryItem(verse, '2026-12-27'), id: 'future', due: '2027-01-02' }
    expect(dueItems([due, future], '2026-12-27').map((i) => i.id)).toEqual([due.id])
    expect(upcomingItems([due, future], '2026-12-27').map((i) => i.id)).toEqual(['future'])
  })

  it('removes an item by id', () => {
    const item = newMemoryItem(verse, '2026-12-27')
    expect(removeMemoryItem([item], item.id)).toHaveLength(0)
  })
})
