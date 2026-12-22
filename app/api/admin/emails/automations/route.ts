import { NextResponse } from 'next/server'
import { z } from 'zod'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { EmailAutomationsService } from '@/lib/notifications/automations/service'
import type { EmailAutomationKey } from '@/lib/notifications/automations/types'

const bodySchema = z.object({
  settingKey: z.enum(['toggle', 'global_pause', 'daily_limit'], 'Missing settingKey or payload'),
  payload: z.object(
    {
      automationKey: z
        .string()
        .max(120)
        .transform((key) => key as EmailAutomationKey)
        .optional(),
      enabled: z.boolean().optional(),
      limit: z.number().optional(),
    },
    'Missing settingKey or payload'
  ),
})

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.automations.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/emails/automations',
  },
  async () => {
    const state = await EmailAutomationsService.getState()
    return NextResponse.json({ success: true, state })
  }
)

/**
 * POST /api/admin/emails/automations: one switch, the pause of all email, or the daily limit.
 * Pausing must always work, so this has no rate limit and is recorded afterwards.
 */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.automations.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/automations',
    body: bodySchema,
  },
  async ({ actor, body: { settingKey, payload } }) => {
    const admin = requireAdmin(actor)
    const result = await EmailAutomationsService.updateSetting(settingKey, payload)
    if (!result.success) {
      const message = result.error || 'The change was not saved. Try again in a minute.'
      throw result.failed ? new RouteError(503, 'NOT_SAVED', message) : new RouteError(400, 'VALIDATION', message)
    }

    // M16: pausing all email or changing the daily cap affects every learner, so it is
    // recorded like any other admin change.
    await logAdminAction(
      admin.userId,
      admin.email,
      `email_automation_${settingKey}`,
      'email_automation',
      payload.automationKey ?? settingKey,
      { enabled: payload.enabled, limit: payload.limit }
    )

    const updatedState = await EmailAutomationsService.getState()
    return NextResponse.json({ success: true, state: updatedState })
  }
)
