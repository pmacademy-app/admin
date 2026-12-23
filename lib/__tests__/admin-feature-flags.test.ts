import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

/**
 * SYS-5 / SYS-6: a flag change re-wrote the whole stored row from this server's memory. When the
 * read before it failed, that memory held the built-in values, and one click could undo every
 * live flag. A failed save was also reported as saved, and "last changed" was the page load time.
 */

const { state, logAdminAction } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  logAdminAction: vi.fn(async (...args: unknown[]) => args.length > 0),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction,
}))
vi.mock('@/lib/monitoring/logger', () => ({ logErrorReport: vi.fn(async () => 'err-1') }))

import { GET, PATCH } from '@/app/api/admin/feature-flags/route'
import { setFeatureFlag } from '@/lib/admin/feature-flags'
import { FeatureFlagService } from '@/lib/notifications/feature-flags/service'

const SAVED_AT = '2026-12-20T10:00:00.000Z'
/** Live values that differ from the built-in ones, plus keys this console does not know. */
const LIVE = {
  EMAIL_ENABLED: true,
  MARKETING_EMAILS_ENABLED: true,
  PRODUCT_HUNT_BANNER_ENABLED: false,
  RECUT_EXPERIMENT_ENABLED: 'true',
  FUTURE_FLAG: { percent: 20 },
}

const row = () => state.db.tables.system_settings[0] as { value: Record<string, unknown>; updated_at: string }

interface Flag {
  key: string
  enabled: boolean
  description: string
  hasEffect: boolean
  updatedAt: string | null
}

async function patch(body: unknown) {
  const response = await PATCH(
    new Request('http://localhost:3000/api/admin/feature-flags', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({}) }
  )
  return { status: response.status, body: (await response.json()) as { success: boolean; error?: string; code?: string; flag?: Flag } }
}

async function list() {
  const response = await GET(new Request('http://localhost:3000/api/admin/feature-flags') as never, {
    params: Promise.resolve({}),
  })
  return { status: response.status, body: (await response.json()) as { success: boolean; flags?: Flag[] } }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  state.db = new CappedDb({
    system_settings: [{ key: 'feature_flags', value: { ...LIVE }, updated_at: SAVED_AT }],
    admin_audit_logs: [],
  })
})

describe('changing a flag', () => {
  it('writes the one key and leaves every other stored value exactly as it was', async () => {
    const result = await patch({ key: 'EMAIL_ENABLED', enabled: false })

    expect(result).toMatchObject({ status: 200, body: { success: true, flag: { key: 'EMAIL_ENABLED', enabled: false } } })
    expect(row().value).toEqual({ ...LIVE, EMAIL_ENABLED: false })
    expect(result.body.flag?.updatedAt).toBe(row().updated_at)
    expect(logAdminAction).toHaveBeenCalledWith('admin-1', 'admin@example.com', 'disable_feature_flag', 'feature_flag', 'EMAIL_ENABLED')
  })

  it('changes nothing and says so when the current flags cannot be read', async () => {
    state.db.failing.set('system_settings', { message: 'timeout' })
    const result = await patch({ key: 'EMAIL_ENABLED', enabled: false })
    state.db.failing.clear()

    expect(result.status).toBe(500)
    expect(result.body.success).toBe(false)
    expect(row().value).toEqual(LIVE)
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it('reports a save the database refused', async () => {
    const from = state.db.from.bind(state.db)
    vi.spyOn(state.db, 'from').mockImplementation((table: string) => {
      const query = from(table)
      const refused = { data: null, error: { message: 'permission denied' }, count: null }
      vi.spyOn(query, 'update').mockReturnValue({
        eq: () => ({ eq: () => ({ select: async () => refused }) }),
      } as never)
      return query
    })

    expect((await patch({ key: 'EMAIL_ENABLED', enabled: false })).status).toBe(500)
    expect(row().value).toEqual(LIVE)
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it('keeps both changes when two admins switch different flags at once', async () => {
    await Promise.all([setFeatureFlag('EMAIL_ENABLED', false), setFeatureFlag('QUEUE_PROCESSING_ENABLED', false)])
    expect(row().value).toEqual({ ...LIVE, EMAIL_ENABLED: false, QUEUE_PROCESSING_ENABLED: false })
  })

  it('creates the row on the first change', async () => {
    state.db.tables.system_settings = []
    expect((await patch({ key: 'EMAIL_ENABLED', enabled: false })).status).toBe(200)
    expect(row().value).toEqual({ EMAIL_ENABLED: false })
  })

  it('accepts only flags that exist', async () => {
    for (const body of [{ key: 'FUTURE_FLAG', enabled: true }, { key: 'EMAIL_ENABLED', enabled: 'no' }, { enabled: true }]) {
      expect((await patch(body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(row().value).toEqual(LIVE)
  })
})

describe('listing the flags', () => {
  it('shows the live value, a description and whether the flag does anything', async () => {
    const { body } = await list()
    const byKey = Object.fromEntries((body.flags ?? []).map((flag) => [flag.key, flag]))

    expect(byKey.PRODUCT_HUNT_BANNER_ENABLED.enabled).toBe(false)
    expect(byKey.QUEUE_PROCESSING_ENABLED.enabled).toBe(true)
    expect((body.flags ?? []).filter((flag) => !flag.hasEffect).map((flag) => flag.key).sort()).toEqual([
      'MARKETING_EMAILS_ENABLED',
      'SCHEDULER_ENABLED',
      'WEEKLY_RECAP_ENABLED',
    ])
    expect((body.flags ?? []).every((flag) => flag.description.length > 20)).toBe(true)
  })

  it('reads every flag exactly as the sites do', async () => {
    const { body } = await list()
    const service = new FeatureFlagService()
    await service.ensureHydrated(true)
    for (const flag of body.flags ?? []) expect(flag.enabled, flag.key).toBe(service.isEnabled(flag.key))
  })

  it('dates each flag by its own last change, or not at all', async () => {
    const change = (id: string, target_id: string, created_at: string): FakeRow => ({
      id,
      action: 'enable_feature_flag',
      target_id,
      created_at,
    })
    state.db.tables.admin_audit_logs = [
      change('1', 'EMAIL_ENABLED', '2026-11-01T00:00:00.000Z'),
      change('2', 'EMAIL_ENABLED', '2026-12-01T00:00:00.000Z'),
    ]
    const { body } = await list()
    const dates = Object.fromEntries((body.flags ?? []).map((flag) => [flag.key, flag.updatedAt]))
    expect(dates.EMAIL_ENABLED).toBe('2026-12-01T00:00:00.000Z')
    expect(dates.QUEUE_PROCESSING_ENABLED).toBeNull()
  })

  it('is an error, not a list of built-in values, when the flags cannot be read', async () => {
    state.db.failing.set('system_settings', { message: 'timeout' })
    const { status, body } = await list()
    expect(status).toBe(500)
    expect(body.flags).toBeUndefined()
  })
})
