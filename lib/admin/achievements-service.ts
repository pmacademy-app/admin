/**
 * Data for the Achievements workspace: overview numbers, badges with how many people earned
 * them, and issued certificates. The math lives in `achievements-aggregation.ts`.
 *
 * A failed read sets `failed` (or throws, for a single certificate) so that a page never
 * shows it as zero or as "not found".
 */

import { createServiceRoleClient } from '../supabase'
import { unwrapMaybe, unwrapRows, type Db } from '@/lib/db'
import { fetchAllRows } from '@/lib/db/pagination'
import { isTestCertificateCode, TEST_CERTIFICATE_PREFIX } from '@/lib/certificates'
import { BADGE_DEFINITIONS } from '@/config/badges'
import { BRAND } from '@/lib/brand'
import { readCount } from './count-rows'
import {
  buildBadgeOverviews,
  computeBadgeKpis,
  computeCertificateKpis,
  filterBadges,
  filterCertificates,
  paginate,
  sortBadges,
  sortCertificates,
  startOfMonth,
  type AdminAchievementsOverviewKpis,
  type AdminBadgeKpis,
  type AdminBadgeOverview,
  type AdminBadgeSortKey,
  type AdminCertificateKpis,
  type AdminCertificateRow,
  type AdminCertificateSortKey,
} from './achievements-aggregation'

export interface AdminBadgeDetail extends AdminBadgeOverview {
  /** True when the people who earned it could not be read; `awardCount` and `earners` are then empty. */
  failed: boolean
  /** The newest people to earn it, at most 50. */
  earners: Array<{ userId: string; learnerName: string; earnedAt: string }>
}

export interface AdminCertificateDetail extends AdminCertificateRow {
  level: number
  totalXp: number
  verificationUrl: string
}

const RECENT_EARNERS = 50

interface CertificateRow {
  id: string
  user_id: string
  certificate_code: string
  type: string
  learner_name: string
  level: number
  career_title: string
  total_xp: number
  lessons_completed: number
  modules_completed: number
  issued_at: string
}

const HEAD_COUNT = { count: 'exact', head: true } as const

/**
 * The stored badges that are defined today. Awards of a retired badge stay in the database, but
 * no page lists that badge, so the overview and the badges page both leave them out.
 */
const selectDefinedBadges = async (supabase: Db): Promise<Array<{ id: string; key: string }>> => {
  const defined = new Set(BADGE_DEFINITIONS.map((badge) => badge.key))
  return unwrapRows(await supabase.from('badges').select('id, key'), 'badges').filter(({ key }) => defined.has(key))
}

const countAwards = async (supabase: Db): Promise<number> => {
  const badgeIds = (await selectDefinedBadges(supabase)).map(({ id }) => id)
  return readCount(await supabase.from('user_badges').select('user_id', HEAD_COUNT).in('badge_id', badgeIds), 'user_badges')
}

const countHolders = async (supabase: Db, badgeId: string): Promise<number> =>
  readCount(await supabase.from('user_badges').select('user_id', HEAD_COUNT).eq('badge_id', badgeId), 'user_badges')

const toCertificateRow = (row: CertificateRow): AdminCertificateRow => ({
  id: row.id,
  code: row.certificate_code,
  type: row.type,
  learnerName: row.learner_name || 'Learner',
  userId: row.user_id,
  issuedAt: row.issued_at,
  lessonsCompleted: row.lessons_completed,
  modulesCompleted: row.modules_completed,
  careerTitle: row.career_title,
  isTest: isTestCertificateCode(row.certificate_code),
})

export class AchievementsService {
  /** Numbers for the Achievements landing page. Test certificates are not counted. */
  public static async getOverview(): Promise<{ kpis: AdminAchievementsOverviewKpis; failed: boolean }> {
    try {
      const supabase = createServiceRoleClient()
      const issued = () =>
        supabase.from('certificates').select('id', HEAD_COUNT).not('certificate_code', 'like', `${TEST_CERTIFICATE_PREFIX}%`)
      const [badgesAwarded, certificates, monthCertificates, capstones] = await Promise.all([
        countAwards(supabase),
        issued(),
        issued().gte('issued_at', startOfMonth().toISOString()),
        supabase.from('capstone_submissions').select('id', HEAD_COUNT).eq('status', 'submitted'),
      ])
      return {
        // Badge definitions come from config — the same source the badges page
        // uses for its "Total Badges" KPI, so the two pages never diverge.
        kpis: {
          badgesDefined: BADGE_DEFINITIONS.length,
          badgesAwarded,
          certificatesIssued: readCount(certificates, 'certificates'),
          certificatesThisMonth: readCount(monthCertificates, 'certificates this month'),
          pendingCapstones: readCount(capstones, 'capstone_submissions'),
        },
        failed: false,
      }
    } catch (err) {
      console.warn('[AchievementsService] getOverview failed:', err)
      return {
        kpis: {
          badgesDefined: BADGE_DEFINITIONS.length,
          badgesAwarded: 0,
          certificatesIssued: 0,
          certificatesThisMonth: 0,
          pendingCapstones: 0,
        },
        failed: true,
      }
    }
  }

