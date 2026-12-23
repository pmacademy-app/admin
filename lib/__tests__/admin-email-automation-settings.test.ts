/** Email automation settings: a failed read must never switch something back on or look like "all fine". */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb } from './helpers/comms-db-fake'

const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))

const { AUTOMATION_METADATA, EmailAutomationsService } = await import('@/lib/notifications/automations/service')

let db: CommsDb
const stored = (key: string) => db.tables.system_settings.find((row) => row.key === key)?.value as Record<string, unknown>

beforeEach(() => {
  vi.unstubAllEnvs()
  vi.stubEnv('RESEND_API_KEY', '')
  db = new CommsDb({
    system_settings: [
      { key: 'email_global_pause', value: { enabled: true } },
      { key: 'email_automations', value: { 'auth.welcome': false, 'learner.only_key': false } },
      { key: 'email_digest_schedules', value: { weeklyRecap: { enabled: false, dayOfWeek: 2, hourUtc: 5, lastRunAt: '2026-12-01T00:00:00Z' } } },
    ],
  })
  state.db = db
})

describe('switching one automation', () => {
  it('keeps every other stored switch, including ones this app does not list', async () => {
    const result = await EmailAutomationsService.updateSetting('toggle', { automationKey: 'learning.weekly_recap', enabled: false })
    expect(result).toEqual({ success: true })
    expect(stored('email_automations')).toMatchObject({
      'auth.welcome': false,
      'learner.only_key': false,
      'learning.weekly_recap': false,
    })
  })

  it('changes nothing when the current switches cannot be read', async () => {
    db.fail('system_settings', 'select')
    const result = await EmailAutomationsService.updateSetting('toggle', { automationKey: 'learning.weekly_recap', enabled: true })
    expect(result.success).toBe(false)
    expect(result.error).toContain('nothing was changed')
    expect(stored('email_automations')['auth.welcome']).toBe(false)
  })

  it('refuses a key it does not know and a missing on or off value', async () => {
    expect((await EmailAutomationsService.updateSetting('toggle', { automationKey: 'made.up' as never, enabled: true })).success).toBe(false)
    expect((await EmailAutomationsService.updateSetting('global_pause', {})).success).toBe(false)
    expect(stored('email_global_pause')).toEqual({ enabled: true })
  })

  it('can still pause all email while the settings cannot be read', async () => {
    db.fail('system_settings', 'select')
    expect(await EmailAutomationsService.updateSetting('global_pause', { enabled: true })).toEqual({ success: true })
  })

  it('refuses a daily limit out of range instead of quietly changing it', async () => {
    const result = await EmailAutomationsService.updateSetting('daily_limit', { limit: 99_999 })
    expect(result.success).toBe(false)
    expect(stored('email_daily_send_limit')).toBeUndefined()
  })
})

describe('digest schedules', () => {
  it('merges a change into the stored schedule', async () => {
    expect(await EmailAutomationsService.updateDigestSchedule({ dailyReminder: { hourUtc: 9 } })).toEqual({ success: true })
    expect(stored('email_digest_schedules')).toMatchObject({
      weeklyRecap: { enabled: false, dayOfWeek: 2, hourUtc: 5, lastRunAt: '2026-12-01T00:00:00Z' },
      dailyReminder: { hourUtc: 9 },
    })
  })

  it('changes nothing when the current schedule cannot be read', async () => {
    db.fail('system_settings', 'select')
    expect((await EmailAutomationsService.updateDigestSchedule({ weeklyRecap: { hourUtc: 9 } })).success).toBe(false)
    expect(stored('email_digest_schedules')).toMatchObject({ weeklyRecap: { enabled: false, hourUtc: 5 } })
  })
})

describe('reading the settings', () => {
  it('says so when they could not be read', async () => {
    expect((await EmailAutomationsService.getState()).settingsFailed).toBeUndefined()
    db.fail('system_settings', 'select')
    expect((await EmailAutomationsService.getState()).settingsFailed).toBe(true)
  })

  it('never answers "not paused" or "switched on" from a failed read', async () => {
    db.fail('system_settings', 'select')
    await expect(EmailAutomationsService.isGlobalPauseActive()).rejects.toThrow('could not be read')
    await expect(EmailAutomationsService.isAutomationEnabled('auth.welcome')).rejects.toThrow('could not be read')
  })

  it('checks a switch without calling the email provider', async () => {
    vi.stubEnv('RESEND_API_KEY', 'test-key')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in tests'))
    expect(await EmailAutomationsService.isAutomationEnabled('auth.welcome')).toBe(false)
    expect(await EmailAutomationsService.isGlobalPauseActive()).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockRestore()
  })

  it('knows the D+3 email the learner site sends', () => {
    expect(AUTOMATION_METADATA.map((item) => item.key)).toContain('lifecycle.d3_never_started')
  })
})
