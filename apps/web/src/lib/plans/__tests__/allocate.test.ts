import { describe, expect, it } from 'vitest'
import { BOOKS } from '../../books'
import { buildPlan, dayIndexForDate, formatDayRef, planDayState, todayIndex } from '../allocate'

describe('buildPlan', () => {
  it('spreads the whole Bible over 365 days covering every chapter exactly once', () => {
    const plan = buildPlan({ scope: 'bible', days: 365 })
    expect(plan.planDays).toHaveLength(365)
    expect(plan.title).toBe('Whole Bible in 365 days')

    const seen: string[] = []
    for (const day of plan.planDays) {
      // Every day has at least one reading
      expect(day.ref.length).toBeGreaterThan(0)
      for (const part of day.ref.split('; ')) {
        const m = part.match(/^(.+) (\d+)(?:-(\d+))?$/)
        expect(m, part).not.toBeNull()
        const [, book, from, to] = m!
        const count = to ? Number(to) - Number(from) + 1 : 1
        for (let c = Number(from); c <= Number(from) + count - 1; c++) seen.push(`${book} ${c}`)
      }
    }
    const totalChapters = BOOKS.reduce((sum, b) => sum + b.chapters, 0)
    expect(totalChapters).toBe(1189)
    expect(seen).toHaveLength(1189)
    expect(new Set(seen).size).toBe(1189)
    expect(seen[0]).toBe('Genesis 1')
    expect(seen[seen.length - 1]).toBe('Revelation 22')
  })

  it('builds the New Testament from Matthew to Revelation', () => {
    const plan = buildPlan({ scope: 'nt', days: 90 })
    expect(plan.planDays).toHaveLength(90)
    expect(plan.title).toBe('New Testament in 90 days')
    expect(plan.planDays[0].ref.startsWith('Matthew 1')).toBe(true)
    const last = plan.planDays[plan.planDays.length - 1].ref
    expect(last).toContain('Revelation')
    expect(last).toContain('22')
  })

  it('builds a single-book plan with one chapter a day by default', () => {
    const plan = buildPlan({ scope: 'book', book: 'John', days: 21 })
    expect(plan.planDays).toHaveLength(21)
    expect(plan.planDays[0].ref).toBe('John 1')
    expect(plan.planDays[20].ref).toBe('John 21')
    expect(plan.title).toBe('John in 21 days')
  })

  it('clamps days to the number of chapters available', () => {
    const plan = buildPlan({ scope: 'book', book: 'Jude', days: 30 })
    expect(plan.planDays).toHaveLength(1)
    expect(plan.planDays[0].ref).toBe('Jude 1')
  })

  it('rejects an unknown book', () => {
    expect(() => buildPlan({ scope: 'book', book: 'Nope', days: 7 })).toThrow()
  })

  it('returns the seven-day topic plan for a topic', () => {
    const plan = buildPlan({ scope: 'topic', days: 3, topic: 'peace' })
    expect(plan.type).toBe('topic')
    expect(plan.scope).toBe('topic:peace')
    expect(plan.planDays).toHaveLength(7)
    expect(plan.planDays[0].summary).toBeTruthy()
    expect(plan.planDays[0].action).toBeTruthy()
  })

  it('gives every day at least one chapter when days equals chapters', () => {
    const plan = buildPlan({ scope: 'bible', days: 1189 })
    expect(plan.planDays).toHaveLength(1189)
    expect(plan.planDays[0].ref).toBe('Genesis 1')
    expect(plan.planDays[1188].ref).toBe('Revelation 22')
  })
})

describe('formatDayRef', () => {
  it('collapses consecutive chapters of one book into a range', () => {
    expect(
      formatDayRef([
        { book: 'Genesis', chapter: 1 },
        { book: 'Genesis', chapter: 2 },
        { book: 'Genesis', chapter: 3 },
        { book: 'Exodus', chapter: 1 },
      ]),
    ).toBe('Genesis 1-3; Exodus 1')
  })

  it('lists non-consecutive chapters separately', () => {
    expect(
      formatDayRef([
        { book: 'John', chapter: 1 },
        { book: 'John', chapter: 3 },
      ]),
    ).toBe('John 1; John 3')
  })
})

describe('schedule helpers', () => {
  const plan = { start: '2026-12-01', days: 10, done: [0] as number[] }

  it('counts whole days from the start date', () => {
    expect(dayIndexForDate('2026-12-01', '2026-12-01')).toBe(0)
    expect(dayIndexForDate('2026-12-01', '2026-12-04')).toBe(3)
    expect(dayIndexForDate('2026-12-01', '2026-11-29')).toBe(-2)
  })

  it('classifies days as done, today, missed or upcoming', () => {
    expect(planDayState(plan, 0, '2026-12-04')).toBe('done')
    expect(planDayState(plan, 3, '2026-12-04')).toBe('today')
    expect(planDayState(plan, 2, '2026-12-04')).toBe('missed')
    expect(planDayState(plan, 5, '2026-12-04')).toBe('upcoming')
  })

  it('finds today only inside the plan window', () => {
    expect(todayIndex(plan, '2026-12-04')).toBe(3)
    expect(todayIndex(plan, '2026-11-20')).toBe(-1)
    expect(todayIndex(plan, '2027-01-20')).toBe(-1)
  })
})
