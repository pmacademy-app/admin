import { CommsDb } from './helpers/comms-db-fake'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

import * as supabaseModule from '@/lib/supabase'
import {
  AUTOMATION_METADATA,
  DEFAULT_AUTOMATION_TOGGLES,
  EmailAutomationsService,
} from '../notifications/automations/service'
import { CommunicationsService } from '../admin/communications-service'

const LIFECYCLE_KEYS = [
  'lifecycle.d1_never_started',
  'lifecycle.d3_started_not_finished',
  'lifecycle.streak_broken',
] as const

/** Permissive chainable mock; every query resolves to the same result. */
function makeChain(result: unknown) {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'like', 'order', 'range', 'limit', 'gte', 'lt', 'lte', 'not', 'or', 'single', 'maybeSingle']) {
    chain[m] = () => chain
  }
  chain.then = (resolve: (v: unknown) => unknown) => resolve(result)
  return chain
}

describe('Phase 1 Admin Panel — lifecycle automation controls', () => {
  it('AUTOMATION_METADATA exposes the three lifecycle sequences as non-critical, non-deferred toggles', () => {
    for (const key of LIFECYCLE_KEYS) {
      const meta = AUTOMATION_METADATA.find((a) => a.key === key)
      expect(meta, `metadata for ${key}`).toBeDefined()
      expect(meta!.isCritical).toBe(false)
      expect(meta!.isDeferred).toBeFalsy()
      expect(meta!.category).toBe('Scheduled')
      // Enabled by default so the sequences actually run once shipped.
      expect(DEFAULT_AUTOMATION_TOGGLES[key]).toBe(true)
    }
  })

  describe('EmailAutomationsService.getState / updateSetting', () => {
    const upserts: Array<Record<string, unknown>> = []

    beforeEach(() => {
      upserts.length = 0
      process.env.RESEND_API_KEY = '' // skip the outbound Resend usage fetch
      const mock = {
        from: (table: string) => {
          if (table === 'system_settings') {
            return {
              select: () => ({ in: async () => ({ data: [], error: null }) }),
              upsert: async (payload: Record<string, unknown>) => {
                upserts.push(payload)
                return { error: null }
              },
            }
          }
          return { select: () => ({ in: async () => ({ data: [], error: null }) }) }
        },
      }
      vi.spyOn(supabaseModule, 'createServiceRoleClient').mockReturnValue(mock as never)
    })

    afterEach(() => vi.restoreAllMocks())

    it('surfaces the lifecycle automations as enabled + toggleable in getState()', async () => {
      const state = await EmailAutomationsService.getState()
      for (const key of LIFECYCLE_KEYS) {
        const automation = state.automations.find((a) => a.key === key)
        expect(automation, `state automation ${key}`).toBeDefined()
        expect(automation!.isCritical).toBe(false)
        expect(automation!.enabled).toBe(true)
      }
    })

    it('toggling a lifecycle automation persists the change through the existing mechanism', async () => {
      const result = await EmailAutomationsService.updateSetting('toggle', {
        automationKey: 'lifecycle.d1_never_started',
        enabled: false,
      })
      expect(result.success).toBe(true)

      const automationUpsert = upserts.find((u) => u.key === 'email_automations')
      expect(automationUpsert).toBeDefined()
      const toggles = automationUpsert!.value as Record<string, boolean>
      // The toggled sequence is now off; the others remain at their default (on).
      expect(toggles['lifecycle.d1_never_started']).toBe(false)
      expect(toggles['lifecycle.d3_started_not_finished']).toBe(true)
      expect(toggles['lifecycle.streak_broken']).toBe(true)
    })
  })
})

