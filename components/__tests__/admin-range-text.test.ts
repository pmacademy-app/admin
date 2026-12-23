import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { describeRange } from '@/components/admin/dashboard/range-text'
import { resolveRange } from '@/lib/admin/dashboard-aggregation'

/** 3:30 PM on Wednesday 23 December in India. */
const NOW = new Date('2026-12-23T10:00:00Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
})
afterEach(() => {
  vi.useRealTimers()
})

const custom = (from: string, to: string) => describeRange(resolveRange('custom', from, to))

it('says "so far" for a custom range that ends today', () => {
  expect(custom('2026-12-23', '2026-12-23').comparison).toBe('23 Dec so far, compared with 22 Dec up to the same time of day.')
})

it('names only the days that are counted when a custom range runs into the future', () => {
  expect(custom('2026-12-01', '2026-12-31')).toMatchObject({
    window: '1 Dec to 23 Dec',
    during: 'from 1 Dec to 23 Dec',
    comparison: '1 Dec to 23 Dec so far, compared with 8 Nov to 30 Nov up to the same time of day.',
  })
})

it('compares finished days with whole days', () => {
  expect(custom('2026-12-20', '2026-12-22').comparison).toBe('20 Dec to 22 Dec, compared with 17 Dec to 19 Dec.')
})

it('still says "so far" in the last minute of the day', () => {
  vi.setSystemTime(new Date('2026-12-23T18:29:30Z'))
  expect(describeRange(resolveRange('today')).comparison).toBe('23 Dec so far, compared with 22 Dec up to the same time of day.')
})
