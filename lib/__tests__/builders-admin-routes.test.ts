import { describe, it, expect, vi, beforeEach } from 'vitest'

import { SupabaseFake } from './helpers/supabase-fake'

/**
 * Prodily Builders admin routes: PATCH /api/admin/builders/contributions/[id] (status) and
 * POST /api/admin/builders/contributions/[id]/notes. Admin only; 400 bad id, invalid
 * transition and missing reason; 404; 409 stale; 200 with the row and an audit row.
 */

let fake: SupabaseFake
const requireAdminUser = vi.fn()

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => fake }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn }))
// Only the session check is replaced; the real audit writers insert into the fake.
vi.mock('@/lib/admin/guard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/guard')>()),
  requireAdminUser: (...args: unknown[]) => requireAdminUser(...args),
}))

const ID = '11111111-2222-4333-8444-555555555555'
const MISSING = '99999999-2222-4333-8444-555555555555'
const ADMIN = { authorized: true, userId: 'adm-1', email: 'adm@example.com' }

function seedContribution(status = 'new') {
  fake.seed('builder_contributions', [
    {
      id: ID,
      reference: 'PB-ABC234',
      name: 'Asha',
      email: 'asha@example.com',
      title: 'Dark mode for lessons',
      status,
      updated_at: '2026-11-30T10:00:00.000Z',
    },
  ])
  fake.seed('builder_contribution_events', [])
  fake.seed('admin_audit_logs', [])
}

/** A small stand-in for the SQL function: same guard order and result codes. */
function installSetStatusRpc() {
  fake.setRpcHandler('builder_contribution_set_status', (args) => {
    const a = args as Record<string, string | null>
    const rows = fake.getTableRows('builder_contributions')
    const target = rows.find((r) => r.id === a.p_id)
    if (!target) return 'not_found'
    if (target.status !== a.p_expected_status) return 'stale'
    target.status = a.p_to_status
    target.updated_at = new Date().toISOString()
    fake.getTableRows('builder_contribution_events').push({
      id: 'evt-status',
      contribution_id: a.p_id,
      kind: 'status_change',
      from_status: a.p_expected_status,
      to_status: a.p_to_status,
      body: a.p_reason ?? a.p_outcome_note,
      actor_id: a.p_actor_id,
      actor_email: a.p_actor_email,
    })
    return 'ok'
  })
}

