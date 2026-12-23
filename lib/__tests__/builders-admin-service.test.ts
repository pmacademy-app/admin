import { describe, it, expect, vi, beforeEach } from 'vitest'

import { createRecordingSupabase, eqValue, type RecordedQuery, type QueryResult } from './helpers/recording-supabase'

/**
 * Prodily Builders admin service: server-side paging, filters, escaped search, the sort
 * whitelist, the status RPC result mapping and the audit calls.
 */

const audit = vi.hoisted(() => ({
  logAdminAction: vi.fn(async () => {}),
  logAdminActionStrict: vi.fn(async () => true),
}))

let responder: (q: RecordedQuery) => QueryResult = () => ({ data: [], count: 0 })
let calls: RecordedQuery[] = []
const rpc = vi.fn()

vi.mock('@/lib/supabase', () => ({
  createServiceRoleClient: () => {
    const recording = createRecordingSupabase((q) => responder(q))
    calls = recording.calls
    return { ...recording.client, rpc }
  },
}))
vi.mock('@/lib/admin/guard', () => audit)

import {
  addBuilderNote,
  getBuilderDetail,
  getBuildersKpis,
  getBuildersPage,
  normalizeBuildersFilters,
  setBuilderStatus,
} from '@/lib/admin/builders-service'
import { buildIlikeOrFilter } from '@/lib/admin/search-filter'

const ID = '11111111-2222-4333-8444-555555555555'
const ACTOR = { userId: 'adm-1', email: 'adm@example.com' }

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    reference: 'PB-ABC234',
    user_id: null,
    name: 'Asha',
    email: 'asha@example.com',
    linkedin_url: null,
    contribution_type: 'ideas_features',
    title: 'Dark mode for lessons',
    description: 'A long enough description of the idea.',
    links: [],
    status: 'new',
    credit_preference: 'ask_first',
    terms_version: '2026-11-30',
    terms_accepted_at: '2026-11-30T10:00:00.000Z',
    decision_reason: null,
    outcome_note: null,
    first_reviewed_at: null,
    status_changed_at: '2026-11-30T10:00:00.000Z',
    closed_at: null,
    created_at: '2026-11-30T10:00:00.000Z',
    updated_at: '2026-11-30T10:00:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  responder = () => ({ data: [], count: 0 })
  calls = []
  rpc.mockReset()
  audit.logAdminAction.mockClear()
  audit.logAdminActionStrict.mockReset().mockResolvedValue(true)
})

describe('normalizeBuildersFilters', () => {
  it('defaults to status new, newest first, page 1', () => {
    expect(normalizeBuildersFilters()).toEqual({
      status: 'new',
      type: null,
      from: null,
      to: null,
      q: '',
      sort: 'newest',
      page: 1,
    })
  })

  it('drops unknown values and impossible dates', () => {
    const f = normalizeBuildersFilters({
      status: 'deleted',
      type: 'memes',
      from: '2026-02-30',
      to: 'yesterday',
      sort: 'created_at; drop table',
      page: '-3',
    })
    expect(f).toMatchObject({ status: 'new', type: null, from: null, to: null, sort: 'newest', page: 1 })
    expect(normalizeBuildersFilters({ status: 'all', type: 'design_experience', from: '2026-11-01' })).toMatchObject({
      status: 'all',
      type: 'design_experience',
      from: '2026-11-01',
    })
  })
})

