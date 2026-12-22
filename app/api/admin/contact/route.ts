import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { logAdminAction } from '@/lib/admin/guard'
import { listFilter, uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { clampPagination, paginated, toRange } from '@/lib/api/pagination'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { createServiceRoleClient } from '@/lib/supabase'

/** From migration 20260810000002. The table has no check of its own, so this is the only one. */
const contactStatus = z.enum(['new', 'in_progress', 'replied', 'archived'], 'That status does not exist.')

const listQuery = z.object({
  status: listFilter(contactStatus),
  limit: z.string().optional(),
  offset: z.string().optional(),
})

const updateSchema = z.object({
  messageId: uuidSchema,
  status: contactStatus,
  adminNotes: z.string().trim().max(5000, 'The notes can have at most 5000 characters.').nullish(),
})

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.contact.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/contact',
    query: listQuery,
  },
  async ({ query: { status, limit, offset } }) => {
    const page = clampPagination({ limit, offset })
    const { from, to } = toRange(page)

    let query = createServiceRoleClient()
      .from('contact_messages')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to)
    if (status) query = query.eq('status', status)

    const { data, error, count } = await query
    if (error) throw new Error(`The contact messages could not be read: ${error.message}`)

    // `messages` is an alias of `items` that older callers read.
    const body = paginated(data, page, count)
    return NextResponse.json({ ...body, messages: body.items })
  }
)

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.contact.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/contact',
    body: updateSchema,
  },
  async ({ actor, body: { messageId, status, adminNotes } }) => {
    const admin = requireAdmin(actor)
    const { data, error } = await createServiceRoleClient()
      .from('contact_messages')
      .update({ status, ...(typeof adminNotes === 'string' ? { admin_notes: adminNotes } : {}) })
      .eq('id', messageId)
      .select('id')
      .maybeSingle()
    if (error) throw new Error(`The message could not be saved: ${error.message}`)
    if (!data) throw new RouteError(404, 'NOT_FOUND', 'This message no longer exists. Refresh the list.')

    await logAdminAction(admin.userId, admin.email, `contact_message_${status}`, 'contact_message', messageId, {
      status,
      adminNotes: Boolean(adminNotes),
    })
    revalidateAdminShell()
    return NextResponse.json({ success: true, messageId })
  }
)
