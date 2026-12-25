/** Campaigns: the text and the repeat live next to the audience and must survive every write. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CommsDb, uuid, type Row } from './helpers/comms-db-fake'

const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))

const { BroadcastService } = await import('@/lib/admin/broadcast-service')
const { storedCancel, storedProgress } = await import('@/lib/admin/broadcast-state')
const { campaignContentSchema } = await import('@/lib/admin/campaign')
const { renderWithSampleData } = await import('@/lib/admin/test-email')

const ID = uuid(1)
const AT = '2099-01-01T09:00:00.000Z'
const content = { subject: 'News', heading: 'Hello', message: 'First.\n\nSecond' }
const everyone = [uuid(101), uuid(102)]
let db: CommsDb

const broadcast = (changes: Row = {}): Row => ({
  id: ID,
  name: 'Weekly note',
  description: null,
  template_key: 'marketing.campaign',
  subject_override: null,
  batch_size: 100,
  status: 'draft',
  recipient_filters: { content },
  scheduled_at: null,
  started_at: null,
  completed_at: null,
  sent_count: 0,
  failed_count: 0,
  skipped_count: 0,
  total_recipients: null,
  last_batch_index: 0,
  created_by: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
  ...changes,
})

const row = () => db.tables.email_broadcasts[0]
const stored = () => row().recipient_filters as Record<string, unknown>
/** What the learner site inserts as the next one of a series: its filters, and no people. */
const nextInSeries = (sourceFilters: Row = { verification: 'unverified' }) =>
  broadcast({ status: 'scheduled', scheduled_at: AT, recipient_filters: { ...sourceFilters, sourceFilters, content, repeat: 'weekly' } })

beforeEach(() => {
  vi.stubEnv('LEARNER_SITE_URL', 'https://learner.test')
  vi.stubEnv('CRON_SECRET', 'test-secret')
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true, result: {} }))
  db = new CommsDb({
    users: [1, 2].map((n) => ({ id: uuid(100 + n), email: `p${n}@example.com`, name: `P ${n}`, created_at: AT })),
    email_broadcasts: [broadcast()],
    email_queue: [],
    system_settings: [],
  })
  state.db = db
})

describe('what is stored', () => {
  const audience = { userIds: everyone, sourceFilters: {} }
  const marked = { ...audience, content, repeat: 'weekly' }

  it.each([
    ['sending from here', storedProgress('sending', audience, content), { ...audience, content, sendingFrom: 'admin' }],
    ['completed', storedProgress('completed', audience, content), { ...audience, content }],
    ['paused', storedProgress('paused', audience, content), { ...audience, content }],
    [
      'cancelled',
      storedCancel(marked, 'now'),
      { userIds: ['00000000-0000-0000-0000-000000000000'], sourceFilters: {}, cancelledAt: 'now', audienceIds: everyone, content },
    ],
  ])('keeps the text and drops the repeat: %s', (_, written, expected) => {
    expect(written.recipient_filters).toEqual(expected)
  })

  it('keeps the text through create, change, schedule and reschedule', async () => {
    db.tables.email_broadcasts = []
    const created = await BroadcastService.createBroadcast({ name: 'A', template_key: 'marketing.campaign', content })
    expect(created).toMatchObject({ content, recipient_filters: {} })
    const id = String(row().id)

    await BroadcastService.updateBroadcast(id, { recipient_filters: { verification: 'unverified' } })
    expect(stored()).toEqual({ verification: 'unverified', content })
    await BroadcastService.updateBroadcast(id, { recipient_filters: {} })

    await BroadcastService.scheduleBroadcast(id, AT, { expectedCount: 2, repeat: 'monthly' })
    expect(stored()).toEqual({ userIds: expect.any(Array), sourceFilters: {}, content, repeat: 'monthly' })
    await BroadcastService.scheduleBroadcast(id, AT, { expectedCount: 2 })
    expect(stored()).toMatchObject({ content, repeat: 'monthly' })
    await BroadcastService.scheduleBroadcast(id, AT, { expectedCount: 2, repeat: null })
    expect(stored()).not.toHaveProperty('repeat')
  })

  it('drops the text when the draft moves to another template', async () => {
    await BroadcastService.updateBroadcast(ID, { template_key: 'auth.welcome' })
    expect(stored()).toEqual({})
  })

  it('refuses a text on another template', async () => {
    await expect(BroadcastService.createBroadcast({ name: 'A', template_key: 'auth.welcome', content })).rejects.toMatchObject({
      status: 400,
    })
    db.tables.email_broadcasts = [broadcast({ template_key: 'auth.welcome', recipient_filters: {} })]
    await expect(BroadcastService.updateBroadcast(ID, { content })).rejects.toMatchObject({ status: 400 })
  })

  it.each(['send', 'schedule'])('will not %s a campaign without its text', async (action) => {
    db.tables.email_broadcasts = [broadcast({ recipient_filters: {} })]
    const run =
      action === 'send' ? BroadcastService.executeBroadcast(ID) : BroadcastService.scheduleBroadcast(ID, AT, { expectedCount: 2 })
    await expect(run).rejects.toMatchObject({ code: 'CAMPAIGN_TEXT_MISSING' })
    expect(db.tables.email_queue).toHaveLength(0)
  })
})

