import type { AdminErrorGroup } from '@/lib/admin/types'
import type { AdminSystemAlertsResponse } from '@/lib/api/contracts/admin'

export const ALERTS_URL = '/api/admin/system/alerts'

type AlertStatus = AdminErrorGroup['status']

/** The list as it will look once the change is saved. */
export function withStatus(
  list: AdminSystemAlertsResponse,
  fingerprints: ReadonlySet<string>,
  status: AlertStatus,
  staysInView: (status: AlertStatus) => boolean
): AdminSystemAlertsResponse {
  const changed = (group: AdminErrorGroup) => fingerprints.has(group.fingerprint)
  const groups = staysInView(status)
    ? list.groups.map((group) => (changed(group) ? { ...group, status } : group))
    : list.groups.filter((group) => !changed(group))
  return { ...list, groups, total: list.total - (list.groups.length - groups.length) }
}
