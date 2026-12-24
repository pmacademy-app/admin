/**
 * Achievements & Moderation aggregation helpers (Phase 5).
 *
 * Pure functions only — no database access. Raw row fetching lives in
 * `achievements-service.ts` / `moderation-service.ts`; the filtering, sorting,
 * KPI math and pagination live here so they can be unit-tested in isolation
 * (same split as dashboard-aggregation / curriculum-aggregation).
 */

import type { BadgeDefinition } from '@/config/badges'
import { parseLocalDateKey, startOfLastDays, toDateKey } from './dashboard-aggregation'

export interface AdminBadgeOverview {
  key: string
  name: string
  description: string
  category: string
  icon: string
  criteriaText: string
  targetGoal: number
  /** Number of learners who have earned this badge. */
  awardCount: number
}

export interface AdminCertificateRow {
  id: string
  code: string
  type: string
  learnerName: string
  userId: string
  issuedAt: string
  lessonsCompleted: number
  modulesCompleted: number
  careerTitle: string
  /** Made with the developer tool; not a real certificate and not counted. */
  isTest: boolean
}

export interface AdminCapstoneRow {
  id: string
  userId: string | null
  learnerName: string
  moduleSlug: string
  /** The edition of the brief it was written against. */
  briefVersion: number
  moduleTitle: string
  capstoneTitle: string
  content: string
  status: string
  isPublic: boolean
  submittedAt: string
  /** First-review timestamp (Phase 8.2). Null while the submission is still awaiting review. */
  reviewedAt: string | null
  wordCount: number
  /** Owner's portfolio handle (admin R6 C4). Null when the owner has none or is unknown. */
  username: string | null
  /** Whether the owner's portfolio is public (admin R6 C4). */
  portfolioPublic: boolean
  /**
   * App path of the public capstone page (`capstoneSharePath`), set only when that page
   * actually renders: reviewed, public, a username, and a public owner portfolio. Else null.
   */
  publicPath: string | null
}

/**
 * A capstone row in the moderation list. The essay is not sent to the client for the list
 * (the table shows `wordCount` only); the review drawer loads the full `AdminCapstoneRow`.
 */
export type AdminCapstoneListRow = Omit<AdminCapstoneRow, 'content'>

export interface AdminPortfolioRow {
  userId: string
  learnerName: string
  email: string
  username: string | null
  avatarUrl: string | null
  bio: string | null
  isPublic: boolean
  isFellow: boolean
  joinedAt: string
  capstoneCount: number
}

export interface AdminBadgeKpis {
  totalBadges: number
  totalAwards: number
  mostAwarded: { name: string; count: number } | null
}

export interface AdminCertificateKpis {
  totalIssued: number
  issuedThisMonth: number
  recentlyIssued: number
  distinctTypes: number
}

export interface AdminAchievementsOverviewKpis {
  badgesDefined: number
  badgesAwarded: number
  certificatesIssued: number
  certificatesThisMonth: number
  pendingCapstones: number
}

export type AdminBadgeSortKey = 'name' | 'awardCount' | 'category'
export type AdminCertificateSortKey = 'issuedAt' | 'learnerName' | 'type'

/** Merges badge definitions (config) with live award counts (user_badges). */
export function buildBadgeOverviews(
  definitions: BadgeDefinition[],
  awardCounts: Map<string, number>
): AdminBadgeOverview[] {
  return definitions.map((def) => ({
    key: def.key,
    name: def.name,
    description: def.description,
    category: def.category,
    icon: def.icon,
    criteriaText: def.criteriaText,
    targetGoal: def.targetGoal,
    awardCount: awardCounts.get(def.key) || 0,
  }))
}

export function filterBadges(
  badges: AdminBadgeOverview[],
  search: string,
  category: string | null
): AdminBadgeOverview[] {
  const q = search.trim().toLowerCase()
  return badges.filter((b) => {
    const matchesSearch = q
      ? b.name.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.key.toLowerCase().includes(q)
      : true
    const matchesCategory = category ? b.category === category : true
    return matchesSearch && matchesCategory
  })
}

export function sortBadges(
  badges: AdminBadgeOverview[],
  sortKey: AdminBadgeSortKey,
  sortDir: 'asc' | 'desc'
): AdminBadgeOverview[] {
  const dir = sortDir === 'asc' ? 1 : -1
  return [...badges].sort((a, b) => {
    if (sortKey === 'awardCount') return (a.awardCount - b.awardCount) * dir
    return String(a[sortKey]).localeCompare(String(b[sortKey])) * dir
  })
}

export function computeBadgeKpis(badges: AdminBadgeOverview[]): AdminBadgeKpis {
  const totalAwards = badges.reduce((sum, b) => sum + b.awardCount, 0)
  let mostAwarded: AdminBadgeKpis['mostAwarded'] = null
  for (const b of badges) {
    if (b.awardCount > (mostAwarded?.count ?? 0)) {
      mostAwarded = { name: b.name, count: b.awardCount }
    }
  }
  return { totalBadges: badges.length, totalAwards, mostAwarded }
}

/** Certificates for one module are stored as 'module' or 'module_completion' (see lib/certificates-db.ts). */
const certificateKind = (type: string): string => (type === 'full_curriculum' ? type : 'module_completion')

export function filterCertificates(
  certificates: AdminCertificateRow[],
  search: string,
  type: string | null
): AdminCertificateRow[] {
  const q = search.trim().toLowerCase()
  return certificates.filter((c) => {
    const matchesSearch = q
      ? c.learnerName.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)
      : true
    const matchesType = type ? certificateKind(c.type) === type : true
    return matchesSearch && matchesType
  })
}

export function sortCertificates(
  certificates: AdminCertificateRow[],
  sortKey: AdminCertificateSortKey,
  sortDir: 'asc' | 'desc'
): AdminCertificateRow[] {
  const dir = sortDir === 'asc' ? 1 : -1
  return [...certificates].sort((a, b) => {
    if (sortKey === 'issuedAt') {
      return (new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime()) * dir
    }
    return String(a[sortKey]).localeCompare(String(b[sortKey])) * dir
  })
}

/** Midnight on the first of this month, in the panel's time zone. */
export function startOfMonth(now: Date = new Date()): Date {
  return parseLocalDateKey(`${toDateKey(now).slice(0, 7)}-01`)
}

/** Numbers for the certificates page. Test certificates are not counted. */
export function computeCertificateKpis(certificates: AdminCertificateRow[]): AdminCertificateKpis {
  const now = new Date()
  const monthStart = startOfMonth(now)
  const recentStart = startOfLastDays(30)
  const real = certificates.filter((c) => !c.isTest)
  return {
    totalIssued: real.length,
    issuedThisMonth: real.filter((c) => new Date(c.issuedAt) >= monthStart).length,
    recentlyIssued: real.filter((c) => new Date(c.issuedAt) >= recentStart).length,
    distinctTypes: new Set(real.map((c) => certificateKind(c.type))).size,
  }
}

export function paginate<T>(items: T[], page: number, pageSize: number): { items: T[]; total: number } {
  const total = items.length
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total }
}
