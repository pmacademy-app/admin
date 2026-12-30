import { NextResponse } from 'next/server'
import { z } from 'zod'
import { campaignContentSchema } from '@/lib/admin/campaign'
import { auditFirst, sendLimit } from '@/lib/admin/comms-route'
import { sendTestEmail } from '@/lib/admin/test-email'
import { weeklyTextSchema } from '@/lib/admin/weekly-text-service'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

const bodySchema = z.object({
  templateKey: z.string({ error: 'Pick a template.' }).trim().min(1, 'Pick a template.').max(120),
  toEmail: z.email('Enter a valid email address.'),
  subjectLine: z.string().max(300).optional(),
  bodyHtml: z.string().max(200_000, 'This template is too long to test.').optional(),
  bodyText: z.string().max(100_000).optional(),
  variables: z.record(z.string().max(80), z.unknown()).optional(),
  content: campaignContentSchema.optional(),
  weeklyText: weeklyTextSchema.optional(),
})

/** POST /api/admin/emails/test-send: a test email with sample data to any address */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.test_send.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/test-send',
    body: bodySchema,
    rateLimit: sendLimit('test_email'),
  },
  async ({ actor, body }) => {
    const recordAudit = auditFirst(requireAdmin(actor), 'send_test_email', 'email_template', body.templateKey)
    const { id } = await sendTestEmail(body, recordAudit)
    return NextResponse.json({ success: true, message: `Test email sent to ${body.toEmail}.`, resendId: id })
  }
)
