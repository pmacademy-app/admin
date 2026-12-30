import { NextResponse } from 'next/server'
import { z } from 'zod'

import { bulkItems, bulkMessage } from '@/lib/admin/bulk-status'
import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { CONTACT_STATUS_VALUES, updateContactStatuses } from '@/lib/admin/contact-service'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

const bodySchema = z
  .object({ status: z.enum(CONTACT_STATUS_VALUES, 'That status does not exist.'), items: bulkItems({}) })
  .strict()

/** POST /api/admin/contact/bulk: one status for many messages. */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.contact.bulk.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/contact/bulk',
    body: bodySchema,
  },
  async ({ actor, body: { status, items } }) => {
    const admin = requireAdmin(actor)
    const result = await updateContactStatuses(status, items)
    if (result.changed.length > 0) {
      await logAdminAction(admin.userId, admin.email, `contact_message_${status}`, 'contact_message', undefined, {
        count: result.changed.length,
        ids: result.changed,
      })
    }
    revalidateAdminShell()
    return NextResponse.json({ success: true, ...result, message: bulkMessage(result) })
  }
)
