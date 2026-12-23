import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

interface LockEntry {
  dev?: boolean
  devOptional?: boolean
}

/**
 * Next keeps jsdom outside the server bundle and require()s it at runtime. From version 27 on
 * jsdom needs ESM-only packages, which Vercel refuses to require (ERR_REQUIRE_ESM), and version
 * 26 needs a parse5 with a known vulnerability. The build and the tests stay green while every
 * page that sanitizes HTML returns 500: this took down the learner site's lesson pages on
 * 2026-12-22. The jsdom used by the tests is a dev dependency and does not ship.
 */
describe('server packages', () => {
  it('do not install jsdom', () => {
    const lock = JSON.parse(readFileSync(path.resolve(__dirname, '../../package-lock.json'), 'utf8')) as {
      packages: Record<string, LockEntry>
    }
    const shipped = Object.entries(lock.packages)
      .filter(([name, entry]) => /(^|\/)jsdom$/.test(name) && !entry.dev && !entry.devOptional)
      .map(([name]) => name)
    expect(shipped).toEqual([])
  })
})
