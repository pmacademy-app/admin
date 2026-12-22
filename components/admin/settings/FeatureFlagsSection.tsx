'use client'

import React from 'react'
import { Flag, Mail, Bell, Zap, Globe, Shield, Calendar } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminDataTable, Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { FeatureFlagToggle } from '@/components/admin/settings/FeatureFlagToggle'
import type { FeatureFlagRecord } from '@/lib/notifications/feature-flags/types'
import { formatDateTime } from '@/lib/admin/format'

// Category mapping for feature flags
interface FlagCategory {
  label: string
  icon: React.ElementType
  color: string
  /** Shown when the stored flag record carries no description of its own. */
  description?: string
}

const FLAG_CATEGORIES: Record<string, FlagCategory> = {
  EMAIL_ENABLED: { label: 'Communication', icon: Mail, color: 'text-admin-info' },
  IN_APP_NOTIFICATIONS_ENABLED: { label: 'Communication', icon: Bell, color: 'text-admin-warning' },
  ACHIEVEMENT_CELEBRATIONS_ENABLED: {
    label: 'Communication',
    icon: Bell,
    color: 'text-admin-warning',
    description: 'One-time celebration modal for a new certificate, published capstone, Fellow grant or completed module',
  },
  WEEKLY_RECAP_ENABLED: { label: 'Scheduled', icon: Calendar, color: 'text-admin-accent' },
  MARKETING_EMAILS_ENABLED: { label: 'Marketing', icon: Globe, color: 'text-admin-purple' },
  QUEUE_PROCESSING_ENABLED: { label: 'Infrastructure', icon: Zap, color: 'text-admin-success' },
  SCHEDULER_ENABLED: { label: 'Infrastructure', icon: Shield, color: 'text-admin-success' },
  PRODUCT_HUNT_BANNER_ENABLED: {
    label: 'Marketing',
    icon: Globe,
    color: 'text-admin-purple',
    description: 'Product Hunt launch bar at the top of prodily.app. Shows from the launch start (23 Dec 2026, 1:31 PM IST) until you switch this off. Takes up to two minutes to disappear.',
  },
}

// A flag that reaches this page without an entry above is grouped under "Other".
const FALLBACK_CATEGORY: FlagCategory = { label: 'Other', icon: Flag, color: 'text-admin-fg-muted' }

export interface FeatureFlagsSectionProps {
  data: FeatureFlagRecord[]
  isSaving?: boolean
}

export function FeatureFlagsSection({
  data,
  isSaving = false,
}: FeatureFlagsSectionProps) {
  // Group flags by category
  const groupedFlags = data.reduce((acc, flag) => {
    const category = FLAG_CATEGORIES[flag.key]?.label || 'Other'
    if (!acc[category]) acc[category] = []
    acc[category].push(flag)
    return acc
  }, {} as Record<string, FeatureFlagRecord[]>)

  const categoryOrder = ['Communication', 'Scheduled', 'Marketing', 'Infrastructure', 'Other']

  const flagColumns: Column<FeatureFlagRecord>[] = [
    {
      header: 'Feature Flag',
      cell: (flag) => (
        <div className="flex items-center gap-2">
          <span className="font-mono font-bold text-admin-accent">{flag.key}</span>
          {FLAG_CATEGORIES[flag.key] && (
            <span className="px-1.5 py-0.5 text-xs font-medium rounded bg-admin-surface-raised border border-admin-border text-admin-fg-muted">
              {FLAG_CATEGORIES[flag.key].label}
            </span>
          )}
        </div>
      ),
    },
    {
      header: 'Description',
      cell: (flag) => (
        <span className="text-sm text-admin-fg-muted max-w-xs truncate block">
          {flag.description || FLAG_CATEGORIES[flag.key]?.description || 'No description available'}
        </span>
      ),
    },
    {
      header: 'Status',
      cell: (flag) => (
        <AdminStatusBadge
          status={flag.enabled ? 'healthy' : 'archived'}
          label={flag.enabled ? 'Enabled' : 'Disabled'}
        />
      ),
    },
    {
      header: 'Last Changed',
      cell: (flag) => (
        <span className="text-admin-fg-muted tabular-nums text-xs">
          {formatDateTime(flag.updatedAt)}
        </span>
      ),
    },
    {
      header: 'Action',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (flag) => (
        <FeatureFlagToggle flagKey={flag.key} initialEnabled={flag.enabled} disabled={isSaving} />
      ),
    },
  ]

  return (
    <div className="space-y-6">
      {categoryOrder.map((category) => {
        const flags = groupedFlags[category]
        if (!flags || flags.length === 0) return null

        const categoryConfig = FLAG_CATEGORIES[flags[0].key] ?? FALLBACK_CATEGORY
        const Icon = categoryConfig.icon

        return (
          <AdminSection
            key={category}
            title={category}
            icon={Icon}
            iconColor={categoryConfig.color}
            meta={`${flags.length} flag${flags.length !== 1 ? 's' : ''}`}
          >
            <AdminDataTable
              columns={flagColumns}
              data={flags}
              keyExtractor={(f) => f.key}
              emptyTitle="No feature flags in this category"
              emptyDescription="Feature flags will appear here when configured."
            />
          </AdminSection>
        )
      })}

      {/* Note about feature flag API */}
      <div className="p-4 rounded-lg bg-admin-info-soft/50 border border-admin-info/25">
        <p className="text-sm text-admin-info">
          <strong>Note:</strong> Feature flags are toggled via the dedicated API and persist to the database
          immediately. The toggles above reflect real-time state. Use the
          <code className="font-mono px-1.5 py-0.5 rounded bg-admin-surface border border-admin-border ml-1">
            /api/admin/feature-flags
          </code>
          endpoint for programmatic access.
        </p>
      </div>
    </div>
  )
}