import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { globalFeatureFlagService } from '../notifications/feature-flags/service'
import { sendEmail } from '../email'

afterEach(() => vi.restoreAllMocks())

describe('direct email and the EMAIL_ENABLED switch', () => {
  it('reads the saved switch, so a server that has just started also stops', async () => {
    // What a fresh server sees: the saved value is off, the in-memory default is still on.
    vi.spyOn(globalFeatureFlagService, 'isEnabled').mockReturnValue(true)
    vi.spyOn(globalFeatureFlagService, 'isEnabledAsync').mockResolvedValue(false)

    const result = await sendEmail({ to: 'learner@example.com', subject: 'Test', html: '<p>Hi</p>', text: 'Hi' })

    expect(result).toMatchObject({ success: false, statusCode: 503 })
  })
})

describe('sync from the web repo', () => {
  it('never overwrites the admin reset, which clears more than the learner one', () => {
    const script = readFileSync(join(process.cwd(), 'scripts/sync-from-web.mjs'), 'utf8')
    const list = script.slice(script.indexOf('export const PROTECTED'), script.indexOf(']', script.indexOf('export const PROTECTED')))
    expect(list).toContain("'lib/settings/settings-service.ts'")
  })
})
