/** The growth and email alerts in the panel's attention lists. */
import { describe, expect, it, vi } from 'vitest'
import { CommsDb, type Row } from './helpers/comms-db-fake'

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/admin/bounded-cache', () => ({ cacheWithMaxAge: (read: unknown) => read }))

import { buildAttentionItems, buildNavBadges, loadOpsSignals } from '@/lib/admin/ops-signals'

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
const rows = (count: number, row: Row) => Array.from({ length: count }, (_, i) => ({ id: String(i), ...row }))
/** `total` emails today: Brevo's 300 first, the rest through Resend. */
const quota = (total: number, day = 0) => [
  { provider: 'brevo', quota_day: ago(day).slice(0, 10), sent_count: Math.min(300, total) },
  { provider: 'resend', quota_day: ago(day).slice(0, 10), sent_count: Math.max(0, total - 300) },
]
const tables = (over: Record<string, Row[]> = {}) => ({
  users: [{ id: 'u', created_at: ago(1) }],
  email_provider_quota: quota(0),
  ...over,
})
const alertsFor = async (db: CommsDb) => {
  h.db = db
  return (await loadOpsSignals()).alerts.map((alert) => alert.key)
}

describe('growth and email alerts', () => {
  it('raises nothing on healthy numbers', async () => {
    expect(await alertsFor(new CommsDb(tables()))).toEqual([])
  })

  it('raises each one at its edge, without a count and without a badge', async () => {
    const db = new CommsDb(
      tables({
        users: [{ id: 'u', created_at: ago(4) }],
        user_lesson_progress: [...rows(4, { status: 'completed', completed_at: ago(1) }), ...rows(10, { status: 'completed', completed_at: ago(10) })],
        email_suppressions: rows(5, { reason: 'user_unsubscribe', suppressed_at: ago(1) }),
        email_provider_quota: quota(386),
      })
    )
    expect(await alertsFor(db)).toEqual(['noSignups', 'lessonsDown', 'optOutsUp', 'lowReserve'])
    const signals = await loadOpsSignals()
    const alerts = buildAttentionItems(signals).filter((item) => item.id.startsWith('alert-'))
    expect(alerts.map((item) => [item.count, item.href])).toEqual([
      [null, '/admin/analytics?tab=growth'],
      [null, '/admin/analytics?tab=learning'],
      [null, '/admin/communications?tab=automations'],
      [null, '/admin/communications'],
    ])
    expect(buildNavBadges(signals)['/admin/communications']).toBe(0)
    expect(buildAttentionItems(signals, ['failedEmails']).map((item) => item.id)).toEqual(['alert-optOutsUp', 'alert-lowReserve', 'failed-emails'])
  })

  it('still warns about yesterday when today has only begun', async () => {
    expect(await alertsFor(new CommsDb(tables({ email_provider_quota: quota(386, 1) })))).toEqual(['lowReserve'])
  })

  it('leaves 15 free sends alone', async () => {
    expect(await alertsFor(new CommsDb(tables({ email_provider_quota: quota(385) })))).toEqual([])
  })

  it('says partial, not alert, when a number cannot be read', async () => {
    const db = new CommsDb(tables())
    db.fail('email_provider_quota')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await alertsFor(db)).toEqual([])
    expect((await loadOpsSignals()).partial).toBe(true)
  })
})
