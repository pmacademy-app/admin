import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

/**
 * SYS-1 / SYS-9: the Alerts tab listed rows (455 of them for a few dozen problems) and closed
 * one row at a time, so the badge never went down. Alerts are now groups by fingerprint, a
 * status change moves the whole group, and the counts are the ones the badge uses.
 */

const { state, logAdminAction, revalidateAdminShell } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  logAdminAction: vi.fn(async (...args: unknown[]) => args.length > 0),
  revalidateAdminShell: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction,
}))
vi.mock('@/lib/admin/cache-tags', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/cache-tags')>()),
  revalidateAdminShell,
}))
vi.mock('@/lib/admin/route-failure', () => ({ logAdminRouteFailure: vi.fn(async () => {}) }))

import { logAdminRouteFailure } from '@/lib/admin/route-failure'

import { GET, PATCH } from '@/app/api/admin/system/alerts/route'
import { PATCH as patchError } from '@/app/api/admin/system/errors/route'
import { loadOpsSignals } from '@/lib/admin/ops-signals'

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`

let nextId = 1
/** A row, seen `seen` days ago. The JSON path keys are what the select list asks for. */
function errorRow(fingerprint: string, seen: number, over: Partial<FakeRow> = {}): FakeRow {
  return {
    id: uuid(nextId++),
    fingerprint,
    severity: 'error',
    category: 'api',
    operation: `op.${fingerprint}`,
    message: `${fingerprint} failed`,
    next_action: null,
    status: 'new',
    timestamp: ago(seen),
    updated_at: ago(seen),
    first_seen_at: ago(seen),
    occurrence_count: 1,
    details: null,
    app: 'web',
    release: null,
    regression: null,
    'app:details->>app': null,
    'release:details->>release': null,
    'regression:details->>regression': null,
    ...over,
  }
}

function seed(rows: FakeRow[], ignored: string[] = []) {
  // Empty tables for everything else the badge counts.
  const others = [
    'users', 'contact_messages', 'email_queue', 'capstone_submissions', 'testimonials', 'user_feedback',
    'fellow_requests', 'builder_contributions', 'notification_events',
  ]
  state.db = new CappedDb({
    ...Object.fromEntries(others.map((table) => [table, []])),
    system_errors: rows,
    system_settings: [{ key: 'monitoring_ignored_fingerprints', value: ignored }],
  })
}

const rowsOf = (fingerprint: string) => state.db.tables.system_errors.filter((row) => row.fingerprint === fingerprint)
const statusesOf = (fingerprint: string) => rowsOf(fingerprint).map((row) => row.status)

async function list(query = '') {
  const res = await GET(new Request(`http://localhost:3000/api/admin/system/alerts${query}`))
  return { status: res.status, body: await res.json() }
}

