import { NextResponse } from 'next/server'
import { z } from 'zod'
import { EMAIL_TEMPLATE_MAP } from '@/emails'
import { renderWithSampleData } from '@/lib/admin/test-email'
import { RouteError, withRoute } from '@/lib/api/with-route'

export const runtime = 'nodejs'

const bodySchema = z.object({
  subjectLine: z.string().max(300).optional(),
  bodyHtml: z.string().max(200_000, 'This template is too long to preview.').optional(),
  bodyText: z.string().max(100_000).optional(),
  variables: z.record(z.string().max(80), z.unknown()).optional(),
})

/** POST /api/admin/notifications/templates/[key]/preview: unsaved text of a built-in template */
export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.notifications.templates.key.preview.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/notifications/templates/[key]/preview',
    body: bodySchema,
  },
  async ({ params: { key }, body: { subjectLine, ...content } }) => {
    const template = EMAIL_TEMPLATE_MAP[key]
    if (!template) throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Refresh the list.')
    const data = await renderWithSampleData({ ...content, templateKey: key, subjectLine: subjectLine || template.subjectLine })
    return NextResponse.json({ success: true, data })
  }
)