describe('Phase 1 Admin Panel — lifecycle metrics data sources', () => {
  afterEach(() => vi.restoreAllMocks())

  it('lists every lifecycle email and any other that went out, from the last 30 days', async () => {
    const now = new Date().toISOString()
    const email = (template_key: string, status: string, id: number) => ({
      id: String(id), user_id: 'u', to_email: 'a@example.com', template_key, status, delivered_at: now, failed_at: now,
    })
    const db = new CommsDb({
      email_queue: [
        email('lifecycle.d1_never_started', 'delivered', 1),
        email('lifecycle.d1_never_started', 'dead_letter', 2),
        email('lifecycle.d1_never_started', 'pending', 3),
        email('learning.daily_reminder', 'delivered', 4),
      ],
    })
    db.fail('email_visits', 'select', { code: 'PGRST205', message: 'Could not find the table' })
    vi.spyOn(supabaseModule, 'createServiceRoleClient').mockReturnValue(db as never)

    const metrics = await CommunicationsService.getLifecycleMetrics()
    const lifecycle = AUTOMATION_METADATA.filter((a) => a.key.startsWith('lifecycle.')).map((a) => a.key)
    expect(metrics.sequences.map((s) => s.key)).toEqual([...lifecycle, 'learning.daily_reminder'])
    const byKey = new Map(metrics.sequences.map((s) => [s.key, s]))
    expect(byKey.get('lifecycle.d1_never_started')).toMatchObject({ delivered: 1, failed: 1, clicked: null })
    expect(byKey.get('lifecycle.streak_broken')).toMatchObject({ delivered: 0, failed: 0, clicked: null })
  })

  it('flags nudgesFailed only when the nudge readout falls back to zeros', async () => {
    const chainResolving = (result: unknown) => {
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'in', 'order', 'range']) chain[m] = () => chain
      chain.then = (resolve: (v: unknown) => unknown) => resolve(result)
      return chain
    }

    vi.spyOn(supabaseModule, 'createServiceRoleClient').mockReturnValue({
      from: () => chainResolving({ data: [], count: 0, error: null }),
    } as never)
    const healthy = await CommunicationsService.getLifecycleMetrics()
    expect(healthy.nudgesFailed).toBe(false)

    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(supabaseModule, 'createServiceRoleClient').mockReturnValue({
      from: () => chainResolving({ data: null, count: null, error: { message: 'notification_events unavailable' } }),
    } as never)
    const degraded = await CommunicationsService.getLifecycleMetrics()
    expect(degraded.nudgesFailed).toBe(true)
    expect(degraded.nudges.every((n) => n.sent === 0 && n.reminded === 0)).toBe(true)
  })
})

describe('Phase 1 Admin Panel — global pause visibility on the communications overview', () => {
  afterEach(() => vi.restoreAllMocks())

  it('surfaces globalPause=true when the master switch is paused', async () => {
    vi.spyOn(supabaseModule, 'createServiceRoleClient').mockReturnValue({
      from: () => makeChain({ count: 0, data: [], error: null }),
    } as never)
    vi.spyOn(EmailAutomationsService, 'isGlobalPauseActive').mockResolvedValue(true)

    const overview = await CommunicationsService.getCommunicationsOverview()
    expect(overview.globalPause).toBe(true)
  })

  it('surfaces globalPause=false when delivery is active', async () => {
    vi.spyOn(supabaseModule, 'createServiceRoleClient').mockReturnValue({
      from: () => makeChain({ count: 0, data: [], error: null }),
    } as never)
    vi.spyOn(EmailAutomationsService, 'isGlobalPauseActive').mockResolvedValue(false)

    const overview = await CommunicationsService.getCommunicationsOverview()
    expect(overview.globalPause).toBe(false)
  })
})

describe('Phase 1 Admin Panel — authorization is preserved for the new surfaces', () => {
  const repoFile = (rel: string) => readFileSync(path.resolve(import.meta.dirname, rel), 'utf8')

  it('the automations toggle API (used by lifecycle controls) is admin-only on GET and POST', () => {
    const src = repoFile('../../app/api/admin/emails/automations/route.ts')
    const adminGuards = src.match(/actor:\s*\{\s*allow:\s*\['admin'\]\s*\}/g) || []
    expect(adminGuards.length).toBeGreaterThanOrEqual(2)
  })
})
