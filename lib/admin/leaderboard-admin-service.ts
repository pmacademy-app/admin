import { fetchAllRows, type Db, type Selected } from '@/lib/db'
import { selectOptedOutUserIds } from '@/lib/db/leaderboard'
import { createServiceRoleClient } from '../supabase'
import { calculateLevel } from '../xp'
import {
  calculateWeekStart,
  calculateRankings,
  type LeaderboardEntry,
  type RawLeaderboardUserMetric,
} from '../leaderboard'
import { cacheWithMaxAge } from './bounded-cache'
import { ADMIN_CACHE_TAGS } from './cache-tags'

/**
 * The weekly leaderboard as admins see it: the same week (Monday, UTC), the same people
 * (anyone with XP) and the same order as `lib/leaderboard-db.ts` builds for learners.
 * Learners who hid themselves are listed too, but without a rank, because the learner site
 * leaves them out before it ranks anyone.
 *
 * The `get_weekly_leaderboard` RPC is not used: it is not applied to production, and it drops
 * hidden learners, whom admins need to see.
 */

export const LEADERBOARD_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Learners earn XP on their own site, which cannot clear this cache, so new XP shows within this time. */
const BOARD_CACHE_SECONDS = 90

/** More weekly XP than this with no study day, or more lessons than this in a week, is flagged. */
const SUSPICIOUS_WEEKLY_XP = 3000
const SUSPICIOUS_WEEKLY_LESSONS = 45

export interface AdminLeaderboardUser extends Omit<LeaderboardEntry, 'rank'> {
  /** The rank learners see, or null for a learner who hid themselves from the board. */
  rank: number | null
  email: string | null
  isOptedIn: boolean
  isAnomaly: boolean
  anomalyReason: string | null
}

export interface AdminLeaderboardQuery {
  /** Monday of the week as YYYY-MM-DD. Defaults to the week learners see now. */
  weekStart?: string
  search?: string
  tier?: string
  anomaliesOnly?: boolean
  page?: number
  pageSize?: number
}

export interface AdminLeaderboardData {
  /** True when the board could not be read. Every number is then meaningless: do not show it. */
  failed: boolean
  weekStart: string
  /** Learners with any XP, across the whole board. */
  totalLearners: number
  /** Learners who earned XP or finished a lesson this week. */
  activeLearners: number
  optedInLearners: number
  totalWeeklyXp: number
  anomalyCount: number
  /** Learners that match the search and filters, across all pages. */
  total: number
  page: number
  pageSize: number
  totalPages: number
  entries: AdminLeaderboardUser[]
}

type RosterRow = Selected<
  'users',
  'id' | 'username' | 'name' | 'email' | 'avatar_url' | 'total_xp' | 'current_streak'
>

function selectRoster(db: Db): Promise<RosterRow[]> {
  return fetchAllRows<RosterRow>((from, to) =>
    db
      .from('users')
      .select('id, username, name, email, avatar_url, total_xp, current_streak')
      .gt('total_xp', 0)
      .order('id', { ascending: true })
      .range(from, to)
  )
}

type WeekLessonRow = Selected<'user_lesson_progress', 'user_id' | 'completed_at'>
type WeekXpRow = Selected<'xp_events', 'user_id' | 'xp_amount'>

/** From `startIso` up to, but not including, `endIso`. The learner site's queries have no end, which is only right for the week that is still running. */
interface Week {
  startIso: string
  endIso: string
}

function selectWeekLessons(db: Db, { startIso, endIso }: Week): Promise<WeekLessonRow[]> {
  return fetchAllRows<WeekLessonRow>((from, to) =>
    db
      .from('user_lesson_progress')
      .select('user_id, completed_at')
      .eq('status', 'completed')
      .gte('completed_at', startIso)
      .lt('completed_at', endIso)
      .order('user_id', { ascending: true })
      .order('lesson_id', { ascending: true })
      .range(from, to)
  )
}

function selectWeekXp(db: Db, { startIso, endIso }: Week): Promise<WeekXpRow[]> {
  return fetchAllRows<WeekXpRow>((from, to) =>
    db
      .from('xp_events')
      .select('user_id, xp_amount')
      .gte('created_at', startIso)
      .lt('created_at', endIso)
      .order('id', { ascending: true })
      .range(from, to)
  )
}

function sumXpByUser(events: WeekXpRow[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const { user_id, xp_amount } of events) {
    if (user_id) totals.set(user_id, (totals.get(user_id) ?? 0) + (xp_amount || 0))
  }
  return totals
}

function groupLessonsByUser(rows: WeekLessonRow[]): Map<string, { count: number; days: Set<string> }> {
  const byUser = new Map<string, { count: number; days: Set<string> }>()
  for (const { user_id, completed_at } of rows) {
    if (!user_id) continue
    const entry = byUser.get(user_id) ?? { count: 0, days: new Set<string>() }
    entry.count += 1
    // UTC days, as on the learner site.
    if (completed_at) entry.days.add(new Date(completed_at).toISOString().slice(0, 10))
    byUser.set(user_id, entry)
  }
  return byUser
}

