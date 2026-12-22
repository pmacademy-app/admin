import { NextResponse } from 'next/server'
import { z } from 'zod'

import { logAdminAction } from '@/lib/admin/guard'
import {
  diffSettings,
  parseSettingsChange,
  UNUSED_SETTING_KEYS,
  type EditableSettingsSection,
} from '@/lib/admin/settings-schema'
import { SettingsService } from '@/lib/admin/settings-service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'

const EDITABLE_SECTIONS = ['product', 'learning', 'email', 'notifications', 'onboarding'] as const
const sectionError = { error: `Section must be one of: ${EDITABLE_SECTIONS.join(', ')}.` }

const getQuery = z.object({ section: z.enum([...EDITABLE_SECTIONS, 'feature-flags'], sectionError).optional() })
const patchQuery = z.object({ section: z.enum([...EDITABLE_SECTIONS, 'feature-flags'], sectionError) })

/** The record itself, never a page of defaults that a client could send straight back as a save. */
const STRICT = { strict: true }

/** How each section is read and saved, and what its audit row is called. */
const SECTIONS: Record<
  EditableSettingsSection,
  { read: () => Promise<object>; update: (change: Record<string, unknown>) => Promise<object>; action: string }
> = {
  product: {
    read: () => SettingsService.getProductSettings(STRICT),
    update: (change) => SettingsService.updateProductSettings(change),
    action: 'update_product_settings',
  },
  learning: {
    read: () => SettingsService.getLearningSettings(STRICT),
    update: (change) => SettingsService.updateLearningSettings(change),
    action: 'update_learning_settings',
  },
  email: {
    read: () => SettingsService.getEmailSettings(STRICT),
    update: (change) => SettingsService.updateEmailSettings(change),
    action: 'update_email_settings',
  },
  notifications: {
    read: () => SettingsService.getNotificationSettings(STRICT),
    update: (change) => SettingsService.updateNotificationSettings(change),
    action: 'update_notification_settings',
  },
  onboarding: {
    read: () => SettingsService.getOnboardingSettings(STRICT),
    update: (change) => SettingsService.updateOnboardingSettings(change),
    action: 'update_onboarding_settings',
  },
}

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.settings.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/settings',
    query: getQuery,
  },
  async ({ query: { section } }) => {
    if (!section) {
      const data = await SettingsService.getAllSettings(STRICT)
      return NextResponse.json({ success: true, data, unusedKeys: UNUSED_SETTING_KEYS })
    }
    if (section === 'feature-flags') {
      return NextResponse.json({ success: true, data: await SettingsService.getFeatureFlags() })
    }
    const data = await SECTIONS[section].read()
    return NextResponse.json({ success: true, data, unusedKeys: UNUSED_SETTING_KEYS[section] })
  }
)

export const PATCH = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.settings.patch',
    domain: 'admin',
    summary: 'Unexpected failure in PATCH /api/admin/settings',
    query: patchQuery,
  },
  async ({ request, actor, query: { section } }) => {
    const admin = requireAdmin(actor)
    if (section === 'feature-flags') {
      throw new RouteError(400, 'VALIDATION', 'Feature flags are changed with /api/admin/feature-flags.')
    }

    const { read, update, action } = SECTIONS[section]
    const before = await read()
    const parsed = parseSettingsChange(section, await request.json().catch(() => null), before)
    if (!parsed.ok) throw new RouteError(400, 'VALIDATION', parsed.error)

    const after = await update(parsed.change)
    const changes = diffSettings(before, after)
    await logAdminAction(admin.userId, admin.email, action, 'settings', section, { changes })

    return NextResponse.json({
      success: true,
      data: after,
      changed: Object.keys(changes),
      learnerCachePurged: await SettingsService.purgeLearnerCache(),
    })
  }
)
