import { NextResponse } from 'next/server'
import { z } from 'zod'

import { logAdminAction } from '@/lib/admin/guard'
import { uuidSchema } from '@/lib/admin/route-params'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { BRAND } from '@/lib/brand'
import { issueTestCertificate } from '@/lib/certificates-db'
import { globalNotificationDispatcher } from '@/lib/notifications/dispatcher'
import { initializeNotificationConnectors } from '@/lib/notifications/events/connectors'
import { createServiceRoleClient } from '@/lib/supabase'

const testCertificateSchema = z
  .object({
    targetUserId: uuidSchema,
    type: z.enum(['full_curriculum', 'module_completion']).default('full_curriculum'),
    moduleSlug: z.string().trim().min(1).max(100).nullish(),
  })
  .strict()

/**
 * Every deployed build runs with NODE_ENV=production, previews included, and previews share the
 * live database. Any deployment Vercel names is refused as well, so one wrong variable is not
 * enough to open the tool.
 */
function isDeployed(): boolean {
  const vercelEnv = process.env.VERCEL_ENV
  return process.env.NODE_ENV === 'production' || Boolean(vercelEnv && vercelEnv !== 'development')
}

export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.dev.generate_test_certificate.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/dev/generate-test-certificate',
  },
  async ({ request, actor }) => {
    const admin = requireAdmin(actor)

    // L14: this issues a real certificate row for a real learner, so it exists only on a
    // developer's own machine. Checked before the body, so a deployed build reveals nothing.
    if (isDeployed()) throw new RouteError(404, 'NOT_FOUND', 'Not found.')

    const parsed = testCertificateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      throw new RouteError(400, 'VALIDATION', parsed.error.issues[0]?.message ?? 'Invalid request.')
    }
    const { targetUserId, type, moduleSlug } = parsed.data

    const supabase = createServiceRoleClient()
    const { data: learner, error } = await supabase
      .from('users')
      .select('id, email, name, username')
      .eq('id', targetUserId)
      .maybeSingle()
    if (error) throw new Error('Failed to read the target learner.')
    if (!learner) throw new RouteError(404, 'NOT_FOUND', 'That learner no longer exists.')

    // Never routed through the learner issuance flow and never updates an existing row: the
    // learner's real certificate (any year) stays untouched, and every run gets its own unique
    // TEST- code (and so its own email).
    const certificate = await issueTestCertificate(supabase, targetUserId, type, moduleSlug ?? null)
    const certificateCode = certificate.certificate_code
    const siteOrigin = process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || BRAND.siteUrl
    const verificationUrl = `${siteOrigin}/verify/${encodeURIComponent(certificateCode)}`

    // Delivered to the admin who ran the test, never to the learner: admin test data must
    // not reach a learner's inbox or bell (Growth R5 P3). The certificate row still belongs
    // to the learner so its verify page can be checked.
    initializeNotificationConnectors()
    await globalNotificationDispatcher.dispatch({
      id: `dev-cert-event-${certificate.id}`,
      event: 'certificate.generated',
      userId: admin.userId,
      userEmail: admin.email,
      userName: 'Admin (test delivery)',
      userTimezone: 'UTC',
      priority: 'high',
      category: 'certificates',
      occurredAt: new Date().toISOString(),
      payload: {
        certificateCode,
        certificateType: certificate.type,
        learnerName: learner.name || learner.username || 'Learner',
        verificationUrl,
        isTestCertificate: true,
        generatedByAdminId: admin.userId,
      },
      metadata: {
        sourceRoute: '/api/admin/dev/generate-test-certificate',
        correlationId: `dev-cert-${certificate.id}`,
      },
    })

    await logAdminAction(admin.userId, admin.email, 'generate_test_certificate', 'certificate', certificate.id, {
      targetUserId,
      targetUserEmail: learner.email,
      certificateCode,
      reason: 'Development Testing',
    })

    return NextResponse.json({
      success: true,
      certificateId: certificate.id,
      certificateCode,
      verificationUrl,
      targetUserId,
      isTestCertificate: true,
    })
  }
)
