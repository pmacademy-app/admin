import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  legacyActiveBeforeSet,
  legacyFlashcardStats,
  legacyLessonStats,
  legacyModuleDefs,
  legacyUserStats,
  type LegacyTables,
} from './fixtures/analytics-legacy'
import type { CurriculumEntry } from '@/types'

/**
 * B5 parity: what AnalyticsService takes from an RPC must be exactly what the old
 * whole-table JS reductions returned.
 *
 * Rows are seeded in memory. The legacy reductions (fixtures/analytics-legacy.ts)
 * run over them directly. The service runs against a fake Supabase client whose
 * table queries filter the same rows and whose `rpc` answers with a JS
 * transcription of each SQL function in 20261012000001_admin_analytics_rpc.sql.
 */

const state = vi.hoisted(() => ({
  tables: null as unknown as LegacyTables,
  lessons: [] as CurriculumEntry[],
  failRpc: new Set<string>(),
  malformedRpc: new Set<string>(),
  failTables: new Set<string>(),
  queries: [] as Array<{ table: string; filters: string[]; head: boolean; orders: string[]; ranged: boolean }>,
  rpcCalls: [] as Array<{ fn: string; args?: Record<string, unknown> }>,
  rpcOrders: [] as Array<{ fn: string; col: string }>,
}))

/* ─── SQL transcriptions (one per function in the migration) ─────────────── */

const ts = (iso: string) => new Date(iso).getTime()

function sqlUserStats(users: LegacyTables['users']) {
  const rows = users.map((x) => ({
    lvl: Math.min(5, Math.max(1, x.level == null || x.level === 0 ? 1 : x.level)),
    streak: x.current_streak ?? 0,
    pub: x.is_portfolio_public === true,
  }))
  const count = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).length
  return {
    total: rows.length,
    public_portfolios: count((r) => r.pub),
    levels: { '1': count((r) => r.lvl === 1), '2': count((r) => r.lvl === 2), '3': count((r) => r.lvl === 3), '4': count((r) => r.lvl === 4), '5': count((r) => r.lvl === 5) },
    streaks: [
      count((r) => r.streak === 0),
      count((r) => r.streak >= 1 && r.streak <= 3),
      count((r) => r.streak >= 4 && r.streak <= 7),
      count((r) => r.streak >= 8 && r.streak <= 14),
      count((r) => r.streak >= 15 && r.streak <= 30),
      count((r) => r.streak > 30 || r.streak < 0),
    ],
  }
}

function sqlActiveUsers(xp: LegacyTables['xp_events'], pFrom: string, pTo: string) {
  const inRange = new Set(
    xp
      .filter((e) => e.user_id !== null && ts(e.created_at) >= ts(pFrom) && ts(e.created_at) <= ts(pTo))
      .map((e) => e.user_id as string)
  )
  return [...inRange].sort().map((userId) => ({
    user_id: userId,
    active_before: xp.some((b) => b.user_id === userId && ts(b.created_at) < ts(pFrom)),
  }))
}

function sqlLessonCompletionStats(
  progress: LegacyTables['user_lesson_progress'],
  pModules: Array<{ slug: string; lesson_ids: string[] }>
) {
  const completed = progress.filter((p) => p.status === 'completed')
  const modules = pModules.map((m, i) => {
    const lessonIds = [...new Set(m.lesson_ids)]
    const done = new Map<string, Set<string>>()
    for (const c of completed) {
      if (!lessonIds.includes(c.lesson_id)) continue
      if (!done.has(c.user_id)) done.set(c.user_id, new Set())
      done.get(c.user_id)!.add(c.lesson_id)
    }
    let completedUsers = 0
    for (const set of done.values()) if (lessonIds.length > 0 && set.size >= lessonIds.length) completedUsers++
    return { idx: i + 1, slug: m.slug, lesson_count: lessonIds.length, started: done.size, completed: completedUsers }
  })

  return { modules }
}

function sqlFlashcardStats(rows: LegacyTables['user_flashcard_srs']) {
  return { total: rows.length, distinct_users: new Set(rows.map((r) => r.user_id)).size }
}

