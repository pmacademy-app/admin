/** Changing the words of the ten weekly emails. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommsDb } from './helpers/comms-db-fake'
import { callRoute } from './helpers/route-call'

const state = vi.hoisted(() => ({ db: null as unknown, auditWorks: true, audits: [] as unknown[][] }))
vi.mock('next/cache', async (original) => ({ ...(await original<object>()), revalidatePath: () => {} }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/admin/guard', () => {
  const log = async (...args: unknown[]) => {
    state.audits.push(args)
    return state.auditWorks
  }
  return {
    requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com' }),
    logAdminAction: log,
    logAdminActionStrict: log,
  }
})

const { PATCH } = await import('@/app/api/admin/emails/weekly-text/[key]/route')
const { PATCH: saveTemplate } = await import('@/app/api/admin/notifications/templates/[key]/route')
const { POST: preview } = await import('@/app/api/admin/emails/preview/route')
const { loadWeeklyTexts, weeklyTextSchema } = await import('@/lib/admin/weekly-text-service')
const { WEEKLY_EMAIL_TEXT } = await import('@/lib/growth/weekly-email-text')
const { WEEKLY_EMAIL_KEYS } = await import('@/lib/growth/weekly-emails')

const KEY = 'lifecycle.weekly_next_lesson'
const original = weeklyTextSchema.parse(WEEKLY_EMAIL_TEXT[KEY])
const mine = { ...original, heading: 'Pick up {{lessonTitle}}', body: 'one lesson.\nTen minutes.' }
let db: CommsDb
const row = () => db.tables.system_settings.find(({ key }) => key === 'weekly_email_text')
const save = (text: object, expected: object = original, key: string = KEY) =>
  callRoute(PATCH, { method: 'PATCH', params: { key }, body: { text, expected } })

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = new CommsDb({ system_settings: [], notification_templates: [], notification_template_versions: [] })
  Object.assign(state, { db, auditWorks: true, audits: [] })
})

describe('the text of a weekly email', () => {
  it('fits the limits of the form for all ten', () => {
    for (const key of WEEKLY_EMAIL_KEYS) expect(weeklyTextSchema.safeParse(WEEKLY_EMAIL_TEXT[key]).success, key).toBe(true)
  })

  it('is saved for that email only, and shows in the panel', async () => {
    expect((await save(mine)).status).toBe(200)
    expect(row()?.value).toEqual({ [KEY]: mine })
    const textOf = await loadWeeklyTexts()
    expect(textOf(KEY)).toEqual(mine)
    expect(textOf('lifecycle.weekly_digest').heading).toBe('{{postTitle}}')
    expect(state.audits).toHaveLength(1)
  })

  it('goes back to the original', async () => {
    db.tables.system_settings.push({ key: 'weekly_email_text', value: { [KEY]: mine, other: 1 }, updated_at: '2026-12-01T00:00:00Z' })
    expect((await save(original, mine)).status).toBe(200)
    expect(row()?.value).toEqual({ other: 1 })
  })

  it('does not overwrite what someone else saved in the meantime', async () => {
    await save(mine)
    expect(await save({ ...original, button: 'Go' })).toMatchObject({ status: 409, body: { code: 'CONTENT_CHANGED' } })
    expect(row()?.value).toEqual({ [KEY]: mine })
  })

  it.each([
    ['an empty field', { ...mine, button: ' ' }],
    ['a value this email does not have', { ...mine, body: 'Read {{postTitle}}' }],
    ['a text that is far too long', { ...mine, body: 'x'.repeat(3001) }],
  ])('refuses %s', async (_what, text) => {
    expect((await save(text)).status).toBe(400)
    expect(row()).toBeUndefined()
  })

  it('saves nothing for another kind of email, or when it cannot be recorded', async () => {
    expect((await save(mine, original, 'auth.verify_email')).status).toBe(404)
    state.auditWorks = false
    expect((await save(mine)).status).toBe(503)
    expect(row()).toBeUndefined()
  })

  it('is previewed before it is saved', async () => {
    const { body } = await callRoute(preview, { body: { template_key: KEY, weekly_text: mine } })
    const { html } = body.data as { html: string }
    expect(html).toContain('Pick up What is Product Management?')
    expect(html).toContain('>Ten minutes.</p>')
  })

  it('cannot be replaced by one fixed HTML for everyone', async () => {
    const answer = await callRoute(saveTemplate, {
      method: 'PATCH',
      params: { key: KEY },
      body: { subjectLine: 'x', bodyHtml: '<p>x</p>', status: 'published' },
    })
    expect(answer).toMatchObject({ status: 403, body: { code: 'TEMPLATE_LOCKED' } })
  })
})
