import { NextResponse } from 'next/server'
import { z } from 'zod'

import { FEATURE_FLAG_KEYS, listFeatureFlags, setFeatureFlag } from '@/lib/admin/feature-flags'
import { logAdminAction } from '@/lib/admin/guard'
import { requireAdmin } from '@/lib/api/actor'
import { withRoute } from '@/lib/api/with-route'

const changeSchema = z
  .object({
    key: z.enum(FEATURE_FLAG_KEYS, { error: 'That feature flag does not exist.' }),
    enabled: z.boolean({ error: 'Say whether the flag is on or off.' }),
  })
  .strict()

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.feature_flags.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/feature-flags',
    errorMessage: 'The feature flags could not be read. Try again in a minute.',
  },
  async () => NextResponse.json({ success: true, flags: await listFeatureFlags() })
)

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.feature_flags.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/feature-flags',
    errorMessage: 'The change could not be confirmed. Reload the page to see the current state, then try again.',
    body: changeSchema,
  },
  async ({ actor, body }) => {
    const admin = requireAdmin(actor)
    const flag = await setFeatureFlag(body.key, body.enabled)

    await logAdminAction(
      admin.userId,
      admin.email,
      body.enabled ? 'enable_feature_flag' : 'disable_feature_flag',
      'feature_flag',
      body.key
    )
    return NextResponse.json({ success: true, flag })
  }
)
