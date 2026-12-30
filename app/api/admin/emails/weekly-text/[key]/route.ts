import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auditFirst } from '@/lib/admin/comms-route'
import { saveWeeklyText, weeklyTextSchema } from '@/lib/admin/weekly-text-service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { isWeeklyEmail } from '@/lib/growth/weekly-emails'

export const runtime = 'nodejs'

const bodySchema = z.object({ text: weeklyTextSchema, expected: weeklyTextSchema })

/** PATCH /api/admin/emails/weekly-text/[key]: changes the words of one weekly email */
export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.weekly_text.key.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/emails/weekly-text/[key]',
    body: bodySchema,
  },
  async ({ actor, params: { key }, body: { text, expected } }) => {
    if (!isWeeklyEmail(key)) throw new RouteError(404, 'NOT_FOUND', 'This is not a weekly email.')
    const recordAudit = auditFirst(requireAdmin(actor), 'weekly_email_text_saved', 'email_template', key)
    const result = await saveWeeklyText(key, text, expected, recordAudit)
    revalidatePath('/admin/communications')
    return NextResponse.json({ success: true, ...result })
  }
)
