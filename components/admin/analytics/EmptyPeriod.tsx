import React from 'react'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'

interface EmptyPeriodProps extends Pick<TabContext, 'read'> {
  icon: React.ElementType
  /** When it was counted and there is nothing: "No capstones were sent in during this period". */
  none: string
  /** When it could not be counted: "The capstones could not be loaded". */
  unread: string
}

/** In place of a chart without numbers. A zero that could not be read is not "none". */
export function EmptyPeriod({ icon, none, unread, read }: EmptyPeriodProps) {
  return read(0) === null ? (
    <AdminErrorState title={unread} className="py-10" />
  ) : (
    <AdminEmptyState icon={icon} title={none} description="Choose a longer period to see earlier ones." className="py-10" />
  )
}