/* ─── Fake Supabase client ────────────────────────────────────────────────── */

type Row = Record<string, unknown>
type Result = { data: unknown; error: { message: string } | null; count?: number | null }

function thenable(run: () => Result) {
  return {
    then<A, B>(onFulfilled?: (v: Result) => A | PromiseLike<A>, onRejected?: (e: unknown) => B | PromiseLike<B>) {
      return Promise.resolve().then(run).then(onFulfilled, onRejected)
    },
  }
}

/** A person's rows read along with the person: `xp_events!xp_events_user_id_fkey!inner(created_at)`. */
const EMBED = /(\w+)!\w+_user_id_fkey!inner\(/

function tableBuilder(table: string) {
  const preds: Array<{ col: string; test: (value: unknown) => boolean }> = []
  let embedded: string | null = null
  let counted = false
  const record = { table, filters: [] as string[], head: false, orders: [] as string[], ranged: false }
  state.queries.push(record)
  const asTime = (v: unknown) => (typeof v === 'string' ? ts(v) : NaN)
  let window: [number, number] | null = null

  /** The rows of `name` that pass the filters written as `prefix` + column. */
  const rowsOf = (name: string, prefix = '') =>
    (state.tables[name as keyof LegacyTables] as unknown as Row[]).filter((r) =>
      preds.every(({ col, test }) => (prefix ? !col.startsWith(prefix) : col.includes('.')) || test(r[col.slice(prefix.length)]))
    )
  const withEmbedded = (people: Row[], name: string) => {
    const rows = rowsOf(name, `${name}.`)
    return people
      .map((person) => ({ ...person, [name]: rows.filter((r) => r.user_id === person.id) }) as Row)
      .filter((person) => (person[name] as Row[]).length > 0)
  }

  const run = (): Result => {
    // The measurement tables are not applied here.
    if (table === 'weekly_totals' || table === 'lesson_study') return { data: null, error: { code: 'PGRST205', message: 'no table' }, count: null } as Result
    const failing = [table, embedded].find((name) => name !== null && state.failTables.has(name))
    if (failing) return { data: null, error: { message: `${failing} unavailable` }, count: null }
    const rows = embedded ? withEmbedded(rowsOf(table), embedded) : rowsOf(table)
    if (record.head) return { data: null, error: null, count: rows.length }
    return { data: window ? rows.slice(window[0], window[1] + 1) : rows, error: null, count: counted ? rows.length : null }
  }

  const builder = {
    select(cols: string, opts?: { head?: boolean; count?: string }) {
      record.head = Boolean(opts?.head)
      counted = Boolean(opts?.count)
      embedded = EMBED.exec(cols)?.[1] ?? null
      return builder
    },
    eq(col: string, val: unknown) {
      record.filters.push(`eq:${col}`)
      preds.push({ col, test: (v) => v === val })
      return builder
    },
    is(col: string, val: null) {
      record.filters.push(`is:${col}`)
      preds.push({ col, test: (v) => (v ?? null) === val })
      return builder
    },
    neq(col: string, val: unknown) {
      record.filters.push(`neq:${col}`)
      preds.push({ col, test: (v) => v !== val })
      return builder
    },
    not(col: string, op: string) {
      // Only used to leave out test certificates, which this seed does not have.
      record.filters.push(`not.${op}:${col}`)
      return builder
    },
    gte(col: string, val: string | number) {
      record.filters.push(`gte:${col}`)
      preds.push({ col, test: (v) => v != null && (typeof val === 'number' ? Number(v) >= val : asTime(v) >= ts(val)) })
      return builder
    },
    lte(col: string, val: string) {
      record.filters.push(`lte:${col}`)
      preds.push({ col, test: (v) => v != null && asTime(v) <= ts(val) })
      return builder
    },
    lt(col: string, val: string) {
      record.filters.push(`lt:${col}`)
      preds.push({ col, test: (v) => v != null && asTime(v) < ts(val) })
      return builder
    },
    like() {
      return builder
    },
    order(col: string) {
      record.orders.push(col)
      return builder
    },
    range(from: number, to: number) {
      record.ranged = true
      window = [from, to]
      return thenable(run)
    },
    ...thenable(run),
  }
  return builder
}

function rpc(fn: string, args?: Record<string, unknown>) {
  state.rpcCalls.push({ fn, args })
  const answer = (): unknown => {
    const t = state.tables
    switch (fn) {
      case 'admin_user_stats':
        return sqlUserStats(t.users)
      case 'admin_active_users':
        return sqlActiveUsers(t.xp_events, args!.p_from as string, args!.p_to as string)
      case 'admin_lesson_completion_stats':
        return sqlLessonCompletionStats(t.user_lesson_progress, args!.p_modules as Array<{ slug: string; lesson_ids: string[] }>)
      case 'admin_flashcard_stats':
        return sqlFlashcardStats(t.user_flashcard_srs)
      default:
        throw new Error(`unexpected rpc ${fn}`)
    }
  }
  let orderBy: string | null = null
  const run = (window?: [number, number]): Result => {
    if (state.failRpc.has(fn)) return { data: null, error: { message: `function public.${fn} does not exist` } }
    if (state.malformedRpc.has(fn)) return { data: { unexpected: true }, error: null }
    let data = answer()
    if (orderBy && Array.isArray(data)) {
      const col = orderBy
      data = [...data].sort((a, b) => String(a[col]).localeCompare(String(b[col])))
    }
    return { data: window && Array.isArray(data) ? data.slice(window[0], window[1] + 1) : data, error: null }
  }
  const builder = {
    ...thenable(() => run()),
    order: (col: string) => {
      state.rpcOrders.push({ fn, col })
      orderBy = col
      return builder
    },
    range: (from: number, to: number) => thenable(() => run([from, to])),
  }
  return builder
}

vi.mock('../supabase', () => ({
  createServiceRoleClient: () => ({ from: (table: string) => tableBuilder(table), rpc }),
}))
// Counted from whole tables on purpose; admin-learner-funnel.test.ts covers it.
vi.mock('../admin/learner-funnel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../admin/learner-funnel')>()),
  loadLearnerMilestones: async () => ({
    signedUp: 0,
    firstLessonAt: [],
    finishedModule: 0,
    finishedCourse: 0,
    submittedCapstone: 0,
    earnedCertificate: 0,
  }),
}))
vi.mock('../lesson-loader', () => ({
  fetchCurriculumData: async () => ({ lessons: state.lessons }),
}))

