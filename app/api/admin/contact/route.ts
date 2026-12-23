import { NextResponse } from 'next/server'
import { z } from 'zod'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { CONTACT_STATUS_VALUES, updateContactMessage } from '@/lib/admin/contact-service'
import { runCountedPage } from '@/lib/admin/counted-page'
import { logAdminAction } from '@/lib/admin/guard'
import { listFilter, uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { clampPagination, paginated, toRange } from '@/lib/api/pagination'
import { withRoute } from '@/lib/api/with-route'
import { createServiceRoleClient } from '@/lib/supabase'

const contactStatus = z.enum(CONTACT_STATUS_VALUES, 'That status does not exist.')

const listQuery = z.object({
  status: listFilter(contactStatus),
  limit: z.string().optional(),
  offset: z.string().optional(),
})

/** Send only what changes, with what was on screen before it. Notes that are null do not change. */
const updateSchema = z
  .object({
    messageId: uuidSchema,
    status: contactStatus.optional(),
    adminNotes: z.string().trim().max(5000, 'The notes can have at most 5000 characters.').nullish(),
    expectedStatus: contactStatus.optional(),
    expectedNotes: z.string().optional(),
  })
  .refine(({ status, adminNotes }) => status !== undefined || typeof adminNotes === 'string', 'There is nothing to save.')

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

    const { rows, total } = await runCountedPage<Record<string, unknown>>(
      () => {
        const query = createServiceRoleClient()
          .from('contact_messages')
          .select('*', { count: 'exact' })
          .order('created_at', { ascending: false })
          .order('id')
        return status ? query.eq('status', status) : query
      },
      from,
      to
    )

    // `messages` is an alias of `items` that older callers read.
    const body = paginated(rows, page, total)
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
  async ({ actor, body: { messageId, status, adminNotes, expectedStatus, expectedNotes } }) => {
    const admin = requireAdmin(actor)
    await updateContactMessage(messageId, {
      status,
      notes: adminNotes ?? undefined,
      seenStatus: expectedStatus,
      seenNotes: expectedNotes,
    })

    const action = `contact_message_${status ?? 'notes_saved'}`
    await logAdminAction(admin.userId, admin.email, action, 'contact_message', messageId, {
      status,
      adminNotes: typeof adminNotes === 'string',
    })
    revalidateAdminShell()
    return NextResponse.json({ success: true, messageId })
  }
)
