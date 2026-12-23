import { NextResponse } from 'next/server'
import { withRoute } from '@/lib/api/with-route'
import { createServiceRoleClient } from '@/lib/supabase'

/** GET /api/admin/notifications: the 50 newest notification events */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/notifications',
  },
  async () => {
    const { data: events, error } = await createServiceRoleClient()
      .from('notification_events')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id')
      .limit(50)
    if (error) throw new Error(`The notification events could not be read: ${error.message}`)
    return NextResponse.json({ success: true, count: events.length, events })
  }
)
