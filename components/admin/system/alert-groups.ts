import type { Middleware } from 'swr'
import type { AdminErrorGroup } from '@/lib/admin/types'
import type { AdminSystemAlertsResponse } from '@/lib/api/contracts/admin'
import { apiFetcher } from '@/lib/api/hooks'

export const ALERTS_URL = '/api/admin/system/alerts'

/** The most groups the API returns, or changes, in one call. */
const API_BATCH = 100

type AlertStatus = AdminErrorGroup['status']

/** Reads page after page until there are no more, or `isEnough` says so. */
async function readGroups(
  filters: URLSearchParams | string,
  isEnough: (groups: AdminErrorGroup[], first: AdminSystemAlertsResponse) => boolean = () => false
): Promise<AdminSystemAlertsResponse> {
  const query = new URLSearchParams(filters)
  query.set('pageSize', String(API_BATCH))
  const first = await apiFetcher<AdminSystemAlertsResponse>(`${ALERTS_URL}?${query}`)
  // By fingerprint: a group seen again between two requests moves up and would come back twice.
  const groups = new Map(first.groups.map((group) => [group.fingerprint, group]))
  for (let page = 2; page <= first.totalPages && !isEnough([...groups.values()], first); page++) {
    query.set('page', String(page))
    const next = await apiFetcher<AdminSystemAlertsResponse>(`${ALERTS_URL}?${query}`)
    for (const group of next.groups) groups.set(group.fingerprint, group)
  }
  return { ...first, groups: [...groups.values()] }
}

const needsAttention = (group: AdminErrorGroup) => group.needsAttention

/**
 * The API marks the groups that need attention but cannot filter on it, so that view reads the
 * new alerts, newest first, until it has them all. It is the number the sidebar shows.
 */
export const onlyNeedsAttention: Middleware = (useNext) => (key, fetcher, config) => {
  const readNeedsAttention = async () => {
    const list = await readGroups(
      String(key).split('?')[1],
      (groups, { summary }) => groups.filter(needsAttention).length >= summary.needsAttention
    )
    return { ...list, groups: list.groups.filter(needsAttention) }
  }
  return useNext(key, readNeedsAttention as unknown as typeof fetcher, config)
}

/** Every open group, including warnings and ignored ones: what "resolve old alerts" acts on. */
export async function readOpenGroups(): Promise<AdminErrorGroup[]> {
  return (await readGroups('status=open&showIgnored=true')).groups
}

const DAY_MS = 24 * 60 * 60 * 1000

export function groupsNotSeenFor(groups: readonly AdminErrorGroup[], days: number, now: number): AdminErrorGroup[] {
  return groups.filter((group) => Date.parse(group.lastSeen) < now - days * DAY_MS)
}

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
