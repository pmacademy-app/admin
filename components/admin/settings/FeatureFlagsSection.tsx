'use client'

import React from 'react'
import { Flag } from 'lucide-react'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { FeatureFlagToggle } from '@/components/admin/settings/FeatureFlagToggle'
import type { AdminFeatureFlag } from '@/lib/admin/feature-flags'
import { formatDateTime, humanizeKey } from '@/lib/admin/format'

const FLAG_NAMES: Partial<Record<AdminFeatureFlag['key'], string>> = {
  EMAIL_ENABLED: 'Email sending',
  QUEUE_PROCESSING_ENABLED: 'Email queue',
  IN_APP_NOTIFICATIONS_ENABLED: 'Notification bell',
  ACHIEVEMENT_CELEBRATIONS_ENABLED: 'Achievement celebrations',
  PRODUCT_HUNT_BANNER_ENABLED: 'Product Hunt banner',
}

export function FeatureFlagsSection({
  flags,
  onChange,
}: {
  flags: AdminFeatureFlag[]
  onChange: (flag: AdminFeatureFlag) => void
}) {
  const shown = flags.filter((flag) => flag.hasEffect)

  if (shown.length === 0) {
    return (
      <AdminEmptyState
        icon={Flag}
        title="No feature flags"
        description="A switch appears here when a part of the site can be turned on or off."
      />
    )
  }

  return (
    <AdminSection
      title="Feature flags"
      description="Each switch turns a part of the live site on or off for everyone, as soon as you confirm."
      icon={Flag}
    >
      <ul className="divide-y divide-admin-border">
        {shown.map((flag) => {
          const name = FLAG_NAMES[flag.key] ?? humanizeKey(flag.key.toLowerCase())
          return (
            <li key={flag.key} className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold text-admin-fg">{name}</p>
                <p id={`flag-${flag.key}`} className="max-w-[65ch] text-xs leading-relaxed text-admin-fg-muted">
                  {flag.description}
                </p>
                <p className="text-xs tabular-nums text-admin-fg-muted">
                  {flag.updatedAt ? `Last changed ${formatDateTime(flag.updatedAt)}` : 'Never changed here'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <span aria-hidden="true" className="text-xs font-semibold text-admin-fg-muted">
                  {flag.enabled ? 'On' : 'Off'}
                </span>
                <FeatureFlagToggle flag={flag} name={name} onChange={onChange} />
              </div>
            </li>
          )
        })}
      </ul>
    </AdminSection>
  )
}