  /**
   * Every badge with how many people earned it. `user_badges` holds one row per person and
   * badge, so the row count is the number of people.
   */
  public static async getBadges(
    search = '',
    category: string | null = null,
    sortKey: AdminBadgeSortKey = 'awardCount',
    sortDir: 'asc' | 'desc' = 'desc'
  ): Promise<{ badges: AdminBadgeOverview[]; kpis: AdminBadgeKpis; failed: boolean }> {
    try {
      const supabase = createServiceRoleClient()
      const stored = await selectDefinedBadges(supabase)
      const awardCounts = new Map(
        await Promise.all(stored.map(async ({ id, key }) => [key, await countHolders(supabase, id)] as const))
      )

      const all = buildBadgeOverviews(BADGE_DEFINITIONS, awardCounts)
      const sorted = sortBadges(filterBadges(all, search, category), sortKey, sortDir)
      return { badges: sorted, kpis: computeBadgeKpis(all), failed: false }
    } catch (err) {
      console.warn('[AchievementsService] getBadges failed:', err)
      return { badges: [], kpis: { totalBadges: 0, totalAwards: 0, mostAwarded: null }, failed: true }
    }
  }

  /** One badge and the newest people to earn it. `null` when no such badge is defined. */
  public static async getBadgeDetail(key: string): Promise<AdminBadgeDetail | null> {
    const definition = BADGE_DEFINITIONS.find((b) => b.key === key)
    if (!definition) return null

    try {
      const supabase = createServiceRoleClient()
      const [badge] = unwrapRows(await supabase.from('badges').select('id').eq('key', key).limit(1), 'badges')
      if (!badge) return { ...definition, awardCount: 0, earners: [], failed: false }

      const [awardCount, recentRes] = await Promise.all([
        countHolders(supabase, badge.id),
        supabase
          .from('user_badges')
          .select('user_id, earned_at')
          .eq('badge_id', badge.id)
          .order('earned_at', { ascending: false })
          .order('user_id')
          .limit(RECENT_EARNERS),
      ])
      const recent = unwrapRows(recentRes, 'user_badges')
      const people =
        recent.length === 0
          ? []
          : unwrapRows(
              await supabase.from('users').select('id, name, username, email').in('id', recent.map((row) => row.user_id)),
              'users'
            )
      const nameById = new Map(people.map((p) => [p.id, p.name || p.username || p.email.split('@')[0]]))

      return {
        ...definition,
        awardCount,
        earners: recent.map((row) => ({
          userId: row.user_id,
          learnerName: nameById.get(row.user_id) || 'Learner',
          earnedAt: row.earned_at,
        })),
        failed: false,
      }
    } catch (err) {
      console.warn('[AchievementsService] getBadgeDetail failed:', err)
      return { ...definition, awardCount: 0, earners: [], failed: true }
    }
  }

  /**
   * One page of certificates, newest first unless sorted otherwise. Test certificates are
   * listed with `isTest` and left out of the numbers.
   */
  public static async getCertificates(
    search = '',
    type: string | null = null,
    page = 1,
    pageSize = 25,
    sortKey: AdminCertificateSortKey = 'issuedAt',
    sortDir: 'asc' | 'desc' = 'desc'
  ): Promise<{ certificates: AdminCertificateRow[]; total: number; kpis: AdminCertificateKpis; failed: boolean }> {
    try {
      const supabase = createServiceRoleClient()
      const certRows = await fetchAllRows<CertificateRow>((from, to) =>
        supabase.from('certificates').select('*').order('issued_at', { ascending: false }).order('id').range(from, to)
      )

      const all = certRows.map(toCertificateRow)
      const filtered = filterCertificates(all, search, type)
      const sorted = sortCertificates(filtered, sortKey, sortDir)
      const { items, total } = paginate(sorted, page, pageSize)
      return { certificates: items, total, kpis: computeCertificateKpis(all), failed: false }
    } catch (err) {
      console.warn('[AchievementsService] getCertificates failed:', err)
      return {
        certificates: [],
        total: 0,
        kpis: { totalIssued: 0, issuedThisMonth: 0, recentlyIssued: 0, distinctTypes: 0 },
        failed: true,
      }
    }
  }

  /** One certificate with its public link. `null` when there is none; throws when it cannot be read. */
  public static async getCertificateDetail(id: string): Promise<AdminCertificateDetail | null> {
    const response = await createServiceRoleClient().from('certificates').select('*').eq('id', id).maybeSingle()
    const cert = unwrapMaybe(response, 'certificates')
    if (!cert) return null

    const origin = (process.env.LEARNER_SITE_URL || BRAND.siteUrl).replace(/\/$/, '')
    return {
      ...toCertificateRow(cert),
      level: cert.level,
      totalXp: cert.total_xp,
      verificationUrl: `${origin}/verify/${encodeURIComponent(cert.certificate_code)}`,
    }
  }
}