describe('sending', () => {
  it('queues the text for each person, without the marketing opt-in', async () => {
    const result = await BroadcastService.executeBroadcast(ID, { expectedCount: 2 })
    expect(result).toMatchObject({ status: 'completed', queued: 2 })
    expect(db.tables.email_queue[0].template_variables).toMatchObject(content)
    expect(stored()).toEqual({ userIds: expect.any(Array), sourceFilters: {}, content })
  })

  it('still wants the opt-in for other marketing emails', async () => {
    expect(await BroadcastService.previewRecipientCount({}, 'marketing.news')).toBe(0)
    expect(await BroadcastService.previewRecipientCount({}, 'marketing.campaign')).toBe(2)
  })

  it('ends the repeat and says so', async () => {
    db.tables.email_broadcasts = [nextInSeries({})]
    const result = await BroadcastService.executeBroadcast(ID, { expectedCount: 2 })
    expect(result.notice).toContain('no longer repeats every week')
    expect(stored()).not.toHaveProperty('repeat')
    expect(stored()).toHaveProperty('content', content)
  })
})

describe('the next one of a series, as the learner site adds it', () => {
  beforeEach(() => {
    db.tables.email_broadcasts = [nextInSeries()]
  })

  it('shows its filters, text and repeat apart', async () => {
    const [shown] = (await BroadcastService.listBroadcasts()).broadcasts
    expect(shown).toMatchObject({ recipient_filters: { verification: 'unverified' }, content, repeat: 'weekly' })
    expect(shown.recipient_filters).toEqual({ verification: 'unverified' })
  })

  it('can be scheduled again and keeps its repeat', async () => {
    db.tables.email_broadcasts = [nextInSeries({})]
    await BroadcastService.scheduleBroadcast(ID, AT, { expectedCount: 2 })
    expect(stored()).toEqual({ userIds: expect.any(Array), sourceFilters: {}, content, repeat: 'weekly' })
  })

  it('ends when it is cancelled', async () => {
    await BroadcastService.cancelBroadcast(ID)
    expect(stored()).toEqual({
      userIds: ['00000000-0000-0000-0000-000000000000'],
      sourceFilters: { verification: 'unverified' },
      cancelledAt: expect.any(String),
      content,
    })
  })
})

describe('the rules for the text', () => {
  it.each([
    ['a button with an https link', { buttonLabel: 'Read', buttonUrl: 'https://example.org/x' }, true],
    ['no button', {}, true],
    ['an http link', { buttonLabel: 'Read', buttonUrl: 'http://example.org' }, false],
    ['a script link', { buttonLabel: 'Read', buttonUrl: 'javascript:alert(1)' }, false],
    ['a label alone', { buttonLabel: 'Read' }, false],
    ['a link alone', { buttonUrl: 'https://example.org' }, false],
    ['a long label', { buttonLabel: 'x'.repeat(41), buttonUrl: 'https://example.org' }, false],
    ['a long subject', { subject: 'x'.repeat(151) }, false],
    ['a long heading', { heading: 'x'.repeat(121) }, false],
    ['a long message', { message: 'x'.repeat(5001) }, false],
    ['a blank message', { message: '   ' }, false],
  ])('%s', (_, change, ok) => {
    expect(campaignContentSchema.safeParse({ ...content, ...change }).success).toBe(ok)
  })

  it('shows the written text in a preview, without the example button', async () => {
    const email = await renderWithSampleData({ templateKey: 'marketing.campaign', content })
    expect(email.subject).toBe('News')
    expect(email.html).toContain('>Second</p>')
    expect(email.html).not.toContain('Open Prodily')
  })
})
