import React from 'react'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { SEVERITY_LABELS } from '@/components/admin/system/security-labels'
import type { DigestSeverity } from '@/lib/admin/security-digest/types'

export function SecuritySeverityBadge({ severity }: { severity: DigestSeverity }) {
  const { label, tone } = SEVERITY_LABELS[severity]
  return <AdminStatusBadge status={severity} label={label} tone={tone} />
}