describe('getBuildersPage', () => {
  it('pages 25 at a time with an exact count, default filter new, newest first', async () => {
    responder = () => ({ data: [row()], count: 1 })
    const page = await getBuildersPage({})
    expect(page).toMatchObject({ total: 1, page: 1, pageSize: 25, failed: false })
    expect(page.items).toHaveLength(1)
    const q = calls[0]
    expect(q.table).toBe('builder_contributions')
    expect(q.range).toEqual([0, 24])
    expect(eqValue(q, 'status')).toBe('new')
    expect(q.order[0]).toEqual({ column: 'created_at', ascending: false })
  })

  it('applies page, type, status=all, and whole India days like the dates in the list', async () => {
    await getBuildersPage({ status: 'all', type: 'research_insights', from: '2026-11-01', to: '2026-11-30', page: '3' })
    const q = calls[0]
    expect(q.range).toEqual([50, 74])
    expect(eqValue(q, 'status')).toBeUndefined()
    expect(eqValue(q, 'contribution_type')).toBe('research_insights')
    expect(q.filters).toContainEqual({ column: 'created_at', op: 'gte', value: '2026-10-31T18:30:00.000Z' })
    expect(q.filters).toContainEqual({ column: 'created_at', op: 'lt', value: '2026-11-30T18:30:00.000Z' })
  })

  it('escapes the search term and matches reference, title, name and email', async () => {
    const term = 'pb_%,is_admin.eq.true'
    await getBuildersPage({ q: term })
    const or = calls[0].filters.find((f) => f.op === 'or')
    expect(or?.value).toBe(buildIlikeOrFilter(['reference', 'title', 'name', 'email'], term))
    const value = String(or?.value)
    expect(value).toContain('reference.ilike.')
    expect(value).toContain('email.ilike.')
    // Wildcards escaped and the whole pattern quoted, so the comma cannot add a condition.
    expect(value).toContain('\\\\%')
    expect(value).toContain('\\\\_')
    expect(value.split('.ilike.').length - 1).toBe(4)
  })

  it('only sorts by whitelisted orders', async () => {
    await getBuildersPage({ sort: 'updated' })
    expect(calls[0].order[0]).toEqual({ column: 'updated_at', ascending: false })
    await getBuildersPage({ sort: 'oldest' })
    expect(calls[0].order[0]).toEqual({ column: 'created_at', ascending: true })
    await getBuildersPage({ sort: 'email' })
    expect(calls[0].order[0]).toEqual({ column: 'created_at', ascending: false })
  })

  it('reports a failed read instead of throwing', async () => {
    responder = () => ({ error: { message: 'connection reset' } })
    const page = await getBuildersPage({})
    expect(page).toMatchObject({ items: [], total: 0, available: true, failed: true })
  })

  it.each(['42P01', 'PGRST205'])('says Builders is not available when the table is missing (%s)', async (code) => {
    // As the real client does it: a head request for a missing table gives no error and no count.
    responder = (q) => (q.head ? { count: null } : { error: { message: 'no such table', code } })
    expect(await getBuildersPage({})).toMatchObject({ items: [], available: false, failed: false })
    expect(await getBuildersKpis()).toMatchObject({ available: false, failed: false })
  })
})

describe('counts', () => {
  it('returns real counts per status and the total', async () => {
    const counts: Record<string, number> = { new: 4, under_review: 2, needs_info: 1, accepted: 3, shipped: 5, closed: 6 }
    responder = (q) => {
      const status = eqValue(q, 'status') as string | undefined
      return { count: status ? counts[status] : 21 }
    }
    const kpis = await getBuildersKpis()
    expect(kpis).toEqual({ total: 21, byStatus: counts, available: true, failed: false })
  })

  it('marks KPIs failed when a count errors', async () => {
    responder = () => ({ error: { message: 'boom' } })
    expect(await getBuildersKpis()).toMatchObject({ available: true, failed: true })
  })
})

describe('getBuilderDetail', () => {
  it('returns the row and its events oldest first, and audits the view', async () => {
    const events = [{ id: 'e1', kind: 'submitted', created_at: '2026-11-30T10:00:00.000Z' }]
    responder = (q) => (q.table === 'builder_contributions' ? { data: row() } : { data: events })
    const detail = await getBuilderDetail(ID, ACTOR)
    expect(detail).toMatchObject({ status: 'ok', contribution: { reference: 'PB-ABC234' }, events })
    const eventsQuery = calls.find((q) => q.table === 'builder_contribution_events')!
    expect(eqValue(eventsQuery, 'contribution_id')).toBe(ID)
    expect(eventsQuery.order[0]).toEqual({ column: 'created_at', ascending: true })
    expect(audit.logAdminAction).toHaveBeenCalledWith('adm-1', 'adm@example.com', 'builders.view', 'builder_contribution', ID, {
      reference: 'PB-ABC234',
    })
    expect(audit.logAdminActionStrict).not.toHaveBeenCalled()
  })

  it('answers not_found for a bad id without querying, and does not audit a missing row', async () => {
    expect(await getBuilderDetail('not-a-uuid', ACTOR)).toEqual({ status: 'not_found' })
    expect(calls).toHaveLength(0)
    responder = () => ({ data: null })
    expect(await getBuilderDetail(ID, ACTOR)).toEqual({ status: 'not_found' })
    expect(audit.logAdminAction).not.toHaveBeenCalled()
  })
})

