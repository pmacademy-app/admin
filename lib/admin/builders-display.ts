/**
 * Prodily Builders: client-safe helpers shared by the admin service and the workspace UI.
 * No server imports here (the workspace is a client component).
 */
import {
  CONTRIBUTION_STATUS_LABELS,
  isSafeHttpsUrl,
  type ContributionStatus,
  type ContributionType,
} from '@/lib/builders/contribution-schema'
import type { AdminStatusVariant } from '@/components/admin/ui/AdminStatusBadge'

export const BUILDERS_SORTS = ['newest', 'oldest', 'updated'] as const
export type BuildersSort = (typeof BUILDERS_SORTS)[number]

export const BUILDERS_SORT_LABELS: Record<BuildersSort, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  updated: 'Recently updated',
}

/** `all` shows every status; the default view is `new`. */
export type BuildersStatusFilter = ContributionStatus | 'all'

export interface BuildersFilters {
  status: BuildersStatusFilter
  type: ContributionType | null
  from: string | null
  to: string | null
  q: string
  sort: BuildersSort
  page: number
}

/** Badge colour per status. */
export const BUILDER_STATUS_VARIANT: Record<ContributionStatus, AdminStatusVariant> = {
  new: 'info',
  under_review: 'pending',
  needs_info: 'warning',
  accepted: 'success',
  shipped: 'published',
  closed: 'archived',
}

export function builderStatusLabel(status: ContributionStatus): string {
  return CONTRIBUTION_STATUS_LABELS[status] ?? status
}

/** The mailto link for "Email contributor": subject `[PB-XXXXXX] <title>`. */
export function builderMailtoHref(email: string, reference: string, title: string): string {
  const to = encodeURIComponent(email).replace(/%40/g, '@')
  return `mailto:${to}?subject=${encodeURIComponent(`[${reference}] ${title}`)}`
}

/** Only https links (no credentials) are rendered as anchors. */
export function isRenderableLink(value: string | null | undefined): value is string {
  return typeof value === 'string' && isSafeHttpsUrl(value)
}
