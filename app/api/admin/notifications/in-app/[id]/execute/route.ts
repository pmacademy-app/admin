import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst, seenVersions, sendLimit } from '@/lib/admin/comms-route'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { requireUuidParam } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'
export const maxDuration = 60

const bodySchema = z.object({
  expectedCount: z.number().int().min(0).optional(),
  confirmStale: z.boolean().optional(),
  expectedUpdatedAt: seenVersions.expectedUpdatedAt,
})

/** POST /api/admin/notifications/in-app/[id]/execute: send to everyone who does not have it yet */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.in_app.id.execute.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/in-app/[id]/execute',
    body: bodySchema,
    rateLimit: sendLimit('in_app_execute'),
  },
  async ({ actor, params, body }) => {
    const id = requireUuidParam(params.id)
    const recordAudit = auditFirst(requireAdmin(actor), 'in_app_notification_executed', 'in_app_broadcast', id)
    return NextResponse.json(await InAppManagerService.executeBroadcast(id, { ...body, recordAudit }))
  }
)