describe('setBuilderStatus', () => {
  const input = {
    id: ID,
    expectedStatus: 'new' as const,
    toStatus: 'closed' as const,
    reason: '  Out of scope  ',
    actor: ACTOR,
  }

  it('calls the RPC with the actor and maps ok to the updated row plus a strict audit', async () => {
    rpc.mockResolvedValue({ data: 'ok', error: null })
    responder = () => ({ data: row({ status: 'closed' }) })
    const result = await setBuilderStatus(input)
    expect(rpc).toHaveBeenCalledWith('builder_contribution_set_status', {
      p_id: ID,
      p_expected_status: 'new',
      p_to_status: 'closed',
      p_reason: 'Out of scope',
      p_outcome_note: null,
      p_actor_id: 'adm-1',
      p_actor_email: 'adm@example.com',
    })
    expect(result).toMatchObject({ result: 'ok', contribution: { status: 'closed' }, auditRecorded: true })
    expect(audit.logAdminActionStrict).toHaveBeenCalledWith(
      'adm-1',
      'adm@example.com',
      'builders.status_change',
      'builder_contribution',
      ID,
      expect.objectContaining({ fromStatus: 'new', toStatus: 'closed', reference: 'PB-ABC234' })
    )
  })

  it.each(['not_found', 'stale', 'invalid_transition', 'reason_required', 'outcome_required'] as const)(
    'maps %s without auditing',
    async (code) => {
      rpc.mockResolvedValue({ data: code, error: null })
      expect(await setBuilderStatus(input)).toEqual({ result: code })
      expect(audit.logAdminActionStrict).not.toHaveBeenCalled()
    }
  )

  it('treats an RPC error or an unknown code as failed', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'function missing' } })
    expect(await setBuilderStatus(input)).toEqual({ result: 'failed' })
    rpc.mockResolvedValue({ data: 'maybe', error: null })
    expect(await setBuilderStatus(input)).toEqual({ result: 'failed' })
  })

  it('reports auditRecorded false when the strict audit fails', async () => {
    rpc.mockResolvedValue({ data: 'ok', error: null })
    responder = () => ({ data: row({ status: 'closed' }) })
    audit.logAdminActionStrict.mockResolvedValue(false)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await setBuilderStatus(input)).toMatchObject({ result: 'ok', auditRecorded: false })
  })

  it('rejects a bad id before calling the RPC', async () => {
    expect(await setBuilderStatus({ ...input, id: 'x' })).toEqual({ result: 'not_found' })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('addBuilderNote', () => {
  it('inserts a note event, bumps updated_at and audits strictly', async () => {
    responder = (q) => (q.table === 'builder_contributions' && q.op === 'select' ? { data: row() } : { data: null })
    const result = await addBuilderNote({ id: ID, body: '  Called the contributor.  ', actor: ACTOR })
    expect(result).toMatchObject({ result: 'ok', auditRecorded: true })
    const insert = calls.find((q) => q.op === 'insert')!
    expect(insert.table).toBe('builder_contribution_events')
    expect(insert.payload).toEqual({
      contribution_id: ID,
      kind: 'note',
      body: 'Called the contributor.',
      actor_id: 'adm-1',
      actor_email: 'adm@example.com',
    })
    const update = calls.find((q) => q.op === 'update')!
    expect(update.table).toBe('builder_contributions')
    expect(eqValue(update, 'id')).toBe(ID)
    expect(update.payload).toHaveProperty('updated_at')
    expect(audit.logAdminActionStrict).toHaveBeenCalledWith(
      'adm-1',
      'adm@example.com',
      'builders.note_add',
      'builder_contribution',
      ID,
      { reference: 'PB-ABC234', length: 'Called the contributor.'.length }
    )
  })

  it('answers not_found when the contribution does not exist', async () => {
    responder = () => ({ data: null })
    expect(await addBuilderNote({ id: ID, body: 'hello', actor: ACTOR })).toEqual({ result: 'not_found' })
    expect(calls.some((q) => q.op === 'insert')).toBe(false)
    expect(audit.logAdminActionStrict).not.toHaveBeenCalled()
  })
})
