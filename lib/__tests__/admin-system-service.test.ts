import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createRecordingSupabase, type QueryResult, type RecordedQuery } from './helpers/recording-supabase'

const { state, deliverOutOfBandAlert } = vi.hoisted(() => ({
  state: { client: null as unknown },
  deliverOutOfBandAlert: vi.fn(async (): Promise<{ delivered: boolean; reason?: string }> => ({ delivered: true })),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.client }))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }))
vi.mock('@/lib/monitoring/out-of-band-alert', () => ({ deliverOutOfBandAlert }))
vi.mock('@/lib/monitoring/logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/monitoring/logger')>()),
  logErrorReport: vi.fn(async () => 'row'),
}))
vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: async () => ({ authorized: true, userId: 'admin-1', email: 'admin@example.com', statusCode: 200 }),
  logAdminAction: vi.fn(async () => true),
}))
vi.mock('@/lib/admin/service', () => ({
  AdminConsoleService: { getEmailQueueOverview: async () => ({ failed: true }) },
}))

import { GET as getAudit } from '@/app/api/admin/system/audit/route'
import { SystemService } from '@/lib/admin/system-service'
import { logErrorReport } from '@/lib/monitoring/logger'
import { auditActionLabel } from '@/lib/admin/audit-labels'

let calls: RecordedQuery[] = []
function connect(respond: (query: RecordedQuery) => QueryResult, overrides: Record<string, unknown> = {}) {
  const recording = createRecordingSupabase(respond)
  calls = recording.calls
  state.client = { ...recording.client, ...overrides }
}

beforeEach(() => {
  deliverOutOfBandAlert.mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('GET /api/admin/system/audit', () => {
  const audit = async (query: string) => {
    connect(() => ({ data: [], count: 0 }))
    const res = await getAudit(new Request(`http://localhost:3000/api/admin/system/audit${query}`))
    return { status: res.status, body: await res.json(), filters: calls.find((q) => q.table === 'admin_audit_logs')?.filters ?? [] }
  }

  // SYS-19 / SEC-9: the target went into the filter string as typed.
  it('treats filter syntax in the target as text', async () => {
    const { filters } = await audit(`?target=${encodeURIComponent('x%,admin_email.neq.a')}`)
    expect(filters).toEqual([
      {
        op: 'or',
        column: '',
        value: 'target_resource.ilike."%x\\\\%,admin\\\\_email.neq.a%",target_id.ilike."%x\\\\%,admin\\\\_email.neq.a%"',
      },
    ])
  })

  it('escapes wildcards in the admin filter', async () => {
    const { filters } = await audit(`?admin=${encodeURIComponent('100%_a')}`)
    expect(filters).toEqual([{ op: 'ilike', column: 'admin_email', value: '%100\\%\\_a%' }])
  })

  it('reads a calendar day in India time and includes all of it', async () => {
    const { filters } = await audit('?from=2026-12-22&to=2026-12-23')
    expect(filters).toEqual([
      { op: 'gte', column: 'created_at', value: '2026-12-21T18:30:00.000Z' },
      { op: 'lt', column: 'created_at', value: '2026-12-23T18:30:00.000Z' },
    ])
  })

  it('finds actions by the label the page shows', async () => {
    const { filters } = await audit(`?action=${encodeURIComponent('turned off')}`)
    expect(String(filters[0].value)).toContain('action.in.(disable_feature_flag)')
  })

  it.each(['?from=yesterday', '?to=2026-02-31', '?from=2026-12-22,or(id.eq.1)'])('refuses the date in %s', async (query) => {
    expect((await audit(query)).status).toBe(400)
  })

  it('ignores the empty values the filter form sends', async () => {
    const { status, filters } = await audit('?admin=&action=&target=&from=&to=&page=1&pageSize=25')
    expect(status).toBe(200)
    expect(filters).toEqual([])
  })

  // PostgREST answers a page past the end with an error, not with an empty page.
  it('shows an empty page with the real total when the page is past the end', async () => {
    vi.mocked(logErrorReport).mockClear()
    connect((query) =>
      (query.range?.[0] ?? 0) >= 30
        ? { data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } }
        : { data: [], count: 30 }
    )

    const res = await getAudit(new Request('http://localhost:3000/api/admin/system/audit?action=login&page=9&pageSize=25'))

    const body = await res.json()
    expect(body).toMatchObject({ entries: [], total: 30, page: 9, totalPages: 2 })
    expect(body.failed).toBeUndefined()
    expect(logErrorReport).not.toHaveBeenCalled()
    // The total is for the filtered list.
    expect(calls.map((query) => query.filters)).toEqual([calls[0].filters, calls[0].filters])
  })

  it('says it failed, and records why, when the log cannot be read', async () => {
    vi.mocked(logErrorReport).mockClear()
    connect(() => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }))
    expect(await SystemService.getAuditLog({ page: 2 })).toMatchObject({ entries: [], failed: true })
    expect(vi.mocked(logErrorReport).mock.calls[0][0].details?.error).toContain('statement timeout')
  })

  it('returns a plain-language label with each entry', async () => {
    connect(() => ({
      count: 2,
      data: ['disable_feature_flag', 'some_new.action'].map((action, i) => ({
        id: `log-${i}`,
        admin_user_id: null,
        admin_email: 'admin@example.com',
        action,
        target_resource: 'feature_flag',
        target_id: null,
        metadata: null,
        created_at: '2026-12-22T10:00:00Z',
      })),
    }))
    const { entries } = await SystemService.getAuditLog({})
    expect(entries.map((entry) => entry.label)).toEqual(['Turned off a feature flag', 'Some new action'])
    expect(auditActionLabel('ARCHIVE_BROADCAST')).toBe('Archive broadcast')
  })
})

