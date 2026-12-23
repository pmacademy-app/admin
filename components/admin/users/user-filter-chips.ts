import { goalLabel } from '@/components/admin/users/goal-labels'
import { formatDateKey } from '@/lib/admin/format'
import type { AdminUserFilters } from '@/lib/admin/types'
import { getLevelTitle } from '@/lib/xp/xp'

export interface UserFilterChip {
  label: string
  /** The filters to take out when the chip is removed. */
  keys: ReadonlyArray<keyof AdminUserFilters>
}

function dateSpan(name: string, from?: string, to?: string): string {
  if (from && to) return `${name} ${formatDateKey(from)} to ${formatDateKey(to)}`
  return from ? `${name} since ${formatDateKey(from)}` : `${name} until ${formatDateKey(to)}`
}

const PROGRESS = { none: 'No lessons yet', started: 'Partly through the course', completed: 'Finished the course' }

/** One chip per filter that is on, in the order of the filter panel. */
export function userFilterChips(filters: AdminUserFilters): UserFilterChip[] {
  const rest = { ...filters }
  delete rest.sort
  delete rest.sortDir
  const chips: UserFilterChip[] = []
  const add = (label: string, ...keys: Array<keyof AdminUserFilters>) => {
    chips.push({ label, keys })
    for (const key of keys) delete rest[key]
  }

  if (rest.role) add(rest.role === 'admin' ? 'Admins' : 'Learners', 'role')
  if (rest.progress) add(PROGRESS[rest.progress], 'progress')
  if (rest.onboardingStatus)
    add(rest.onboardingStatus === 'completed' ? 'Finished onboarding' : 'Did not finish onboarding', 'onboardingStatus')
  if (rest.minLevel !== undefined) add(`Level ${rest.minLevel} (${getLevelTitle(rest.minLevel)}) and up`, 'minLevel')
  if (rest.activeLastDays) add(`Active in the last ${rest.activeLastDays} days`, 'activeLastDays')
  if (rest.inactiveLastDays) add(`Not active for ${rest.inactiveLastDays} days`, 'inactiveLastDays')
  if (rest.activity) add(rest.activity === 'active' ? 'Active in the last 30 days' : 'Not active for 30 days', 'activity')
  if (rest.joinedFrom || rest.joinedTo) add(dateSpan('Joined', rest.joinedFrom, rest.joinedTo), 'joinedFrom', 'joinedTo')
  if (rest.activeFrom || rest.activeTo) add(dateSpan('Last active', rest.activeFrom, rest.activeTo), 'activeFrom', 'activeTo')

  // The panel has no control for the audience filters. A link can still carry them.
  if (rest.verification)
    add(rest.verification === 'verified' ? 'Confirmed their email' : 'Did not confirm their email', 'verification')
  if (rest.experienceLevels?.length) add(`Experience: ${rest.experienceLevels.join(', ')}`, 'experienceLevels')
  if (rest.goals?.length) add(`Goal: ${rest.goals.map(goalLabel).join(', ')}`, 'goals')
  if (rest.topics?.length) add(`Topics: ${rest.topics.join(', ')}`, 'topics')
  if (rest.learningPreference) add(`Learns by: ${rest.learningPreference}`, 'learningPreference')
  if (rest.marketingEmailOptIn) add('Agreed to marketing email', 'marketingEmailOptIn')
  if (rest.excludeIfReceivedTemplate) add(`Did not get ${rest.excludeIfReceivedTemplate}`, 'excludeIfReceivedTemplate')
  if (rest.onlyIfReceivedTemplate) add(`Got ${rest.onlyIfReceivedTemplate}`, 'onlyIfReceivedTemplate')
  if (rest.excludeBroadcastId) add('Did not get an earlier broadcast', 'excludeBroadcastId')
  return chips
}
