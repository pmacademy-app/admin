import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb } from './helpers/capped-db-fake'

/**
 * SYS-14, SYS-15, SYS-16: the settings API stored any JSON it was sent, its audit row did not say
 * what changed, and the learner site was told to refresh without anyone checking that it did.
 */

const { state, logAdminAction, revalidateLearner } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  logAdminAction: vi.fn(async (...args: unknown[]) => args.length > 0),
  revalidateLearner: vi.fn(async (): Promise<string> => 'sent'),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction,
}))
vi.mock('@/lib/learner-revalidate', () => ({ revalidateLearner }))

import { GET, PATCH } from '@/app/api/admin/settings/route'

interface Body {
  success: boolean
  error?: string
  data?: Record<string, unknown>
  changed?: string[]
  learnerCachePurged?: boolean
  unusedKeys?: string[]
}

async function send(handler: typeof GET, method: string, section: string, body?: unknown) {
  const response = await handler(
    new Request(`http://localhost:3000/api/admin/settings?section=${section}`, {
      method,
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }) as never,
    { params: Promise.resolve({}) }
  )
  return { status: response.status, body: (await response.json()) as Body }
}
const load = (section: string) => send(GET, 'GET', section)
const save = (section: string, body: unknown) => send(PATCH as typeof GET, 'PATCH', section, body)

const stored = (key: string) => state.db.tables.system_settings.find((row) => row.key === key)?.value

beforeEach(() => {
  vi.clearAllMocks()
  // The settings service saves with upsert, which the fake database does not have.
  state.db = new CappedDb({ system_settings: [{ key: 'none', value: {}, updated_at: '2026-12-01T00:00:00Z' }] })
  const from = state.db.from.bind(state.db)
  vi.spyOn(state.db, 'from').mockImplementation((table: string) =>
    Object.assign(from(table), {
      upsert: async (row: { key: string }) => {
        const rows = state.db.tables[table]
        const index = rows.findIndex((existing) => existing.key === row.key)
        if (index === -1) rows.push(row)
        else rows[index] = { ...rows[index], ...row }
        return { error: null }
      },
    })
  )
})

describe('saving settings', () => {
  it('saves a form sent back whole, and records only what changed', async () => {
    const form = (await load('product')).body.data
    const result = await save('product', { ...form, maintenanceMode: true })

    expect(result).toMatchObject({ status: 200, body: { success: true, changed: ['maintenanceMode'], learnerCachePurged: true } })
    expect(stored('product_settings')).toMatchObject({ maintenanceMode: true, allowSignups: true })
    expect(logAdminAction).toHaveBeenCalledWith('admin-1', 'admin@example.com', 'update_product_settings', 'settings', 'product', {
      changes: { maintenanceMode: { from: false, to: true } },
    })
  })

  it.each([
    ['product', { maintenanceMode: 'yes' }, 'Maintenance mode must be on or off.'],
    ['product', { isAdmin: true }, 'Unknown setting: isAdmin.'],
    ['learning', { xpPerFlashcardReview: 101 }, 'XP per flashcard review must be a whole number from 1 to 100.'],
    ['learning', { xpQuizPerfectBonus: 2.5 }, 'Perfect quiz bonus must be a whole number from 0 to 1000.'],
    ['email', { dailySendLimit: 5000 }, 'Daily send limit must be a whole number from 10 to 1000.'],
    ['email', { retryDelayMinutes: 0 }, 'Retry delay must be a whole number from 1 to 1440.'],
    ['onboarding', { fieldOptions: { goal: [{ id: 'a', label: 'A', enabled: false }] } }, 'Keep at least one goal option on.'],
    ['product', ['maintenanceMode'], 'Send the settings to change as an object.'],
  ])('refuses a bad value in %s: %j', async (section, body, message) => {
    const result = await save(section, body)
    expect(result.status).toBe(400)
    expect(result.body.error).toBe(message)
    expect(state.db.tables.system_settings).toHaveLength(1)
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it('is not blocked by an old stored value or key the rules would refuse today', async () => {
    state.db.tables.system_settings.push({
      key: 'onboarding_settings',
      value: { enabled: true, steps: ['welcome'], fieldOptions: { goal: [{ id: 'a', label: 'A' }], topics: [] } },
      updated_at: '2026-12-01T00:00:00Z',
    })
    const form = (await load('onboarding')).body.data
    const result = await save('onboarding', { ...form, enabled: false })

    expect(result).toMatchObject({ status: 200, body: { changed: ['enabled'] } })
    expect(stored('onboarding_settings')).toMatchObject({ enabled: false, steps: ['welcome'] })
  })

  it('still lets the XP form put its values in charge of live XP', async () => {
    const form = (await load('learning')).body.data
    const result = await save('learning', { ...form, xpPerLessonComplete: 30 })

    expect(result.body.changed).toEqual(['xpPerLessonComplete'])
    expect(stored('learning_settings')).toMatchObject({ xpPerLessonComplete: 30, xpSettingsVersion: 2 })
  })

  it('says when the learner site did not confirm the refresh', async () => {
    revalidateLearner.mockResolvedValueOnce('failed')
    expect((await save('product', { maintenanceMode: true })).body).toMatchObject({ success: true, learnerCachePurged: false })
  })

  it('refreshes the learner site once, after everything is stored', async () => {
    let limitAtPurge: unknown = null
    revalidateLearner.mockImplementationOnce(async () => {
      limitAtPurge = stored('email_daily_send_limit')
      return 'sent'
    })
    await save('email', { dailySendLimit: 200 })
    expect(limitAtPurge).toEqual({ limit: 200 })
    expect(revalidateLearner).toHaveBeenCalledTimes(1)
  })

  it('refuses when the current settings cannot be read', async () => {
    state.db.failing.set('system_settings', { message: 'timeout' })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const result = await save('product', { maintenanceMode: true })
    expect(result.status).toBe(500)
    expect(result.body.error).toContain('nothing was changed')
    expect(revalidateLearner).not.toHaveBeenCalled()
  })

  it('does not know other sections', async () => {
    expect((await save('billing', {})).status).toBe(400)
    expect((await save('feature-flags', {})).status).toBe(400)
  })
})

describe('reading settings', () => {
  it('keeps email verification off unless an admin switched it on', async () => {
    expect((await load('product')).body.data?.requireEmailVerification).toBe(false)
  })

  it('shows the daily limit the queue really enforces when none was ever saved', async () => {
    expect((await load('email')).body.data?.dailySendLimit).toBe(100)
  })

  it('names the settings that change nothing', async () => {
    const { body } = await load('learning')
    expect(body.unusedKeys).toContain('quizPassThreshold')
    expect(body.unusedKeys).not.toContain('xpPerLessonComplete')
    for (const key of body.unusedKeys ?? []) expect(Object.keys(body.data ?? {})).toContain(key)
  })
})