import { AnalyticsService } from '../admin/analytics-service'
import {
  moduleDropOffsFromStats,
  parseFlashcardStats,
  parseLessonCompletionStats,
  parseUserStats,
  streakDistributionFromStats,
} from '../admin/analytics-rpc'
import { computeNewVsReturning } from '../admin/analytics-aggregation'
import { resolveRange } from '../admin/dashboard-aggregation'

/* ─── Seed ────────────────────────────────────────────────────────────────── */

const NOW = new Date('2026-08-15T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function lesson(id: string, module: string, order: number): CurriculumEntry {
  return { id, slug: id, title: id, module, order, difficulty: 1, estimatedReadingTime: 1, estimatedCompletionTime: 1, prerequisites: [] }
}

function seed(): { tables: LegacyTables; lessons: CurriculumEntry[] } {
  const r = rng(42)
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
  const at = (daysAgo: number) => new Date(NOW.getTime() - daysAgo * DAY - Math.floor(r() * DAY)).toISOString()

  const lessons = [
    lesson('f1', 'foundations', 1),
    lesson('f2', 'foundations', 2),
    lesson('f3', 'foundations', 3),
    lesson('d1', 'discovery-lab', 4),
    lesson('d2', 'discovery-lab', 5),
    lesson('x1', 'unknown-module', 6),
  ]

  const userIds = Array.from({ length: 60 }, (_, i) => `u${String(i).padStart(3, '0')}`)
  const users = userIds.map((id, i) => ({
    id,
    created_at: at(Math.floor(r() * 150)),
    level: pick([null, 0, 1, 2, 3, 4, 5, 7, -1]),
    current_streak: pick([null, 0, 1, 3, 4, 7, 8, 14, 15, 30, 31, 90, -2]),
    is_portfolio_public: i % 7 === 0 ? null : r() < 0.4,
  }))

  const sources = ['lesson', 'quiz', 'streak', 'flashcard', 'capstone', 'weird']
  const xp_events = Array.from({ length: 700 }, () => ({
    user_id: r() < 0.05 ? null : pick(userIds),
    xp_amount: pick([0, 5, 10, 25, -3]),
    source_type: pick(sources),
    created_at: at(Math.floor(r() * 140)),
  }))

  const allLessonIds = [...lessons.map((l) => l.id), 'orphan-lesson']
  const user_lesson_progress: LegacyTables['user_lesson_progress'] = []
  for (const userId of userIds) {
    // A few learners finish everything so course/module completion is non-zero.
    const full = r() < 0.15
    for (const lessonId of allLessonIds) {
      if (!full && r() < 0.55) continue
      const status = full ? 'completed' : pick(['completed', 'completed', 'in_progress', 'not_started'])
      user_lesson_progress.push({
        user_id: userId,
        lesson_id: lessonId,
        status,
        completed_at: status === 'completed' ? (r() < 0.05 ? null : at(Math.floor(r() * 120))) : null,
      })
    }
  }

  const quiz_attempts = Array.from({ length: 200 }, () => ({
    user_id: r() < 0.05 ? null : pick(userIds),
    is_correct: r() < 0.6,
    attempted_at: at(Math.floor(r() * 100)),
  }))
  const capstone_submissions = Array.from({ length: 40 }, (_, i) => ({
    id: `c${i}`,
    user_id: r() < 0.1 ? null : pick(userIds),
    status: pick(['submitted', 'reviewed', 'needs_revision']),
    submitted_at: at(Math.floor(r() * 120)),
  }))
  const certificates = Array.from({ length: 25 }, (_, i) => ({
    id: `cert${i}`,
    user_id: pick(userIds),
    issued_at: at(Math.floor(r() * 150)),
  }))
  const user_badges = Array.from({ length: 13 }, (_, i) => ({ id: `b${i}` }))
  const user_flashcard_srs = Array.from({ length: 90 }, (_, i) => ({ user_id: pick(userIds), flashcard_id: `fc${i}` }))

  return {
    tables: { users, xp_events, user_lesson_progress, quiz_attempts, capstone_submissions, certificates, user_badges, user_flashcard_srs },
    lessons,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  const seeded = seed()
  state.tables = seeded.tables
  state.lessons = seeded.lessons
  state.failRpc = new Set()
  state.malformedRpc = new Set()
  state.failTables = new Set()
  state.queries = []
  state.rpcCalls = []
  state.rpcOrders = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/* ─── Tests ───────────────────────────────────────────────────────────────── */

describe('B5 analytics RPC parity with the legacy JS reductions', () => {
  it.each([
    ['7d', null, null],
    ['30d', null, null],
    ['90d', null, null],
    ['custom', '2026-05-01', '2026-07-20'],
  ] as const)('every RPC-backed section of the workspace matches for range %s', async (rangeKey, from, to) => {
    const actual = await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey, from, to, tab: 'learning' })
    const range = resolveRange(rangeKey, from, to)
    const { users, xp_events: xp, user_lesson_progress: progress, user_flashcard_srs: cards } = state.tables
    const legacyUsers = legacyUserStats(users)
    const legacyCards = legacyFlashcardStats(cards)
    const activeUserIds = new Set(
      xp.flatMap((e) => (e.user_id && ts(e.created_at) >= range.start.getTime() && ts(e.created_at) <= range.end.getTime() ? [e.user_id] : []))
    )
    const newVsReturning = computeNewVsReturning({
      activeUserIds,
      usersActiveBeforeWindow: legacyActiveBeforeSet(xp, range.start.toISOString()),
    })
    const dropOffs = legacyLessonStats(legacyModuleDefs(state.lessons), progress)

    expect(actual.failed).toBeUndefined()
    expect(actual.learners).toMatchObject({
      totalUsers: legacyUsers.totalUsers,
      activeLearners: activeUserIds.size,
      ...newVsReturning,
      streakDistribution: legacyUsers.streakDistribution,
    })
    expect(actual.outcomes.publicPortfolios).toBe(legacyUsers.publicPortfolios)
    expect(actual.learning.moduleDropOffs).toEqual(dropOffs)
    expect(actual.engagement).toMatchObject({
      flashcardsInReview: legacyCards.total,
      activeFlashcardLearners: legacyCards.distinctUsers,
    })
    // Sanity: the seed exercises the interesting branches.
    expect(dropOffs.some((m) => m.learnersCompleted > 0)).toBe(true)
    expect(newVsReturning.returningLearners).toBeGreaterThan(0)
  })

  it('user stats: streaks match, including null, 0, negative and out-of-range values', () => {
    const stats = parseUserStats(sqlUserStats(state.tables.users))!
    const legacy = legacyUserStats(state.tables.users)
    expect(stats.total).toBe(legacy.totalUsers)
    expect(stats.publicPortfolios).toBe(legacy.publicPortfolios)
    expect(streakDistributionFromStats(stats)).toEqual(legacy.streakDistribution)
  })

  it('active users: the "active before" flag matches the old set for every in-range learner', () => {
    const range = resolveRange('30d')
    const fromIso = range.start.toISOString()
    const rows = sqlActiveUsers(state.tables.xp_events, fromIso, range.end.toISOString())
    const legacy = legacyActiveBeforeSet(state.tables.xp_events, fromIso)
    for (const row of rows) expect(row.active_before).toBe(legacy.has(row.user_id))
  })

  it('lesson stats: drop-offs match, also without modules', () => {
    const defs = legacyModuleDefs(state.lessons)
    const stats = parseLessonCompletionStats(
      sqlLessonCompletionStats(state.tables.user_lesson_progress, defs.map((d) => ({ slug: d.slug, lesson_ids: d.lessonIds })))
    )!
    expect(moduleDropOffsFromStats(defs, stats)).toEqual(legacyLessonStats(defs, state.tables.user_lesson_progress))
    expect(moduleDropOffsFromStats([], stats)).toEqual([])
  })

  it('flashcard stats match', () => {
    expect(parseFlashcardStats(sqlFlashcardStats(state.tables.user_flashcard_srs))).toEqual(
      legacyFlashcardStats(state.tables.user_flashcard_srs)
    )
  })

  it('pages admin_active_users past the PostgREST row cap', async () => {
    const many = Array.from({ length: 2300 }, (_, i) => ({
      user_id: `p${String(i).padStart(5, '0')}`,
      xp_amount: 1,
      source_type: 'lesson',
      created_at: new Date(NOW.getTime() - DAY).toISOString(),
    }))
    state.tables.xp_events = [...state.tables.xp_events, ...many]
    const template = state.tables.users[0]
    state.tables.users = [...state.tables.users, ...many.map(({ user_id }) => ({ ...template, id: user_id }))]
    const data = await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '7d' })
    expect(state.rpcCalls.filter((c) => c.fn === 'admin_active_users').length).toBeGreaterThanOrEqual(3)
    // Every page is ordered by the outer query, so pages cannot overlap or skip rows.
    expect(state.rpcOrders.filter((o) => o.fn === 'admin_active_users')).toEqual(
      state.rpcCalls.filter((c) => c.fn === 'admin_active_users').map(() => ({ fn: 'admin_active_users', col: 'user_id' }))
    )
    expect(data.learners.newLearners + data.learners.returningLearners).toBe(data.learners.activeLearners)
  })

  it('only sends date-bounded row queries; whole-table work goes through RPCs and head counts', async () => {
    await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '30d' })
    for (const q of state.queries) {
      if (q.head) continue
      expect(q.filters.some((f) => f.startsWith('gte:')), `${q.table} query is unbounded`).toBe(true)
    }
    expect(new Set(state.rpcCalls.map((c) => c.fn))).toEqual(
      new Set(['admin_user_stats', 'admin_active_users', 'admin_lesson_completion_stats', 'admin_flashcard_stats'])
    )
  })

  it('orders every paged table read, so pages past the row cap cannot overlap or skip', async () => {
    await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '30d' })
    const paged = state.queries.filter((q) => q.ranged)
    expect(paged.length).toBeGreaterThan(0)
    for (const q of paged) {
      // The primary key is the last sort column: the range column alone can tie.
      const key = q.table === 'user_lesson_progress' ? ['user_id', 'lesson_id'] : ['id']
      expect(q.orders.slice(-key.length), `${q.table} paged read is unordered`).toEqual(key)
    }
  })

  it.each([
    ['admin_user_stats', (d: Awaited<ReturnType<typeof AnalyticsService.getAnalyticsWorkspaceData>>) => d.learners.totalUsers],
    ['admin_active_users', (d: Awaited<ReturnType<typeof AnalyticsService.getAnalyticsWorkspaceData>>) => d.learners.returningLearners],
    ['admin_lesson_completion_stats', (d: Awaited<ReturnType<typeof AnalyticsService.getAnalyticsWorkspaceData>>) => d.learning.moduleDropOffs.length],
    ['admin_flashcard_stats', (d: Awaited<ReturnType<typeof AnalyticsService.getAnalyticsWorkspaceData>>) => d.engagement.flashcardsInReview],
  ])('a failing %s marks the payload failed, zeroes its section and keeps the rest', async (fn, pick) => {
    state.failRpc.add(fn)
    const data = await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '90d' })
    expect(data.failed).toBe(true)
    expect(pick(data)).toBe(0)
    // Range-bounded data still loads.
    expect(data.engagement.xpEarned).toBeGreaterThan(0)
    expect(data.overview.kpis.lessonsCompleted).toBeGreaterThan(0)
  })
})