async function patch(id: string, body: unknown) {
  const { NextRequest } = await import('next/server')
  const { PATCH } = await import('../../app/api/admin/builders/contributions/[id]/route')
  const req = new NextRequest(`http://localhost:3000/api/admin/builders/contributions/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return PATCH(req, { params: Promise.resolve({ id }) })
}

async function postNote(id: string, body: unknown) {
  const { NextRequest } = await import('next/server')
  const { POST } = await import('../../app/api/admin/builders/contributions/[id]/notes/route')
  const req = new NextRequest(`http://localhost:3000/api/admin/builders/contributions/${id}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return POST(req, { params: Promise.resolve({ id }) })
}

beforeEach(() => {
  fake = new SupabaseFake()
  seedContribution()
  installSetStatusRpc()
  requireAdminUser.mockReset().mockResolvedValue(ADMIN)
})

describe('PATCH /api/admin/builders/contributions/[id]', () => {
  it('refuses a guest with 401 and a non-admin with 403', async () => {
    requireAdminUser.mockResolvedValue({ authorized: false, statusCode: 401, error: 'Authentication required' })
    expect((await patch(ID, { expectedStatus: 'new', toStatus: 'under_review' })).status).toBe(401)
    requireAdminUser.mockResolvedValue({ authorized: false, statusCode: 403, userId: 'u1', error: 'denied' })
    expect((await patch(ID, { expectedStatus: 'new', toStatus: 'under_review' })).status).toBe(403)
    expect(fake.getTableRows('builder_contributions')[0].status).toBe('new')
  })

  it('answers 400 for a bad id', async () => {
    const res = await patch('not-a-uuid', { expectedStatus: 'new', toStatus: 'under_review' })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('INVALID_ID')
  })

  it('answers 400 for a transition the rules do not allow', async () => {
    const res = await patch(ID, { expectedStatus: 'new', toStatus: 'shipped' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/cannot move from New to Shipped/)
  })

  it('answers 400 when a required reason or outcome is missing', async () => {
    const res = await patch(ID, { expectedStatus: 'new', toStatus: 'closed' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/reason/i)
    const blank = await patch(ID, { expectedStatus: 'new', toStatus: 'needs_info', reason: '   ' })
    expect(blank.status).toBe(400)
  })

  it('maps an RPC reason_required to 400 REASON_REQUIRED', async () => {
    fake.setRpcHandler('builder_contribution_set_status', () => 'reason_required')
    const res = await patch(ID, { expectedStatus: 'new', toStatus: 'closed', reason: 'x' })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('REASON_REQUIRED')
  })

  it('answers 404 for a contribution that does not exist', async () => {
    const res = await patch(MISSING, { expectedStatus: 'new', toStatus: 'under_review' })
    expect(res.status).toBe(404)
  })

  it('answers 409 STALE when the status moved since the admin loaded it', async () => {
    seedContribution('under_review')
    const res = await patch(ID, { expectedStatus: 'new', toStatus: 'accepted' })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.code).toBe('STALE')
    expect(body.error).toMatch(/Reload/)
    expect(fake.getTableRows('admin_audit_logs')).toHaveLength(0)
  })

  it('applies the change, returns the updated row and writes the audit row', async () => {
    const res = await patch(ID, { expectedStatus: 'new', toStatus: 'closed', reason: 'Duplicate of PB-XYZ234' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ success: true, auditRecorded: true, contribution: { id: ID, status: 'closed' } })
    const auditRows = fake.getTableRows('admin_audit_logs')
    expect(auditRows).toHaveLength(1)
    expect(auditRows[0]).toMatchObject({
      admin_user_id: 'adm-1',
      admin_email: 'adm@example.com',
      action: 'builders.status_change',
      target_resource: 'builder_contribution',
      target_id: ID,
    })
    expect(fake.getTableRows('builder_contribution_events')[0]).toMatchObject({
      kind: 'status_change',
      from_status: 'new',
      to_status: 'closed',
      body: 'Duplicate of PB-XYZ234',
      actor_email: 'adm@example.com',
    })
  })
})

describe('POST /api/admin/builders/contributions/[id]/notes', () => {
  it('refuses a non-admin with 403', async () => {
    requireAdminUser.mockResolvedValue({ authorized: false, statusCode: 403, userId: 'u1', error: 'denied' })
    expect((await postNote(ID, { body: 'hello' })).status).toBe(403)
    expect(fake.getTableRows('builder_contribution_events')).toHaveLength(0)
  })

  it('validates the id and the note length', async () => {
    expect((await postNote('bad', { body: 'hello' })).status).toBe(400)
    expect((await postNote(ID, { body: '' })).status).toBe(400)
    expect((await postNote(ID, { body: 'x'.repeat(4001) })).status).toBe(400)
    expect((await postNote(ID, { body: 'ok', extra: true })).status).toBe(400)
  })

  it('answers 404 for a contribution that does not exist', async () => {
    expect((await postNote(MISSING, { body: 'hello' })).status).toBe(404)
  })

  it('adds the note, bumps updated_at and writes the audit row', async () => {
    const res = await postNote(ID, { body: 'Line one\nLine two' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ success: true, auditRecorded: true, contribution: { id: ID } })
    expect(body.contribution.updated_at).not.toBe('2026-11-30T10:00:00.000Z')
    expect(fake.getTableRows('builder_contribution_events')[0]).toMatchObject({
      contribution_id: ID,
      kind: 'note',
      body: 'Line one\nLine two',
      actor_id: 'adm-1',
    })
    expect(fake.getTableRows('admin_audit_logs')[0]).toMatchObject({ action: 'builders.note_add', target_id: ID })
  })
})
