import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommsDb, type Row } from './helpers/comms-db-fake'

const h = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => h.db }))

import { loadEmailBudget, sendsLeftOn } from '@/lib/admin/email-budget'
import { sampleVariablesFor } from '@/lib/admin/template-variables'
import { renderEmailTemplate } from '@/emails'

const NOW = new Date('2026-12-25T06:00:00.000Z')
let db: CommsDb
let id = 0
const sent = (template_key: string, delivered_at: string, over: Row = {}): Row => ({
  id: String(++id).padStart(4, '0'),
  template_key,
  priority: 5,
  broadcast_id: null,
  status: 'delivered',
  delivered_at,
  ...over,
})

beforeEach(() => {
  db = new CommsDb({
    email_provider_quota: [
      { provider: 'brevo', quota_day: '2026-12-24', sent_count: 290 },
      { provider: 'resend', quota_day: '2026-12-24', sent_count: 98 },
      { provider: 'brevo', quota_day: '2026-12-25', sent_count: 3 },
      { provider: 'resend', quota_day: '2026-12-02', sent_count: 40 },
      { provider: 'resend', quota_day: '2026-11-30', sent_count: 77 },
    ],
    email_queue: [
      sent('achievement.badge_earned', '2026-12-25T01:00:00Z'),
      sent('auth.welcome', '2026-12-25T02:00:00Z', { broadcast_id: 'b1' }),
      sent('auth.welcome', '2026-12-25T03:00:00Z'),
      sent('learning.weekly_recap', '2026-12-24T03:00:00Z'),
    ],
  })
  h.db = db
})

describe('the daily email allowance', () => {
  it('splits today into regular and account emails and counts the month on Resend', async () => {
    const budget = await loadEmailBudget(2, NOW)
    expect(budget).toMatchObject({ regularPerDay: 350, reserve: 50, perDay: 400, resendThisMonth: 138 })
    expect(budget.days).toEqual([
      { date: '2026-12-24', regular: 1, important: 387, room: 12, isLow: true },
      { date: '2026-12-25', regular: 1, important: 2, room: 397, isLow: false },
    ])
  })

  it('counts nothing left on a service that ran out of credit', () => {
    const row = { quota_day: '2026-12-25', sent_count: 60, exhausted_at: null }
    const brevo = { ...row, provider: 'brevo' }
    const resend = { ...row, provider: 'resend' }
    expect(sendsLeftOn([brevo, resend], '2026-12-25')).toBe(280)
    expect(sendsLeftOn([{ ...brevo, exhausted_at: '2026-12-25T04:00:00Z' }, resend], '2026-12-25')).toBe(40)
  })

  it('throws instead of showing a zero', async () => {
    db.fail('email_provider_quota')
    await expect(loadEmailBudget(1, NOW)).rejects.toThrow()
  })
})

describe('sample data for a preview', () => {
  it('gives every come-back email its own text', async () => {
    const texts = await Promise.all(
      ['lifecycle.d1_never_started', 'lifecycle.d3_never_started', 'lifecycle.d7_never_started', 'lifecycle.d14_never_started', 'lifecycle.d30_never_started', 'lifecycle.streak_at_risk', 'lifecycle.streak_broken'].map(
        async (key) => (await renderEmailTemplate(key, sampleVariablesFor(key))).text
      )
    )
    expect(new Set(texts).size).toBe(texts.length)
  })
})
