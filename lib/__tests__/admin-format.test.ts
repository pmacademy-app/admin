import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

import {
  formatDate,
  formatDateKey,
  formatDateTime,
  formatNumber,
  formatShortDate,
  formatTime,
  fromDateTimeLocalValue,
  humanizeKey,
  pluralize,
  toDateTimeLocalValue,
} from '@/lib/admin/format'

describe('admin date formatting', () => {
  it('formats in IST whatever the host zone is', () => {
    // 20:25 UTC on the 22nd is 01:55 on the 23rd in India.
    const iso = '2026-12-22T20:25:00.000Z'
    expect(formatDate(iso)).toBe('23 Dec 2026')
    expect(formatShortDate(iso)).toBe('23 Dec')
    expect(formatDateTime(iso)).toBe('23 Dec 2026, 1:55 AM')
    expect(formatTime(iso)).toBe('1:55 AM')
  })

  it('writes noon and midnight as 12', () => {
    expect(formatTime('2026-12-22T18:30:00Z')).toBe('12:00 AM')
    expect(formatTime('2026-12-22T06:30:00Z')).toBe('12:00 PM')
  })

  it('uses only plain spaces, so server and browser ICU versions agree', () => {
    expect(formatDateTime('2026-12-22T20:25:00Z')).not.toMatch(/[\u202f\u00a0]/)
  })

  it('shows a dash for missing or invalid dates', () => {
    for (const value of [null, undefined, '', 'not a date']) {
      expect(formatDate(value)).toBe('-')
      expect(formatDateTime(value)).toBe('-')
    }
  })

  it('does not shift a calendar date key', () => {
    expect(formatDateKey('2026-12-23')).toBe('23 Dec 2026')
    expect(formatDateKey('2026-12-23', 'short')).toBe('23 Dec')
    expect(formatDateKey('nope')).toBe('-')
    expect(formatDateKey(null)).toBe('-')
  })
})

describe('admin datetime-local fields', () => {
  it('round-trips an instant without moving it', () => {
    const iso = '2026-12-24T03:30:00.000Z'
    expect(fromDateTimeLocalValue(toDateTimeLocalValue(iso))).toBe(iso)
  })

  it('treats empty and invalid values as empty', () => {
    expect(toDateTimeLocalValue(null)).toBe('')
    expect(fromDateTimeLocalValue('')).toBeNull()
    expect(fromDateTimeLocalValue('garbage')).toBeNull()
  })
})

describe('admin number and label formatting', () => {
  it('groups thousands', () => {
    expect(formatNumber(0)).toBe('0')
    expect(formatNumber(999)).toBe('999')
    expect(formatNumber(1000)).toBe('1,000')
    expect(formatNumber(1234567)).toBe('1,234,567')
    expect(formatNumber(-1234.5)).toBe('-1,234.5')
    expect(formatNumber(null)).toBe('-')
    expect(formatNumber(Number.NaN)).toBe('-')
  })

  it('picks the right noun', () => {
    expect(pluralize(1, 'user')).toBe('1 user')
    expect(pluralize(1204, 'user')).toBe('1,204 users')
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries')
  })

  it('makes stored keys readable', () => {
    expect(humanizeKey('needs_info')).toBe('Needs info')
    expect(humanizeKey('dead-letter')).toBe('Dead letter')
    expect(humanizeKey('')).toBe('-')
  })
})

describe('admin formatting guard', () => {
  const ROOT = path.resolve(import.meta.dirname, '../..')
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full)
      return /\.(ts|tsx)$/.test(name) ? [full] : []
    })

  it('no admin file formats with the host locale', () => {
    const offenders = ['app', 'components/admin', 'lib/admin']
      .flatMap((dir) => walk(path.join(ROOT, dir)))
      .filter((file) => !file.endsWith(path.join('lib', 'admin', 'format.ts')))
      .filter((file) => /\.toLocale(Date|Time)?String\(/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
    expect(offenders).toEqual([])
  })
})
