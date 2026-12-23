import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb } from './helpers/capped-db-fake'

/**
 * SYS-14, SYS-15, SYS-16: the settings API stored any JSON it was sent, its audit row did not say
 * what changed, and the learner site was told to refresh without anyone checking that it did.
 * It also wrote a whole form over whatever was stored, which undid what another admin had saved
 * since the form was loaded.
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
import { SETTING_RANGES, parseSettingsChange, type EditableSettingsSection } from '@/lib/admin/settings-schema'

interface Body {
  success: boolean
  error?: string
  code?: string
  data?: Record<string, unknown>
  updatedAt?: string | null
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

const rowOf = (key: string) => state.db.tables.system_settings.find((row) => row.key === key)
const stored = (key: string) => rowOf(key)?.value

/** Runs right before a stored row is updated, after it was read. */
const beforeUpdate = vi.fn()

/** What another admin does in the meantime. */
let version = 0
function savedByOther(key: string, value: Record<string, unknown>) {
  version += 1
  const updated_at = new Date(Date.parse('2026-12-02T00:00:00Z') + version * 1000).toISOString()
  const row = rowOf(key)
  if (row) Object.assign(row, { value, updated_at })
  else state.db.tables.system_settings.push({ key, value, updated_at })
}

beforeEach(() => {
  vi.clearAllMocks()
  beforeUpdate.mockReset()
  // The fake database has no upsert, and does not know that a key can only exist once.
  state.db = new CappedDb({ system_settings: [{ key: 'none', value: {}, updated_at: '2026-12-01T00:00:00Z' }] })
  const from = state.db.from.bind(state.db)
  vi.spyOn(state.db, 'from').mockImplementation((table: string) => {
    const query = from(table)
    const update = query.update.bind(query)
    return Object.assign(query, {
      update: (payload: unknown) => {
        beforeUpdate()
        return update(payload)
      },
      upsert: async (row: { key: string }) => {
        if (rowOf(row.key)) Object.assign(rowOf(row.key)!, row)
        else state.db.tables[table].push(row)
        return { error: null }
      },
      insert: (row: { key: string }) => ({
        select: async () => {
          if (rowOf(row.key)) return { data: null, error: { code: '23505', message: 'duplicate key value' } }
          state.db.tables[table].push(row)
          return { data: [row], error: null }
        },
      }),
    })
  })
})

