import { describe, expect, it } from 'vitest'
import { loadEmailResults } from '@/lib/admin/email-results'
import { CommsDb, uuid } from './helpers/comms-db-fake'

const NOW = new Date('2026-12-25T00:00:00Z')
const daysAgo = (days: number, ms = 0) => new Date(NOW.getTime() - days * 86_400_000 + ms).toISOString()
const email = (n: number, template_key: string, delivered_at: string, to_email = `p${n}@example.com`) => ({
  id: uuid(n),
  user_id: uuid(1000 + n),
  to_email,
  template_key,
  status: 'delivered',
  delivered_at,
})
const xp = (n: number, created_at: string) => ({ id: uuid(n), user_id: uuid(1000 + n), created_at })
const run = (db: CommsDb) => loadEmailResults(db as never, ['failed', 'dead_letter'], NOW)

describe('email results', () => {
  it('judges "came back" only after 3 full days, and only activity in them', async () => {
    const db = new CommsDb({
      email_queue: [
        email(1, 'a', daysAgo(3)),
        email(2, 'a', daysAgo(10)),
        email(3, 'a', daysAgo(3, 1)),
        { id: uuid(9), template_key: 'a', status: 'failed', failed_at: daysAgo(1) },
      ],
      // 1 came back on the last moment, 2 in the same sitting and one moment too late, 3 cannot be judged yet.
      xp_events: [xp(1, daysAgo(0)), xp(2, daysAgo(7, 1)), xp(3, daysAgo(1)), { ...xp(2, daysAgo(10, 1_800_000)), id: uuid(4) }],
    })
    db.fail('email_visits', 'select', { code: 'PGRST205', message: 'Could not find the table' })
    expect((await run(db)).get('a')).toEqual({
      delivered: 3, failed: 1, tracked: 0, trackedJudged: 0, clicked: null, unsubscribed: 0, judged: 2, cameBack: 1,
      judged14: 0, studiedSecondWeek: 0, signedIn: null, neverSignedIn: null, signedInNoStudy: null,
      cameBackWithoutClick: null,
    })
  })

  it('splits clicked, signed in and studied, and ignores XP that is not study', async () => {
    const visit = (n: number, signed_in_at: string | null) => ({ email_queue_id: uuid(n), signed_in_at, first_visit_at: daysAgo(19) })
    const db = new CommsDb({
      email_queue: [1, 2, 3, 4, 5].map((n) => email(n, 'a', daysAgo(20))),
      email_visits: [visit(1, daysAgo(19)), visit(2, null), visit(3, daysAgo(19))],
      page_views: [{ view_date: '2026-11-01' }],
      email_delivery_events: [{ id: uuid(1), event_type: 'email.clicked', email_queue_id: uuid(4), occurred_at: daysAgo(19) }],
      // 1 studied in both weeks, 3 only got a referral reward, 5 studied without a click.
      xp_events: [
        xp(1, daysAgo(19)),
        { ...xp(1, daysAgo(10)), id: uuid(7) },
        { ...xp(3, daysAgo(19)), source_type: 'referral' },
        xp(5, daysAgo(19)),
      ],
    })
    expect((await run(db)).get('a')).toMatchObject({
      delivered: 5, clicked: 4, signedIn: 2, neverSignedIn: 1, signedInNoStudy: 1, cameBack: 2,
      cameBackWithoutClick: 1, judged14: 5, studiedSecondWeek: 1,
    })
  })

  it('leaves emails from before visits were recorded out of the clicks', async () => {
    const db = new CommsDb({
      email_queue: [email(1, 'a', daysAgo(20)), email(2, 'a', daysAgo(5)), email(3, 'old', daysAgo(20))],
      email_visits: [{ email_queue_id: uuid(2), signed_in_at: null, first_visit_at: daysAgo(4) }],
      // The earlier imported day must not move the start of click tracking.
      page_views: [{ view_date: '2026-08-12', source: 'google_analytics' }, { view_date: '2026-12-10', source: 'direct' }],
      xp_events: [xp(1, daysAgo(19))],
    })
    const results = await run(db)
    expect(results.get('a')).toMatchObject({ delivered: 2, tracked: 1, trackedJudged: 1, clicked: 1, neverSignedIn: 1, cameBack: 1, cameBackWithoutClick: 0 })
    expect(results.get('old')).toMatchObject({ delivered: 1, tracked: 0, clicked: 0 })
  })

  it('counts clicks per email once, and 0 rather than unknown when tracking works', async () => {
    const db = new CommsDb({
      email_queue: [email(1, 'a', daysAgo(5)), email(2, 'b', daysAgo(5))],
      email_delivery_events: [1, 2].map((i) => ({
        id: uuid(i), event_type: 'email.clicked', email_queue_id: uuid(1), occurred_at: daysAgo(4),
      })),
    })
    const results = await run(db)
    expect(results.get('a')!.clicked).toBe(1)
    expect(results.get('b')!.clicked).toBe(0)
  })

  it('gives an unsubscribe to the last email delivered to the address within 3 days before it', async () => {
    const db = new CommsDb({
      email_queue: [
        email(1, 'old', daysAgo(9), 'Same@example.com'),
        email(2, 'last', daysAgo(8), 'same@example.com'),
        email(3, 'after', daysAgo(6), 'same@example.com'),
        email(4, 'far', daysAgo(20), 'far@example.com'),
      ],
      email_suppressions: [
        { id: '1', email: 'same@example.com', reason: 'user_unsubscribe', suppressed_at: daysAgo(7) },
        { id: '2', email: 'far@example.com', reason: 'spam_complaint', suppressed_at: daysAgo(16) },
        { id: '3', email: 'same@example.com', reason: 'hard_bounce', suppressed_at: daysAgo(5) },
      ],
    })
    const counts = [...(await run(db))].map(([key, row]) => [key, row.unsubscribed])
    expect(Object.fromEntries(counts)).toEqual({ old: 0, last: 1, after: 0, far: 0 })
  })

  it('reads past 1,000 rows and long id lists', async () => {
    const db = new CommsDb({
      email_queue: Array.from({ length: 1500 }, (_, i) => email(i + 1, 'a', daysAgo(5))),
      xp_events: [xp(1500, daysAgo(4))],
    })
    expect((await run(db)).get('a')).toMatchObject({ delivered: 1500, cameBack: 1 })
  })

  it('throws instead of showing a zero', async () => {
    const db = new CommsDb({ email_queue: [email(1, 'a', daysAgo(5))] })
    db.fail('xp_events')
    await expect(run(db)).rejects.toThrow('xp_events is unavailable')
  })
})
