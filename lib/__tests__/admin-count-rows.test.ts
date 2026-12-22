import { describe, expect, it } from 'vitest'

import { readCount } from '@/lib/admin/count-rows'

describe('readCount', () => {
  it('returns the count, zero included', () => {
    expect(readCount({ count: 12, error: null }, 'people')).toBe(12)
    expect(readCount({ count: 0, error: null }, 'people')).toBe(0)
  })

  it('throws on an error and names what was being counted', () => {
    expect(() => readCount({ count: null, error: { message: 'connection reset' } }, 'people')).toThrow('people: connection reset')
  })

  it('throws when a missing table answers with neither a count nor an error', () => {
    expect(() => readCount({ count: null, error: null }, 'fellow requests')).toThrow('fellow requests')
  })
})