// SYS-20: the "already sent today" marker lived in memory, so every server sent its own alert.
describe('storage alert', () => {
  const NEARLY_FULL = 400 * 1024 * 1024
  /** The `system_settings` row, held outside the service like the real table is. */
  let row: { updated_at: string } | null

  function connectWithSize(bytes: number) {
    connect(
      (query) => {
        if (query.table !== 'system_settings') return { data: [], count: 0 }
        if (query.op === 'insert') {
          if (row) return { data: null, error: { message: 'duplicate key', code: '23505' } }
          row = query.payload as { updated_at: string }
          return { data: null }
        }
        if (query.op === 'update') {
          const before = query.filters.find((f) => f.op === 'lt')?.value as string | undefined
          if (!row || (before && !(row.updated_at < before))) return { data: [] }
          row = query.payload as { updated_at: string }
          return { data: [{ key: 'database_size_alert' }] }
        }
        return { data: [] }
      },
      { rpc: async () => ({ data: bytes, error: null }) }
    )
  }
  /** A new server: nothing in memory from the last one. */
  async function visitFromNewServer() {
    vi.resetModules()
    const { SystemService: fresh } = await import('@/lib/admin/system-service')
    await fresh.getHealthOverview()
  }

  beforeEach(() => {
    row = null
  })

  it('is sent once, however many servers look at the page that day', async () => {
    connectWithSize(NEARLY_FULL)
    await Promise.all([SystemService.getHealthOverview(), SystemService.getServiceDetails()])
    await visitFromNewServer()
    expect(deliverOutOfBandAlert).toHaveBeenCalledTimes(1)
  })

  it('is sent again the next day', async () => {
    connectWithSize(NEARLY_FULL)
    row = { updated_at: new Date(Date.now() - 25 * 3_600_000).toISOString() }
    await SystemService.getHealthOverview()
    expect(deliverOutOfBandAlert).toHaveBeenCalledTimes(1)
  })

  it('is tried again when it could not be delivered', async () => {
    connectWithSize(NEARLY_FULL)
    deliverOutOfBandAlert.mockResolvedValueOnce({ delivered: false, reason: 'failed' })
    await SystemService.getHealthOverview()
    await SystemService.getHealthOverview()
    expect(deliverOutOfBandAlert).toHaveBeenCalledTimes(2)
  })

  it('is not sent while there is room', async () => {
    connectWithSize(100 * 1024 * 1024)
    await SystemService.getHealthOverview()
    expect(deliverOutOfBandAlert).not.toHaveBeenCalled()
  })
})

describe('service details', () => {
  it('reports sign-in as not reachable when the auth service answers with an error', async () => {
    connect(() => ({ data: [], count: 0 }), {
      // What supabase-js really returns on failure: an empty list next to the error.
      auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: { message: 'bad gateway' } }) } },
    })
    const overview = await SystemService.getHealthOverview()
    expect(overview.services.find((service) => service.id === 'auth')).toMatchObject({ status: 'degraded', summary: 'Not reachable' })
  })

  it('explains a status in the words the page uses for it', async () => {
    connect(() => ({ data: [], count: 0 }), { auth: { admin: { listUsers: async () => ({ data: {}, error: null }) } } })
    const { email, queue, ...rest } = await SystemService.getServiceDetails()
    expect(email.note).toContain('Email needs a look when 5 or more sends fail in 24 hours')
    expect(queue.note).toContain('The queue needs a look only when an email is still waiting 30 minutes after it was due.')
    for (const { note } of [email, queue, ...Object.values(rest)]) expect(note ?? '').not.toMatch(/degraded|heartbeat/i)
  })

  it('says when a card could not read its recent errors', async () => {
    connect((query) => (query.table === 'system_errors' && query.limit ? { data: null, error: { message: 'down' } } : { data: [], count: 0 }))
    const details = await SystemService.getServiceDetails()
    expect(details.email).toMatchObject({ recentErrors: [], recentErrorsFailed: true })
  })

  it('claims nothing about errors it did not look up', async () => {
    connect(() => ({ data: [], count: 0 }))
    const { notifications } = await SystemService.getServiceDetails()
    expect(notifications.recentErrors).toBeUndefined()
    expect(notifications.note).toContain('no errors are listed here')
  })

  it('does not say a service has no errors when nothing could be read', async () => {
    connect(() => {
      throw new Error('no connection')
    })
    const { notifications, ...rest } = await SystemService.getServiceDetails()
    expect(notifications.recentErrors).toBeUndefined()
    for (const service of Object.values(rest)) {
      expect(service, service.id).toMatchObject({ status: 'unknown', recentErrors: [], recentErrorsFailed: true })
    }
  })

  it('shows Brevo and general email errors on the email card, not only Resend', async () => {
    connect(() => ({ data: [], count: 0 }))
    await SystemService.getServiceDetails()
    const categories = calls.filter((q) => q.table === 'system_errors' && q.limit === 10).map((q) => q.filters[0].value)
    expect(categories).toContainEqual(['email', 'resend', 'brevo'])
    expect(categories).toContainEqual(['db', 'system'])
  })
})