async function patch(body: unknown, handler: typeof PATCH = PATCH) {
  const res = await handler(
    new Request('http://localhost:3000/api/admin/system/alerts', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  nextId = 1
  logAdminAction.mockClear()
  revalidateAdminShell.mockClear()
  vi.mocked(logAdminRouteFailure).mockClear()
})

describe('GET /api/admin/system/alerts', () => {
  it('returns one group per fingerprint with totals over all its rows', async () => {
    seed([
      errorRow('a', 1, { occurrence_count: 3, severity: 'critical', message: 'newest message' }),
      errorRow('a', 5, { occurrence_count: 4, message: 'older message' }),
      errorRow('b', 2),
    ])

    const { body } = await list()

    expect(body.total).toBe(2)
    const [a] = body.groups
    expect(a).toMatchObject({
      fingerprint: 'a',
      message: 'newest message',
      severity: 'critical',
      status: 'new',
      occurrences: 7,
      rows: 2,
      latestId: uuid(1),
    })
    expect(Date.parse(a.firstSeen)).toBeLessThan(Date.parse(a.lastSeen))
  })

  it('counts a group as new while any of its rows is, however the newest row was closed', async () => {
    seed([errorRow('a', 1, { status: 'acknowledged' }), errorRow('a', 3), errorRow('b', 1, { status: 'acknowledged' })])

    const { body } = await list()

    expect(body.groups.map((g: { fingerprint: string }) => g.fingerprint)).toEqual(['a'])
  })

  it('groups across more rows than one read returns', async () => {
    seed(Array.from({ length: 2_300 }, (_, i) => errorRow(`fp${i % 7}`, 1 + (i % 5))))

    const { body } = await list()

    expect(body.total).toBe(7)
    expect(body.groups.reduce((sum: number, g: { rows: number }) => sum + g.rows, 0)).toBe(2_300)
  })

  it('filters by status, severity, category, app and text', async () => {
    seed([
      errorRow('open', 1, { severity: 'warning', category: 'email', app: 'admin', message: 'Resend refused, (code 5%)' }),
      errorRow('ack', 1, { status: 'acknowledged' }),
      errorRow('done', 1, { status: 'resolved' }),
    ])
    const found = async (query: string) =>
      (await list(query)).body.groups.map((g: { fingerprint: string }) => g.fingerprint).sort()

    expect(await found('?status=open')).toEqual(['ack', 'open'])
    expect(await found('?status=all')).toEqual(['ack', 'done', 'open'])
    expect(await found('?severity=warning')).toEqual(['open'])
    expect(await found('?severity=critical')).toEqual([])
    expect(await found('?category=email&app=admin')).toEqual(['open'])
    expect(await found(`?q=${encodeURIComponent('REFUSED, (code 5%')}`)).toEqual(['open'])
  })

  it('pages the groups, and lands on the last page when the page asked for is gone', async () => {
    seed(Array.from({ length: 12 }, (_, i) => errorRow(`fp${i}`, i / 24)))

    const second = await list('?page=2&pageSize=5')
    expect(second.body).toMatchObject({ total: 12, page: 2, pageSize: 5, totalPages: 3 })
    expect(second.body.groups.map((g: { fingerprint: string }) => g.fingerprint)).toEqual(['fp5', 'fp6', 'fp7', 'fp8', 'fp9'])
    expect((await list('?page=9&pageSize=5')).body).toMatchObject({ page: 3 })
  })

  it('summarises everything that is open, whatever the list is filtered to', async () => {
    seed(
      [
        errorRow('crit', 1, { severity: 'critical' }),
        errorRow('err-old', 30),
        errorRow('warn', 1, { severity: 'warning' }),
        errorRow('ack', 1, { status: 'acknowledged' }),
        errorRow('done', 1, { status: 'resolved' }),
        errorRow('ignored', 1, { severity: 'critical' }),
      ],
      ['ignored']
    )

    const { body } = await list('?severity=warning')

    expect(body.summary).toEqual({
      needsAttention: 1,
      attentionWindowDays: 7,
      open: { total: 4, critical: 1, error: 2, warning: 1 },
      new: 3,
      acknowledged: 1,
    })
    expect(body.total).toBe(1)
  })

  it('counts "needs attention" exactly as the sidebar badge does', async () => {
    seed(
      [
        errorRow('fresh', 1),
        errorRow('fresh', 20),
        // Its newest row is acknowledged, but an older row is still new and recent.
        errorRow('mixed', 1, { status: 'acknowledged' }),
        errorRow('mixed', 2),
        errorRow('stale', 8),
        errorRow('warning-only', 1, { severity: 'warning' }),
        errorRow('resolved', 1, { status: 'resolved' }),
        errorRow('ignored', 1),
      ],
      ['ignored']
    )

    const { body } = await list()
    const badge = (await loadOpsSignals()).attention.systemAlerts

    expect(badge).toBe(2)
    expect(body.summary.needsAttention).toBe(badge)
    expect(body.groups.filter((g: { needsAttention: boolean }) => g.needsAttention)).toHaveLength(2)
  })

  it('answers with an error, never an empty list, when the rows cannot be read', async () => {
    seed([errorRow('a', 1)])
    state.db.failing.set('system_errors', { message: 'connection refused at 10.0.0.4' })

    const { status, body } = await list()

    expect(status).toBe(500)
    expect(body).toMatchObject({ success: false, code: 'ALERTS_QUERY_FAILED' })
    expect(body.error).not.toContain('10.0.0.4')
  })

  it('refuses a status that does not exist', async () => {
    seed([])
    expect((await list('?status=closed')).status).toBe(400)
  })

  describe('with thousands of rows', () => {
    // 130 recent errors, a backlog of 1,040 old ones, 65 warnings, and a problem on the ignore list.
    const crowd = () => [
      ...Array.from({ length: 1_300 }, (_, i) => errorRow(`recent-${i % 130}`, 1 + (i % 20) / 4)),
      ...Array.from({ length: 1_040 }, (_, i) => errorRow(`old-${i}`, 20.5 + (i % 40))),
      ...Array.from({ length: 65 }, (_, i) => errorRow(`warning-${i}`, 40, { severity: 'warning' })),
      errorRow('ignored', 50),
    ]
    const badge = async () => (await loadOpsSignals()).attention.systemAlerts

    it('lists exactly the alerts the sidebar badge counts', async () => {
      seed(crowd(), ['ignored'])

      const pages = await Promise.all([1, 2, 3].map((page) => list(`?needsAttention=true&page=${page}&pageSize=50`)))

      expect(await badge()).toBe(130)
      for (const { body } of pages) {
        expect(body).toMatchObject({ total: 130, totalPages: 3, summary: { needsAttention: 130 } })
      }
      const groups = pages.flatMap(({ body }) => body.groups as Array<{ fingerprint: string; needsAttention: boolean }>)
      expect(new Set(groups.map((group) => group.fingerprint)).size).toBe(130)
      expect(groups.every((group) => group.needsAttention)).toBe(true)
    })

    it('counts old alerts the way resolving them does, and that leaves the badge alone', async () => {
      seed(crowd(), ['ignored'])

      const { body } = await list('?countOlderThanDays=7,45,90&pageSize=1')

      expect(body.olderThan).toEqual([
        { days: 7, groups: 1_106, ignored: 1 },
        { days: 45, groups: 391, ignored: 1 },
        { days: 90, groups: 0, ignored: 0 },
      ])
      const resolved = await patch({ olderThanDays: 45, status: 'resolved' })
      expect(resolved.body.changedGroups).toBe(body.olderThan[1].groups)

      const after = (await list('?countOlderThanDays=7,45')).body
      expect(after.olderThan[0].groups).toBe(body.olderThan[0].groups - body.olderThan[1].groups)
      expect(after.olderThan[1].groups).toBe(0)
      expect(after.summary.needsAttention).toBe(130)
      expect(await badge()).toBe(130)
    })
  })

  it('applies the other filters to the alerts that need attention', async () => {
    seed([errorRow('crit', 1, { severity: 'critical' }), errorRow('err', 1), errorRow('ignored', 1)], ['ignored'])
    const found = async (query: string) =>
      (await list(query)).body.groups.map((g: { fingerprint: string }) => g.fingerprint).sort()

    expect(await found('?needsAttention=true&severity=critical')).toEqual(['crit'])
    expect(await found('?needsAttention=true&status=all&showIgnored=true')).toEqual(['crit', 'err'])
    expect(await found('?needsAttention=true&q=nothing')).toEqual([])
    expect(await found('?needsAttention=false')).toEqual(['crit', 'err'])
  })

  it('counts old alerts only when asked, and only for whole numbers of days', async () => {
    seed([errorRow('a', 10)])
    expect((await list()).body).not.toHaveProperty('olderThan')
    for (const days of ['0', '7,', 'week', '1.5', '9999', Array(11).fill(7).join()]) {
      const { status, body } = await list(`?countOlderThanDays=${days}`)
      expect(status, days).toBe(400)
      expect(body.error).toBe('Give up to 10 numbers of days to count for, like 7,30.')
    }
  })
})

describe('PATCH /api/admin/system/alerts', () => {
  it('moves every open row of every group named, and nothing else', async () => {
    seed([errorRow('a', 1), errorRow('a', 9, { status: 'acknowledged' }), errorRow('a', 12, { status: 'resolved' }), errorRow('b', 1), errorRow('c', 1)])

    const { status, body } = await patch({ fingerprints: ['a', 'b'], status: 'resolved' })

    expect(status).toBe(200)
    expect(body).toEqual({ success: true, status: 'resolved', matchedGroups: 2, changedGroups: 2, changedRows: 3 })
    expect(statusesOf('a')).toEqual(['resolved', 'resolved', 'resolved'])
    expect(statusesOf('c')).toEqual(['new'])
  })

  it('writes one audit row for the whole change and refreshes the badge', async () => {
    seed([errorRow('a', 1), errorRow('b', 1)])

    await patch({ fingerprints: ['a', 'b'], status: 'acknowledged' })

    expect(logAdminAction).toHaveBeenCalledTimes(1)
    expect(logAdminAction).toHaveBeenCalledWith(
      'admin-1',
      'admin@example.com',
      'system_alert_acknowledged',
      'system_error',
      undefined,
      { fingerprints: ['a', 'b'], status: 'acknowledged', changedGroups: 2, changedRows: 2 }
    )
    expect(revalidateAdminShell).toHaveBeenCalledTimes(1)
  })

  it('still closes the alert when the audit row cannot be written', async () => {
    seed([errorRow('a', 1)])
    logAdminAction.mockResolvedValueOnce(false)
    expect((await patch({ fingerprints: ['a'], status: 'resolved' })).status).toBe(200)
    expect(statusesOf('a')).toEqual(['resolved'])
  })

  it('leaves "last seen" alone', async () => {
    seed([errorRow('a', 3)])
    const before = rowsOf('a')[0].updated_at
    await patch({ fingerprints: ['a'], status: 'resolved' })
    expect(rowsOf('a')[0].updated_at).toBe(before)
  })

  // The logger keeps an acknowledged error quiet from this moment, see countsOnLatest.
  it('notes when a group was acknowledged on its newest row, and keeps the details', async () => {
    seed([errorRow('a', 9), errorRow('a', 1, { details: { stack: 'at x' } }), errorRow('b', 1), errorRow('c', 1)])
    const before = Date.now()

    const { body } = await patch({ fingerprints: ['a', 'b'], status: 'acknowledged' })

    expect(body).toMatchObject({ changedGroups: 2, changedRows: 3 })
    const [older, newest] = rowsOf('a')
    expect(newest.details).toEqual({ stack: 'at x', acknowledgedAt: expect.any(String) })
    expect(Date.parse((newest.details as { acknowledgedAt: string }).acknowledgedAt)).toBeGreaterThanOrEqual(before)
    expect(older.details).toBeNull()
    expect(rowsOf('b')[0].details).toEqual({ acknowledgedAt: expect.any(String) })
    expect(rowsOf('c')[0].details).toBeNull()
  })

  it('does not note a time when a group is closed', async () => {
    seed([errorRow('a', 1)])
    await patch({ fingerprints: ['a'], status: 'resolved' })
    expect(rowsOf('a')[0].details).toBeNull()
  })

  it('still acknowledges when the time cannot be noted', async () => {
    seed([errorRow('a', 1)])
    const from = state.db.from.bind(state.db)
    vi.spyOn(state.db, 'from').mockImplementation((table: string) => {
      const query = from(table)
      const update = query.update.bind(query)
      query.update = (payload: unknown) => {
        if ((payload as FakeRow).details) state.db.failing.set(table, { message: 'timeout' })
        return update(payload)
      }
      return query
    })

    const { status, body } = await patch({ fingerprints: ['a'], status: 'acknowledged' })

    expect(status).toBe(200)
    expect(body).toMatchObject({ changedGroups: 1 })
    expect(statusesOf('a')).toEqual(['acknowledged'])
    expect(logAdminRouteFailure).toHaveBeenCalledTimes(1)
  })

  it('takes a row id and closes the group that row belongs to', async () => {
    seed([errorRow('a', 1), errorRow('a', 9), errorRow('b', 1)])

    const { body } = await patch({ id: uuid(2), status: 'resolved' })

    expect(body).toMatchObject({ matchedGroups: 1, changedRows: 2 })
    expect(statusesOf('b')).toEqual(['new'])
  })

  it('reports 0 changes for a repeat, without a second audit row', async () => {
    seed([errorRow('a', 1, { status: 'resolved' })])
    const { status, body } = await patch({ fingerprints: ['a'], status: 'resolved' })
    expect(status).toBe(200)
    expect(body).toMatchObject({ matchedGroups: 1, changedGroups: 0, changedRows: 0 })
    expect(logAdminAction).not.toHaveBeenCalled()
  })

  it.each([{ fingerprints: ['gone'], status: 'resolved' }, { id: uuid(99), status: 'resolved' }])(
    'answers 404 when nothing matches %j',
    async (body) => {
      seed([errorRow('a', 1)])
      expect((await patch(body)).status).toBe(404)
      expect(logAdminAction).not.toHaveBeenCalled()
    }
  )

  it('resolves everything not seen for N days, and only that', async () => {
    seed([
      errorRow('old', 10),
      errorRow('old-ack', 12, { status: 'acknowledged' }),
      // One old row, but the problem is still happening.
      errorRow('busy', 10),
      errorRow('busy', 1),
      errorRow('recent', 2),
    ])

    const { body } = await patch({ olderThanDays: 7, status: 'resolved' })

    expect(body).toEqual({ success: true, status: 'resolved', matchedGroups: 2, changedGroups: 2, changedRows: 2 })
    expect(statusesOf('busy')).toEqual(['new', 'new'])
    expect(statusesOf('recent')).toEqual(['new'])
    expect(logAdminAction.mock.calls[0][5]).toMatchObject({ olderThanDays: 7, changedGroups: 2 })
  })

  it('clears a backlog of several hundred groups in one request', async () => {
    seed(Array.from({ length: 455 }, (_, i) => errorRow(`fp${i}`, 10)))
    const { body } = await patch({ olderThanDays: 7, status: 'resolved' })
    expect(body.changedGroups).toBe(455)
    expect(state.db.tables.system_errors.every((row) => row.status === 'resolved')).toBe(true)
  })

  it('is not an error when there is nothing old to resolve', async () => {
    seed([errorRow('a', 1)])
    const { status, body } = await patch({ olderThanDays: 7, status: 'resolved' })
    expect(status).toBe(200)
    expect(body.changedGroups).toBe(0)
  })

  it.each([
    {},
    { fingerprints: [], status: 'resolved' },
    { fingerprints: Array.from({ length: 101 }, (_, i) => `fp${i}`), status: 'resolved' },
    { fingerprints: ['a,severity.eq.critical'], status: 'resolved' },
    { fingerprints: ['a'], status: 'deleted' },
    { id: 'not-an-id', status: 'resolved' },
    { olderThanDays: 0, status: 'resolved' },
    { olderThanDays: 7, status: 'new' },
    { fingerprints: ['a'], olderThanDays: 7, status: 'resolved' },
  ])('refuses %j', async (body) => {
    seed([errorRow('a', 10)])
    const res = await patch(body)
    expect(res.status).toBe(400)
    expect(res.body.error).not.toBe('Invalid input')
    expect(statusesOf('a')).toEqual(['new'])
  })

  it('says so when the update fails', async () => {
    seed([errorRow('a', 1)])
    state.db.failing.set('system_errors', { message: 'timeout' })
    const { status, body } = await patch({ fingerprints: ['a'], status: 'resolved' })
    expect(status).toBe(500)
    expect(body.success).toBe(false)
    expect(logAdminAction).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/admin/system/errors', () => {
  it('moves the whole group, and answers 404 for an error that is gone', async () => {
    seed([errorRow('a', 1), errorRow('a', 9)])

    expect((await patch({ fingerprint: 'a', newStatus: 'resolved' }, patchError)).body).toMatchObject({ changedRows: 2 })
    expect(logAdminAction.mock.calls[0][2]).toBe('system_error_resolved')
    expect((await patch({ fingerprint: 'gone', newStatus: 'resolved' }, patchError)).status).toBe(404)
  })
})
