import React from 'react'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminTone } from '@/components/admin/ui/tones'
import type { AdminErrorGroup } from '@/lib/admin/types'

const SEVERITY_TONES: Record<AdminErrorGroup['severity'], AdminTone> = {
  critical: 'danger',
  error: 'warning',
  warning: 'neutral',
}

export function AdminErrorSeverityBadge({ severity }: { severity: AdminErrorGroup['severity'] }) {
  return <AdminStatusBadge status={severity} tone={SEVERITY_TONES[severity]} />
}

const STATUS_TONES: Record<AdminErrorGroup['status'], AdminTone> = {
  new: 'warning',
  acknowledged: 'info',
  resolved: 'success',
}

export function AdminErrorStatusBadge({ status }: { status: AdminErrorGroup['status'] }) {
  return <AdminStatusBadge status={status} tone={STATUS_TONES[status]} />
}

/** The logger saw this error again after someone had resolved it. */
export function AdminRegressionBadge() {
  return <AdminStatusBadge status="danger" label="Came back" title="This error came back after it was resolved" />
}

export function AdminIgnoredBadge() {
  return <AdminStatusBadge status="neutral" label="Ignored" title="Still recorded, but it never raises an alert" />
}