function anomalyReason({ xpEarned, daysStudied, lessonsCompleted }: RawLeaderboardUserMetric): string | null {
  if (xpEarned > SUSPICIOUS_WEEKLY_XP && daysStudied === 0) return 'High XP without any study day'
  if (lessonsCompleted > SUSPICIOUS_WEEKLY_LESSONS) return `More than ${SUSPICIOUS_WEEKLY_LESSONS} lessons in one week`
  return null
}

async function buildBoard(db: Db, weekStart: string): Promise<AdminLeaderboardUser[]> {
  const start = new Date(weekStart)
  const week: Week = { startIso: start.toISOString(), endIso: new Date(start.getTime() + WEEK_MS).toISOString() }
  const [roster, optOuts, lessons, events] = await Promise.all([
    selectRoster(db),
    selectOptedOutUserIds(db),
    selectWeekLessons(db, week),
    selectWeekXp(db, week),
  ])
  const hidden = new Set(optOuts.map((row) => row.user_id))
  const xpByUser = sumXpByUser(events)
  const lessonsByUser = groupLessonsByUser(lessons)
  const emails = new Map(roster.map((user) => [user.id, user.email]))

  const metrics: RawLeaderboardUserMetric[] = roster.map((user) => {
    const level = calculateLevel(user.total_xp || 0)
    const studied = lessonsByUser.get(user.id)
    return {
      userId: user.id,
      username: user.username ?? null,
      name: user.name ?? null,
      avatarUrl: user.avatar_url ?? null,
      levelTitle: level.title,
      level: level.level,
      daysStudied: studied?.days.size ?? 0,
      lessonsCompleted: studied?.count ?? 0,
      xpEarned: xpByUser.get(user.id) ?? 0,
      currentStreak: user.current_streak || 0,
      totalXp: user.total_xp || 0,
    }
  })

  let publicRank = 0
  return calculateRankings(metrics).map((entry) => {
    const isOptedIn = !hidden.has(entry.userId)
    if (isOptedIn) publicRank += 1
    const reason = anomalyReason(entry)
    return {
      ...entry,
      rank: isOptedIn ? publicRank : null,
      email: emails.get(entry.userId) ?? null,
      isOptedIn,
      isAnomaly: reason !== null,
      anomalyReason: reason,
    }
  })
}

/** The ranking of one week. Every search, filter and page is cut from it. A failed read throws and is not kept. */
const loadBoard = (weekStart: string): Promise<AdminLeaderboardUser[]> =>
  cacheWithMaxAge(() => buildBoard(createServiceRoleClient(), weekStart), ['admin-leaderboard', weekStart], {
    revalidate: BOARD_CACHE_SECONDS,
    tags: [ADMIN_CACHE_TAGS.leaderboard],
  })()

function matches(entry: AdminLeaderboardUser, { search, tier, anomaliesOnly }: AdminLeaderboardQuery): boolean {
  if (anomaliesOnly && !entry.isAnomaly) return false
  if (tier && tier !== 'all' && entry.tier?.toLowerCase() !== tier.toLowerCase()) return false
  const term = search?.trim().toLowerCase()
  if (!term) return true
  return [entry.name, entry.username, entry.email].some((value) => value?.toLowerCase().includes(term))
}

const emptyBoard = (weekStart: string, pageSize: number): AdminLeaderboardData => ({
  failed: true,
  weekStart,
  totalLearners: 0,
  activeLearners: 0,
  optedInLearners: 0,
  totalWeeklyXp: 0,
  anomalyCount: 0,
  total: 0,
  page: 1,
  pageSize,
  totalPages: 1,
  entries: [],
})

export class LeaderboardAdminService {
  /** One page of the board plus totals for all of it. Never throws; a failed read sets `failed`. */
  public static async getLeaderboardData(query: AdminLeaderboardQuery = {}): Promise<AdminLeaderboardData> {
    const weekStart = query.weekStart || calculateWeekStart()
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, query.pageSize ?? LEADERBOARD_PAGE_SIZE))
    try {
      const board = await loadBoard(weekStart)
      const found = board.filter((entry) => matches(entry, query))
      const totalPages = Math.max(1, Math.ceil(found.length / pageSize))
      const page = Math.min(totalPages, Math.max(1, query.page ?? 1))
      return {
        failed: false,
        weekStart,
        totalLearners: board.length,
        activeLearners: board.filter((e) => e.xpEarned > 0 || e.lessonsCompleted > 0).length,
        optedInLearners: board.filter((e) => e.isOptedIn).length,
        totalWeeklyXp: board.reduce((sum, e) => sum + e.xpEarned, 0),
        anomalyCount: board.filter((e) => e.isAnomaly).length,
        total: found.length,
        page,
        pageSize,
        totalPages,
        entries: found.slice((page - 1) * pageSize, page * pageSize),
      }
    } catch (error) {
      console.error('[admin-leaderboard] The board could not be read:', error)
      return emptyBoard(weekStart, pageSize)
    }
  }
}
