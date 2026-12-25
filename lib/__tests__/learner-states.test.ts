import { describe, expect, it } from 'vitest'
import { fullWeeks, sortLearnerStates } from '@/lib/admin/learner-states'

const IST = 'Asia/Kolkata'
// Friday 25 Dec 2026, India time.
const weeks = fullWeeks(new Date('2026-12-25T06:00:00Z'), 12, IST)
const last = weeks[11]
const at = (date: Date, ms = 0) => new Date(date.getTime() + ms).toISOString()
const long = '2026-01-01T00:00:00Z'

/** The newest week's row for one learner, active in the weeks with these indexes. */
function stateOf(created_at: string, activeIn: number[] = []) {
  const active = weeks.map((_, i) => new Set(activeIn.includes(i) ? ['u'] : []))
  const { weekStart, ...counts } = sortLearnerStates([{ id: 'u', created_at }], weeks, active, IST)[7]
  expect(weekStart).toBe('2026-12-14')
  return Object.entries(counts).filter(([, n]) => n > 0).map(([key]) => key)
}

describe('learner states', () => {
  it('uses full Monday to Sunday weeks in the console time zone', () => {
    expect(weeks).toHaveLength(12)
    expect(last.start.toISOString()).toBe('2026-12-13T18:30:00.000Z')
    expect(last.end.toISOString()).toBe('2026-12-20T18:30:00.000Z')
  })

  it('counts a signup in the week as new, even when active, and nobody who signed up later', () => {
    expect(stateOf(at(last.start), [11])).toEqual(['new'])
    expect(stateOf(at(last.end, -1))).toEqual(['new'])
    expect(stateOf(at(last.end))).toEqual([])
  })

  it('separates active from returned at 4 weeks', () => {
    expect(stateOf(long, [11, 10])).toEqual(['active'])
    expect(stateOf(long, [11, 7])).toEqual(['active'])
    expect(stateOf(long, [11, 6])).toEqual(['returned'])
    expect(stateOf(long, [11])).toEqual(['returned'])
  })

  it('does not call someone returned who signed up within the 4 weeks before', () => {
    expect(stateOf(at(weeks[7].start), [11])).toEqual(['active'])
    expect(stateOf(at(weeks[7].start, -1), [11])).toEqual(['returned'])
  })

  it('is at risk up to 4 weeks after the last activity, then dormant', () => {
    expect(stateOf(long, [10])).toEqual(['atRisk'])
    expect(stateOf(long, [7])).toEqual(['atRisk'])
    expect(stateOf(long, [6])).toEqual(['dormant'])
    expect(stateOf(long)).toEqual(['dormant'])
  })
})