describe('analytics RPC parsing: a malformed payload is null, never zeros', () => {
  const userStats = () => sqlUserStats(state.tables.users) as unknown as Record<string, unknown>

  it('user stats need total, public_portfolios and every streak bucket', () => {
    expect(parseUserStats(userStats())).not.toBeNull()
    expect(parseUserStats({})).toBeNull()
    expect(parseUserStats({ ...userStats(), total: undefined })).toBeNull()
    expect(parseUserStats({ ...userStats(), public_portfolios: 'many' })).toBeNull()
    expect(parseUserStats({ ...userStats(), streaks: [1, 2] })).toBeNull()
    expect(parseUserStats({ ...userStats(), streaks: null })).toBeNull()
  })

  it('keeps real zeros and numeric strings', () => {
    const zero = { total: 0, public_portfolios: '0', streaks: [0, 0, 0, 0, 0, 0] }
    expect(parseUserStats(zero)).toEqual({ total: 0, publicPortfolios: 0, streaks: [0, 0, 0, 0, 0, 0] })
    expect(parseFlashcardStats({ total: 0, distinct_users: 0 })).toEqual({ total: 0, distinctUsers: 0 })
    expect(parseLessonCompletionStats({ modules: [] })).toEqual({ modules: new Map() })
  })

  it('lesson and flashcard stats reject missing or non-numeric keys', () => {
    expect(parseLessonCompletionStats({})).toBeNull()
    expect(parseLessonCompletionStats({ modules: [{ idx: 1, started: 'x', completed: 1 }] })).toBeNull()
    expect(parseFlashcardStats({ total: 4 })).toBeNull()
    expect(parseFlashcardStats({ total: null, distinct_users: 1 })).toBeNull()
  })

  it('a malformed RPC payload marks the workspace failed instead of caching zeros', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // An object without the count keys, as a changed function would return.
    state.malformedRpc.add('admin_flashcard_stats')
    const data = await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '30d' })
    expect(data.failed).toBe(true)
    expect(data.engagement.flashcardsInReview).toBe(0)
  })
})

describe('analytics service: head-count failures', () => {
  it('a failing badge count marks the payload failed instead of reading as zero badges', async () => {
    state.failTables.add('user_badges')
    const data = await AnalyticsService.getAnalyticsWorkspaceData({ rangeKey: '30d' })
    expect(data.failed).toBe(true)
  })
})
