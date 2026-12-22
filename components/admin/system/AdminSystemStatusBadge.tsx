import React from 'react'
import { AdminStatusBadge, type AdminStatusVariant } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminSystemServiceStatus } from '@/lib/admin/types'

const STATUSES: Record<AdminSystemServiceStatus['status'], { variant: AdminStatusVariant; label: string }> = {
  healthy: { variant: 'healthy', label: 'Working' },
  degraded: { variant: 'warning', label: 'Needs a look' },
  down: { variant: 'unhealthy', label: 'Down' },
  unknown: { variant: 'unmonitored', label: 'Unknown' },
}

export function AdminSystemStatusBadge({ status }: { status: AdminSystemServiceStatus['status'] }) {
  const { variant, label } = STATUSES[status]
  return <AdminStatusBadge status={variant} label={label} />
}
