import { NextResponse } from 'next/server'
import { z } from 'zod'
import { EMAIL_TEMPLATE_MAP } from '@/emails'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { sendTestEmail } from '@/lib/admin/test-email'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

const bodySchema = z.object({
  recipientEmail: z.email('Enter a valid email address.'),
  subjectLine: z.string().max(300).optional(),
  bodyHtml: z.string().max(200_000, 'This template is too long to test.').optional(),
  bodyText: z.string().max(100_000).optional(),
  variables: z.record(z.string().max(80), z.unknown()).optional(),
})

/** POST /api/admin/notifications/templates/[key]/test-send: a test of one built-in template */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.templates.key.test_send.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/templates/[key]/test-send',
    body: bodySchema,
    rateLimit: sendLimit('test_email'),
  },
  async ({ actor, params: { key }, body: { recipientEmail, subjectLine, ...content } }) => {
    const template = EMAIL_TEMPLATE_MAP[key]
    if (!template) throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Refresh the list.')

    const recordAudit = auditFirst(requireAdmin(actor), 'template_test_sent', 'notification_template', key)
    const { id } = await sendTestEmail(
      { ...content, templateKey: key, toEmail: recipientEmail, subjectLine: subjectLine || template.subjectLine },
      recordAudit
    )
    return NextResponse.json({ success: true, message: `Test email sent to ${recipientEmail}.`, externalId: id })
  }
)
