import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { EmailAutomationsService } from '@/lib/notifications/automations/service'

export const runtime = 'nodejs'

const hourUtc = z.number().int().min(0, 'Pick an hour from 0 to 23.').max(23, 'Pick an hour from 0 to 23.')
const dayOfWeek = z.number().int().min(0, 'Pick a day of the week.').max(6, 'Pick a day of the week.')

const bodySchema = z
  .object({
    weeklyRecap: z.object({ enabled: z.boolean(), dayOfWeek, hourUtc }).partial().optional(),
    dailyReminder: z.object({ enabled: z.boolean(), hourUtc }).partial().optional(),
  })
  .refine(
    (body) => [body.weeklyRecap, body.dailyReminder].some((schedule) => schedule && Object.keys(schedule).length > 0),
    'Nothing to change was sent.'
  )

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.automations.schedule.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/emails/automations/schedule',
  },
  async () => {
    const schedules = await EmailAutomationsService.getDigestSchedules()
    return NextResponse.json({ success: true, schedules })
  }
)

/** POST /api/admin/emails/automations/schedule: when the weekly recap and the daily reminder go out */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.automations.schedule.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/automations/schedule',
    body: bodySchema,
  },
  async ({ actor, body }) => {
    const admin = requireAdmin(actor)
    const result = await EmailAutomationsService.updateDigestSchedule(body)
    if (!result.success) {
      throw new RouteError(503, 'NOT_SAVED', result.error || 'The change was not saved. Try again in a minute.')
    }
    await logAdminAction(admin.userId, admin.email, 'email_digest_schedule_updated', 'system_settings', 'email_digest_schedules', body)

    const schedules = await EmailAutomationsService.getDigestSchedules()
    return NextResponse.json({ success: true, message: 'Schedule saved.', schedules })
  }
)
