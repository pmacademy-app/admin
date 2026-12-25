import { NextResponse } from 'next/server'
import { z } from 'zod'
import { campaignContentSchema } from '@/lib/admin/campaign'
import { getTemplateRequirements, SUBJECT_OVERRIDE_REASON } from '@/lib/admin/template-gate'
import { renderWithSampleData } from '@/lib/admin/test-email'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

const bodySchema = z.object({
  template_key: z.string({ error: 'template_key is required' }).trim().min(1, 'template_key is required').max(120),
  subject_override: z.string().max(300).optional(),
  recipient_name: z.string().trim().max(120).optional(),
  /** The text of a campaign, shown in place of the example text. */
  content: campaignContentSchema.optional(),
})

/** POST /api/admin/emails/preview: the saved template with sample data, exactly as it would go out */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.emails.preview.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/emails/preview',
    body: bodySchema,
  },
  async ({ body: { template_key: templateKey, subject_override: subjectOverride, recipient_name: userName, content } }) => {
    if (!(await getTemplateRequirements(templateKey))) {
      throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Pick another one.')
    }
    const { subject, html, text } = await renderWithSampleData({
      templateKey,
      content,
      variables: userName ? { userName } : {},
    })
    return NextResponse.json({
      success: true,
      data: { subject, html, text },
      ...(subjectOverride?.trim() ? { notice: SUBJECT_OVERRIDE_REASON } : {}),
    })
  }
)
