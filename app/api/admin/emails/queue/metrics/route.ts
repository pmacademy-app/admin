import { NextResponse } from 'next/server'
import { CommunicationsService } from '@/lib/admin/communications-service'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

/** GET /api/admin/emails/queue/metrics: what is waiting, the last 24 hours, and all-time totals */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.queue.metrics.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/emails/queue/metrics',
  },
  async () => NextResponse.json({ success: true, metrics: await CommunicationsService.getQueueMetrics() })
)