describe('setting ranges', () => {
  const sectionOf = (key: string) =>
    (['product', 'learning', 'email', 'notifications'] as EditableSettingsSection[]).find((section) => {
      const parsed = parseSettingsChange(section, { [key]: Number.NaN }, {})
      return !parsed.ok && !parsed.error.startsWith('Unknown setting')
    })

  it.each(Object.entries(SETTING_RANGES))('%s takes both ends of its range and nothing outside', (key, { min, max }) => {
    const section = sectionOf(key)!
    const accepts = (value: number) => parseSettingsChange(section, { [key]: value }, {}).ok
    expect([min, max].map(accepts)).toEqual([true, true])
    expect([min - 1, max + 1].map(accepts)).toEqual([false, false])
  })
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

describe('two admins on the settings page', () => {
  it('leaves what another admin saved since the form was loaded', async () => {
    savedByOther('product_settings', { maintenanceMode: false, allowSignups: true })
    const form = (await load('product')).body.data
    savedByOther('product_settings', { maintenanceMode: true, allowSignups: true })

    const result = await save('product', { ...form, allowSignups: false, baseline: form })

    expect(result).toMatchObject({ status: 200, body: { changed: ['allowSignups'], data: { maintenanceMode: true, allowSignups: false } } })
    expect(stored('product_settings')).toMatchObject({ maintenanceMode: true, allowSignups: false })
    expect(stored('product_settings')).not.toHaveProperty('baseline')
    expect(logAdminAction.mock.calls[0][5]).toEqual({ changes: { allowSignups: { from: true, to: false } } })
  })

  it('does not overwrite the same setting when both changed it', async () => {
    savedByOther('learning_settings', { xpPerLessonComplete: 10, xpSettingsVersion: 2 })
    const form = (await load('learning')).body.data
    savedByOther('learning_settings', { xpPerLessonComplete: 30, xpSettingsVersion: 2 })

    const result = await save('learning', { ...form, xpPerLessonComplete: 25, baseline: form })

    expect(result).toMatchObject({ status: 409, body: { success: false, code: 'CONFLICT' } })
    expect(result.body.error).toContain('were not saved')
    expect(stored('learning_settings')).toMatchObject({ xpPerLessonComplete: 30 })
    expect(logAdminAction).not.toHaveBeenCalled()
    expect(revalidateLearner).not.toHaveBeenCalled()
  })

  it('accepts a change both of them made', async () => {
    savedByOther('product_settings', { maintenanceMode: false })
    const form = (await load('product')).body.data
    savedByOther('product_settings', { maintenanceMode: true })
    const result = await save('product', { ...form, maintenanceMode: true, baseline: form })
    expect(result).toMatchObject({ status: 200, body: { changed: [] } })
  })

  it('does not take a different key order for a change', async () => {
    savedByOther('onboarding_settings', { enabled: true, fieldOptions: { goal: [{ id: 'a', label: 'A', enabled: true }] } })
    const form = (await load('onboarding')).body.data
    const baseline = { ...form, fieldOptions: { ...(form?.fieldOptions as object), goal: [{ enabled: true, label: 'A', id: 'a' }] } }
    const fieldOptions = { ...(form?.fieldOptions as object), goal: [{ id: 'a', label: 'B', enabled: true }] }

    const result = await save('onboarding', { ...form, fieldOptions, baseline })

    expect(result).toMatchObject({ status: 200, body: { changed: ['fieldOptions'] } })
  })

  it('leaves the daily limit that was changed on the email page', async () => {
    const form = (await load('email')).body.data
    savedByOther('email_daily_send_limit', { limit: 300 })

    const result = await save('email', { ...form, retryDelayMinutes: 45, baseline: form })

    expect(result).toMatchObject({ status: 200, body: { changed: ['retryDelayMinutes'], data: { dailySendLimit: 300 } } })
    expect(stored('email_daily_send_limit')).toEqual({ limit: 300 })
  })

  it('hands out the version of a section, and refuses a save that names an older one', async () => {
    expect((await load('product')).body.updatedAt).toBeNull()
    const first = await save('product', { maintenanceMode: true, expectedUpdatedAt: null })
    expect(first.status).toBe(200)
    expect((await load('product')).body.updatedAt).toBe(first.body.updatedAt)

    // The same moment, as the database writes it.
    const sameMoment = first.body.updatedAt!.replace('Z', '+00:00')
    expect((await save('product', { maintenanceMode: false, expectedUpdatedAt: sameMoment })).status).toBe(200)

    savedByOther('product_settings', { maintenanceMode: true })
    const late = await save('product', { allowSignups: false, expectedUpdatedAt: first.body.updatedAt })
    expect(late).toMatchObject({ status: 409, body: { code: 'CONFLICT' } })
    expect(stored('product_settings')).toEqual({ maintenanceMode: true })
  })

  it.each(['already saved once', 'never saved'])('keeps both of two saves at the same moment (%s)', async (when) => {
    if (when === 'already saved once') savedByOther('product_settings', { maintenanceMode: false, allowSignups: true })
    const form = (await load('product')).body.data

    const results = await Promise.all([
      save('product', { ...form, maintenanceMode: true }),
      save('product', { ...form, allowSignups: false }),
    ])

    expect(results.map((result) => result.status)).toEqual([200, 200])
    expect(results.map((result) => result.body.changed)).toEqual([['maintenanceMode'], ['allowSignups']])
    expect(stored('product_settings')).toMatchObject({ maintenanceMode: true, allowSignups: false })
  })

  it('gives up after one more try when the section keeps changing', async () => {
    savedByOther('product_settings', { maintenanceMode: false })
    beforeUpdate.mockImplementation(() => savedByOther('product_settings', { maintenanceMode: false }))

    const result = await save('product', { maintenanceMode: true })

    expect(result).toMatchObject({ status: 409, body: { code: 'CONFLICT' } })
    expect(beforeUpdate).toHaveBeenCalledTimes(2)
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it.each([{ baseline: ['maintenanceMode'] }, { expectedUpdatedAt: 'yesterday' }])('refuses %j', async (body) => {
    const result = await save('product', { maintenanceMode: true, ...body })
    expect(result.status).toBe(400)
    expect(stored('product_settings')).toBeUndefined()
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
