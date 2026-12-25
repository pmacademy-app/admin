/**
 * Client-safe admin API contracts and response interfaces (B10-D).
 *
 * All types in this file are pure TypeScript interfaces or client-safe schemas.
 * They MUST NOT import from server database modules, service-role clients,
 * Node built-ins, or Next.js server runtime utilities.
 */

import type { AdminAlertSummary, AdminErrorGroupResult, AdminAuditLogResult, AdminAuditEntry } from '@/lib/admin/types'
import type { SystemAnnouncementItem } from '@/lib/admin/announcements-service'
import type { BroadcastListResult } from '@/lib/admin/broadcast-service'
import type { BuilderContributionRow, ContributionStatusChange } from '@/lib/builders/contribution-schema'

export type { AdminAuditEntry, AdminAuditLogResult }

export interface AdminApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: string
  message?: string
}

/** GET /api/admin/system/alerts: one page of error groups, plus counts over every group. */
export interface AdminSystemAlertsResponse extends AdminErrorGroupResult {
  success: boolean
  summary: AdminAlertSummary
  error?: string
}

/** PATCH /api/admin/system/alerts and /api/admin/system/errors. Numbers are what really changed. */
export interface AdminErrorStatusChangeResponse {
  success: boolean
  status: 'new' | 'acknowledged' | 'resolved'
  matchedGroups: number
  changedGroups: number
  changedRows: number
  error?: string
}

export type AdminSystemErrorsResponse = AdminErrorGroupResult & {
  success?: boolean
  error?: string
}

export type AdminSystemAuditLogResponse = AdminAuditLogResult & {
  success?: boolean
  error?: string
}

export interface AdminAnnouncementsResponse {
  success: boolean
  announcements: SystemAnnouncementItem[]
  error?: string
}

export interface AdminBroadcastsResponse {
  success: boolean
  data?: BroadcastListResult
  error?: string
}

export interface AdminUserSearchResult {
  id: string
  email: string
  fullName?: string | null
  username?: string | null
}

export interface AdminSearchResultItem {
  id: string
  title: string
  subtitle: string
  category: 'users' | 'curriculum' | 'certificates' | 'communications'
  href: string
  badge?: string
}

export interface AdminSearchResponse {
  success: boolean
  query: string
  total: number
  results: {
    users: AdminSearchResultItem[]
    curriculum: AdminSearchResultItem[]
    certificates: AdminSearchResultItem[]
    communications: AdminSearchResultItem[]
  }
}

export interface AdminUsersQueryResponse {
  success: boolean
  users: AdminUserSearchResult[]
  total?: number
  error?: string
}

/** POST /api/admin/automations/lifecycle-preview: what a lifecycle run would do, with nothing sent or saved. */
export interface AdminLifecyclePreviewResponse {
  success: boolean
  dryRun: true
  force: boolean
  /** Learners per come-back email, switched-off ones included. */
  queuedBySequence: Record<string, number>
  /** Learners per next-step email, switched-off ones included. */
  nudges: Record<string, number>
  switchedOff: string[]
  /** False when the run stopped before the last learner. */
  complete: boolean
  /** Left out because they already had their share of email. */
  skippedFrequencyCapped: number
  /** Groups of learners that could not be read. */
  pagesSkipped: number
  error?: string
}

/** POST /api/admin/cache/revalidate: the admin cache tag that was expired. */
export interface AdminCacheRevalidateResponse {
  success: boolean
  tag: string
  error?: string
}

// ─── Prodily Builders ──────────────────────────────────────────────────────────

/** PATCH /api/admin/builders/contributions/[id] body (validated by contributionStatusChangeSchema). */
export type AdminBuilderStatusChangeRequest = ContributionStatusChange

/** POST /api/admin/builders/contributions/[id]/notes body (validated by contributionNoteSchema). */
export interface AdminBuilderNoteRequest {
  body: string
}

/**
 * 200 from either Builders write. `auditRecorded` is false when the change was applied but
 * the admin audit row could not be written (the change cannot be rolled back).
 * Failures use the standard error envelope: 400 INVALID_ID / VALIDATION / INVALID_TRANSITION /
 * REASON_REQUIRED / OUTCOME_REQUIRED, 404 NOT_FOUND, 409 STALE.
 */
export interface AdminBuilderContributionResponse {
  success: true
  contribution: BuilderContributionRow
  auditRecorded: boolean
}
