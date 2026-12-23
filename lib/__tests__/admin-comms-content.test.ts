/** Templates, announcements, contact messages and the numbers around them. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'
import { callRoute } from './helpers/route-call'

const state = vi.hoisted(() => ({ db: null as unknown, auditWorks: true, audits: [] as unknown[][] }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('next/cache', async (original) => ({
  ...(await original<typeof import('next/cache')>()),
  revalidatePath: () => {},
  revalidateTag: () => {},
}))
vi.mock('@/lib/admin/bounded-cache', () => ({ cacheWithMaxAge: (read: unknown) => read }))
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

const templates = await import('@/app/api/admin/notifications/templates/route')
const template = await import('@/app/api/admin/notifications/templates/[key]/route')
const togglePause = await import('@/app/api/admin/notifications/templates/[key]/toggle-pause/route')
const templatePreview = await import('@/app/api/admin/notifications/templates/[key]/preview/route')
const announcements = await import('@/app/api/admin/announcements/route')
const announcement = await import('@/app/api/admin/announcements/[id]/route')
const publish = await import('@/app/api/admin/announcements/[id]/publish/route')
const pause = await import('@/app/api/admin/announcements/[id]/pause/route')
const contact = await import('@/app/api/admin/contact/route')
const events = await import('@/app/api/admin/notifications/route')
const { CommunicationsService } = await import('@/lib/admin/communications-service')

const HOUR = 3_600_000
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString()
let db: CommsDb

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  db = new CommsDb({
    notification_templates: [],
    notification_template_versions: [],
    system_settings: [],
    system_announcements: [],
    contact_messages: [],
    email_queue: [],
  })
  Object.assign(state, { db, auditWorks: true, audits: [] })
})

const TEMPLATE = uuid(1)
const useTemplate = (key: string, versions: Array<[version: number, status: string]>, current = 1) => {
  db.tables.notification_templates = [{ id: TEMPLATE, template_key: key, category: 'Custom', current_version: current, created_at: inHours(-9) }]
  db.tables.notification_template_versions = versions.map(([version, status]) => ({
    id: uuid(10 + version),
    template_id: TEMPLATE,
    version,
    status,
    subject_line: `Subject ${version}`,
    body_html: `<p>Hi {{userName}} ${version}</p>`,
    body_text: `Hi ${version}`,
  }))
}
const statuses = () => db.tables.notification_template_versions.map((row) => [row.version, row.status])

describe('saving a template', () => {
  const save = (key: string, body: Row = {}) =>
    callRoute(template.PATCH, { method: 'PATCH', params: { key }, body: { subjectLine: 'New', bodyHtml: '<p>New</p>', ...body } })

  it('publishes the new version and archives the old one', async () => {
    useTemplate('auth.welcome', [[1, 'published']])
    expect(await save('auth.welcome')).toMatchObject({ status: 200, body: { success: true, data: { version: 2, status: 'published' } } })
    expect(statuses()).toEqual([[1, 'archived'], [2, 'published']])
    expect(db.tables.notification_templates[0].current_version).toBe(2)
  })

  it('keeps the live version when the new one cannot be stored', async () => {
    useTemplate('auth.welcome', [[1, 'published']])
    db.fail('notification_template_versions', 'insert')
    expect((await save('auth.welcome')).status).toBe(500)
    expect(statuses()).toEqual([[1, 'published']])
  })

  it('leaves the live version alone when a draft is saved', async () => {
    useTemplate('auth.welcome', [[1, 'published']])
    expect((await save('auth.welcome', { status: 'draft' })).body.message).toBe('Draft saved as version 2.')
    expect(statuses()).toEqual([[1, 'published'], [2, 'draft']])
  })

  it('lets only one of two people save the same version', async () => {
    useTemplate('auth.welcome', [[1, 'published']])
    const answers = await Promise.all([save('auth.welcome'), save('auth.welcome')])
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
  })

  it.each([
    ['auth.verify_email', 403],
    ['auth.password_reset', 403],
    ['auth.magic_link', 404],
    ['made.up', 404],
  ])('refuses to edit %s', async (key, status) => {
    expect((await save(key)).status).toBe(status)
    expect(db.tables.notification_templates).toHaveLength(0)
  })

  it('does not start from version 1 when the versions cannot be read', async () => {
    useTemplate('auth.welcome', [[1, 'published']])
    db.fail('notification_template_versions', 'select')
    expect((await save('auth.welcome')).status).toBe(500)
    expect(statuses()).toEqual([[1, 'published']])
  })

  it('cleans the HTML and refuses an email with nothing left in it', async () => {
    await save('auth.welcome', { bodyHtml: '<p onclick="x()">Hi</p>' })
    expect(db.tables.notification_template_versions[0].body_html).not.toContain('onclick')
    expect((await save('auth.welcome', { bodyHtml: '<script>x()</script>' })).status).toBe(400)
  })
})

describe('saving a template from an old tab', () => {
  const save = (expectedVersion: number | undefined, status = 'published', key = 'auth.welcome') =>
    callRoute(template.PATCH, {
      method: 'PATCH',
      params: { key },
      body: { subjectLine: 'Mine', bodyHtml: '<p>Mine</p>', status, expectedVersion },
    })

  it.each(['draft', 'published'])('refuses a %s based on an older version, and changes nothing', async (status) => {
    useTemplate('auth.welcome', [[1, 'archived'], [2, 'published']], 2)
    expect(await save(1, status)).toMatchObject({ status: 409, body: { code: 'CONTENT_CHANGED', version: 2 } })
    expect(statuses()).toEqual([[1, 'archived'], [2, 'published']])
    expect(state.audits).toHaveLength(0)
  })

  it('counts a draft as a newer version too', async () => {
    useTemplate('auth.welcome', [[1, 'published'], [2, 'draft']])
    expect((await save(1)).status).toBe(409)
    expect((await save(2)).status).toBe(200)
  })

  it('compares the built-in text as version 0', async () => {
    expect((await save(0)).status).toBe(200)
    expect((await save(0)).status).toBe(409)
    expect(statuses()).toEqual([[1, 'published']])
  })

  it('gives the same answer when both save at the same moment', async () => {
    useTemplate('auth.welcome', [[1, 'published']])
    const answers = await Promise.all([save(1), save(1)])
    expect(answers.map(({ status, body }) => [status, body.code]).sort()).toEqual([
      [200, undefined],
      [409, 'CONTENT_CHANGED'],
    ])
  })
})

describe('creating a template', () => {
  const create = (body: Row = {}) =>
    callRoute(templates.POST, { body: { key: 'Custom.Offer', subjectLine: 'Offer', bodyHtml: '<p>Hi</p>', ...body } })

  it('saves it and says that it cannot be sent yet', async () => {
    const { status, body } = await create()
    expect(status).toBe(200)
    expect(body).toMatchObject({ success: true, data: { key: 'custom.offer', sendable: false } })
    expect(body.message).toContain('cannot send this template yet')
  })

  it('refuses a key that is taken or built in', async () => {
    await create()
    expect((await create()).status).toBe(409)
    expect((await create({ key: 'auth.welcome' })).status).toBe(409)
  })

  it('leaves no empty template behind when its text cannot be stored', async () => {
    db.fail('notification_template_versions', 'insert')
    expect((await create()).status).toBe(500)
    expect(db.tables.notification_templates).toHaveLength(0)
  })
})

describe('pausing one email', () => {
  const toggle = (key: string, paused: unknown) => callRoute(togglePause.POST, { params: { key }, body: { paused } })
  const switches = () => db.tables.system_settings.find((row) => row.key === 'email_automations')?.value as Record<string, boolean>

  it('uses the switch and leaves drafts and old versions as they are', async () => {
    useTemplate('auth.welcome', [[1, 'archived'], [2, 'published'], [3, 'draft']], 2)
    expect((await toggle('auth.welcome', true)).body).toMatchObject({ success: true, enabled: false, status: 'paused' })
    expect(switches()['auth.welcome']).toBe(false)
    expect((await toggle('auth.welcome', false)).status).toBe(200)
    expect(switches()['auth.welcome']).toBe(true)
    expect(statuses()).toEqual([[1, 'archived'], [2, 'published'], [3, 'draft']])
  })

  it('brings back only the live version of a template the old screen paused', async () => {
    useTemplate('auth.welcome', [[1, 'paused'], [2, 'paused'], [3, 'paused']], 2)
    await toggle('auth.welcome', false)
    expect(statuses()).toEqual([[1, 'archived'], [2, 'published'], [3, 'archived']])
  })

  it('does not switch other emails back on when the settings cannot be read', async () => {
    db.tables.system_settings.push({ key: 'email_automations', value: { 'learning.weekly_recap': false } })
    db.fail('system_settings', 'select')
    expect(await toggle('auth.welcome', true)).toMatchObject({ status: 503, body: { code: 'NOT_SAVED' } })
    expect(switches()).toEqual({ 'learning.weekly_recap': false })
  })

  it('still pauses when the audit entry cannot be written', async () => {
    state.auditWorks = false
    expect((await toggle('auth.welcome', true)).status).toBe(200)
  })

  it('says that the password reset is always on', async () => {
    expect(await toggle('auth.password_reset', true)).toMatchObject({ status: 409, body: { code: 'TEMPLATE_LOCKED' } })
  })

  it.each([
    ['auth.verify_email', true, 409],
    ['admin.direct_message', true, 409],
    ['made.up', true, 404],
    ['auth.welcome', 'yes', 400],
  ])('refuses %s with paused: %s', async (key, paused, status) => {
    expect((await toggle(key, paused)).status).toBe(status)
  })
})

describe('the template list', () => {
  const find = async (key: string) => (await CommunicationsService.getTemplateList()).find((item) => item.key === key)

  it('says which templates can be sent, broadcast, and what they need', async () => {
    useTemplate('custom.offer', [[1, 'published']])
    expect(await find('auth.welcome')).toMatchObject({ sendable: true, canBroadcast: true, requiredVariables: [], isPaused: false })
    expect(await find('achievement.certificate')).toMatchObject({
      sendable: true,
      canBroadcast: false,
      requiredVariables: ['certificateCode', 'verificationUrl'],
    })
    expect(await find('admin.direct_message')).toMatchObject({ sendable: false, canBroadcast: false })
    expect(await find('custom.offer')).toMatchObject({
      isCustom: true,
      subjectLine: 'Subject 1',
      sendable: false,
      notSendableReason: expect.stringContaining('cannot send'),
      requiredVariables: ['userName'],
    })
  })

  it('says why the emails with a personal link cannot be sent from here', async () => {
    expect(await find('auth.password_reset')).toMatchObject({
      sendable: false,
      canBroadcast: false,
      notSendableReason: 'Only the learner can ask for a password reset, on the sign-in page.',
    })
    expect(await find('auth.email_change_verify')).toMatchObject({ sendable: false, canBroadcast: false })
    expect(await find('auth.verify_email')).toMatchObject({ sendable: true, canBroadcast: false })
  })

  it('gives the time the live text changed, not the time of a draft', async () => {
    useTemplate('auth.welcome', [[1, 'published'], [2, 'draft']])
    db.tables.notification_template_versions.forEach((version, n) => {
      version.updated_at = `2026-12-0${n + 1}T00:00:00.000Z`
    })
    expect((await find('auth.welcome'))?.liveUpdatedAt).toBe('2026-12-01T00:00:00.000Z')
    expect((await find('learning.weekly_recap'))?.liveUpdatedAt).toBeNull()
  })

  it('does not hide custom templates when they cannot be read', async () => {
    db.fail('notification_templates')
    await expect(CommunicationsService.getTemplateList()).rejects.toThrow()
    expect((await callRoute(template.GET, { method: 'GET', params: { key: 'auth.welcome' } })).status).toBe(500)
  })

  it('opens without the paused marks when the settings cannot be read', async () => {
    db.fail('system_settings')
    expect(await find('auth.welcome')).toMatchObject({ isPaused: null })
  })

  it('previews unsaved HTML without scripts', async () => {
    const { body } = await callRoute(templatePreview.POST, {
      params: { key: 'auth.welcome' },
      body: { bodyHtml: '<p>Hi {{userName}}</p><script>x()</script>' },
    })
    expect((body.data as { html: string }).html).toContain('Hi Aditya')
    expect((body.data as { html: string }).html).not.toContain('script')
  })
})

describe('the list of emails', () => {
  const failed = (n: number): Row => ({ id: uuid(n), status: 'failed', to_email: `p${n}@example.com`, created_at: inHours(-1) })
  const failedPage = (page: number) => CommunicationsService.getEmailHistory({ status: 'failed', page, pageSize: 25 })

  it.each([
    ['far past the end', 27, 9, 2, 2],
    ['right after the end', 25, 2, 1, 25],
    ['of a list that is empty now', 0, 4, 1, 0],
    ['that is not a page number', 27, -1, 1, 25],
    ['that is not a whole number', 27, 1.5, 1, 25],
  ])('shows the last page for a page %s', async (_, rows, asked, page, shown) => {
    db.tables.email_queue = Array.from({ length: rows }, (_, i) => failed(i + 1))
    const result = await failedPage(asked)
    expect(result).toMatchObject({ page, total: rows, totalPages: Math.max(1, Math.ceil(rows / 25)) })
    expect(result.items).toHaveLength(shown)
  })

  it('has every email on exactly one page, also when many were queued at the same moment', async () => {
    const queuedAt = inHours(-1)
    db.tables.email_queue = Array.from({ length: 40 }, (_, i) => ({ ...failed(i + 1), created_at: queuedAt }))
    // The database may give rows with the same time in another order for each query.
    db.beforeQuery = () => void db.tables.email_queue.reverse()
    const pages = [await failedPage(1), await failedPage(2)]
    expect(new Set(pages.flatMap(({ items }) => items.map(({ id }) => id))).size).toBe(40)
  })

  it('still reports a list that cannot be read', async () => {
    db.fail('email_queue')
    await expect(failedPage(1)).rejects.toThrow('email_queue is unavailable')
  })
})

describe('the email chart', () => {
  it('counts more than 1,000 emails', async () => {
    db.tables.email_queue = Array.from({ length: 2500 }, (_, i) => ({
      id: uuid(i),
      status: i < 2000 ? 'delivered' : i < 2300 ? 'failed' : 'dead_letter',
      created_at: new Date().toISOString(),
    }))
    const series = await CommunicationsService.getEmailVolumeSeries(3)
    expect(series.at(-1)).toMatchObject({ sent: 2500, delivered: 2000, failed: 500 })
  })

  it('marks the lifecycle counts as unread instead of zero', async () => {
    db.fail('email_queue')
    expect(await CommunicationsService.getLifecycleMetrics()).toMatchObject({ sequencesFailed: true, sequences: [] })
  })
})

describe('announcements', () => {
  const ID = uuid(5)
  const row = () => db.tables.system_announcements[0]
  const use = (changes: Row = {}) => {
    db.tables.system_announcements = [
      { id: ID, title: 'Hello', content: 'Text', status: 'draft', target_audience: 'all', scheduled_at: null, published_at: null, expires_at: null, priority: 1, ...changes },
    ]
  }
  const create = (body: Row = {}) => callRoute(announcements.POST, { body: { title: 'Hello', content: 'Text', ...body } })
  const on = (handler: Parameters<typeof callRoute>[0], body: Row = {}, method = 'POST') =>
    callRoute(handler, { method, params: { id: ID }, body })

  it('publishing clears a date in the future, so learners see it now', async () => {
    use({ status: 'scheduled', scheduled_at: inHours(48) })
    expect((await on(publish.POST)).status).toBe(200)
    expect(row()).toMatchObject({ status: 'active', scheduled_at: null, published_at: expect.any(String) })
  })

  it('resuming does the same', async () => {
    use({ status: 'paused', scheduled_at: inHours(48) })
    expect((await on(pause.POST, { paused: false })).status).toBe(200)
    expect(row()).toMatchObject({ status: 'active', scheduled_at: null })
  })

  it('refuses to publish one that has already ended', async () => {
    use({ expires_at: inHours(-1) })
    expect((await on(publish.POST)).status).toBe(400)
    expect(row().status).toBe('draft')
  })

  it('says that a scheduled one does not go live by itself', async () => {
    const { body } = await create({ status: 'active', scheduledAt: inHours(24) })
    expect(body).toMatchObject({ announcement: { status: 'scheduled' }, notice: expect.stringContaining('do not go live by themselves') })
    expect((await create()).body).not.toHaveProperty('notice')
  })

  it('does not show one early when a later date is added', async () => {
    use({ status: 'active' })
    const { body } = await on(announcement.PATCH, { status: 'active', scheduledAt: inHours(24) }, 'PATCH')
    expect(body).toMatchObject({ announcement: { status: 'scheduled' }, notice: expect.any(String) })
  })

  it.each([
    [{ title: ' ' }],
    [{ status: 'live' }],
    [{ type: 'party' }],
    [{ status: 'scheduled' }],
    [{ status: 'scheduled', scheduledAt: inHours(-2) }],
    [{ scheduledAt: 'tomorrow' }],
    [{ targetAudience: 'cohort' }],
    [{ targetAudience: 'individual', targetUserId: 'x' }],
    [{ linkUrl: 'javascript:alert(1)' }],
  ])('answers 400 for %j', async (body) => {
    expect((await create(body)).status).toBe(400)
    expect(db.tables.system_announcements).toHaveLength(0)
  })

  it('pauses without an audit entry, but publishes and deletes only with one', async () => {
    use({ status: 'active' })
    state.auditWorks = false
    expect((await on(publish.POST)).status).toBe(503)
    expect((await on(announcement.DELETE, {}, 'DELETE')).status).toBe(503)
    expect(db.tables.system_announcements).toHaveLength(1)
    expect((await on(pause.POST)).status).toBe(200)
    expect(row().status).toBe('paused')
  })

  it('answers 404 for one that is gone and 500 for a failed read, never an empty list', async () => {
    expect((await on(publish.POST)).status).toBe(404)
    db.fail('system_announcements')
    expect((await callRoute(announcements.GET, { method: 'GET' })).status).toBe(500)
  })
})

describe('contact messages and events', () => {
  const update = (body: Row) => callRoute(contact.PATCH, { method: 'PATCH', body: { messageId: uuid(7), status: 'replied', ...body } })

  it('accepts only the four statuses of the inbox', async () => {
    db.tables.contact_messages = [{ id: uuid(7), status: 'new' }]
    expect((await update({ status: 'resolved' })).status).toBe(400)
    expect((await update({ messageId: 'x' })).status).toBe(400)
    expect((await update({ adminNotes: 'Done' })).status).toBe(200)
    expect(db.tables.contact_messages[0]).toMatchObject({ status: 'replied', admin_notes: 'Done' })
    expect((await update({ messageId: uuid(8) })).status).toBe(404)
  })

  describe('with another admin in the same inbox', () => {
    const patch = (body: Row) => callRoute(contact.PATCH, { method: 'PATCH', body: { messageId: uuid(7), ...body } })
    const message = () => db.tables.contact_messages[0]
    beforeEach(() => {
      db.tables.contact_messages = [{ id: uuid(7), status: 'replied', admin_notes: 'Refund sent' }]
    })

    it('saves notes without touching the status', async () => {
      expect((await patch({ adminNotes: 'Refund arrived', expectedNotes: 'Refund sent' })).status).toBe(200)
      expect(message()).toMatchObject({ status: 'replied', admin_notes: 'Refund arrived' })
      expect(state.audits.map((audit) => audit[2])).toEqual(['contact_message_notes_saved'])
    })

    it('refuses notes based on older notes, and gives the current ones', async () => {
      const answer = await patch({ adminNotes: 'Will reply', expectedNotes: '' })
      expect(answer).toMatchObject({
        status: 409,
        body: { code: 'CONTENT_CHANGED', current: { status: 'replied', adminNotes: 'Refund sent' } },
      })
      expect(message().admin_notes).toBe('Refund sent')
      expect(state.audits).toHaveLength(0)
    })

    it('refuses a status based on an older status', async () => {
      expect(await patch({ status: 'in_progress', expectedStatus: 'new' })).toMatchObject({
        status: 409,
        body: { code: 'CONTENT_CHANGED', current: { status: 'replied' } },
      })
      expect(message().status).toBe('replied')
    })

    it('does not mind a change to the other field', async () => {
      expect((await patch({ status: 'archived', expectedStatus: 'replied' })).status).toBe(200)
      expect((await patch({ adminNotes: 'Closed', expectedNotes: 'Refund sent' })).status).toBe(200)
      expect(message()).toMatchObject({ status: 'archived', admin_notes: 'Closed' })
    })

    it('accepts the same change twice, because an answer can get lost', async () => {
      expect((await patch({ status: 'replied', expectedStatus: 'new' })).status).toBe(200)
      expect((await patch({ adminNotes: 'Refund sent', expectedNotes: '' })).status).toBe(200)
    })

    it.each([null, 'Refund sent'])('lets only one of two save at the same moment over %s', async (notes) => {
      message().admin_notes = notes
      const expectedNotes = notes ?? ''
      const answers = await Promise.all([
        patch({ adminNotes: 'One', expectedNotes }),
        patch({ adminNotes: 'Two', expectedNotes }),
      ])
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
    })

    it('saves over long notes in any language', async () => {
      const long = 'नोट '.repeat(1_200)
      message().admin_notes = long
      expect((await patch({ adminNotes: 'Short', expectedNotes: long })).status).toBe(200)
      expect(message().admin_notes).toBe('Short')
    })

    it('treats a status the inbox shows as new as new', async () => {
      message().status = 'read'
      expect((await patch({ status: 'archived', expectedStatus: 'new' })).status).toBe(200)
    })

    it('refuses a request that changes nothing', async () => {
      expect((await patch({})).status).toBe(400)
      expect((await patch({ adminNotes: null })).status).toBe(400)
    })
  })

  it('answers a page past the end with no messages and the real total', async () => {
    db.tables.contact_messages = [{ id: uuid(7), status: 'new', created_at: inHours(-1) }]
    expect(await callRoute(contact.GET, { method: 'GET', search: '?offset=50' })).toMatchObject({
      status: 200,
      body: { items: [], messages: [], pagination: { total: 1, hasMore: false } },
    })
  })

  it('reports a failed read instead of an empty inbox', async () => {
    db.fail('contact_messages')
    db.fail('notification_events')
    expect((await callRoute(contact.GET, { method: 'GET' })).status).toBe(500)
    expect((await callRoute(events.GET, { method: 'GET' })).status).toBe(500)
  })
})
