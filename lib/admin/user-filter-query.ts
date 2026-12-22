/**
 * Shared server-side user filtering layer.
 *
 * Used by the Users workspace, email broadcasts and in-app notifications, so the recipient
 * count shown before a send matches the people the send reaches.
 *
 * Every sub-query reads all of its rows and throws when a read fails. An empty answer from a
 * failed read would drop a constraint, and people who opted out would be written to.
 *
 * All queries use the service-role client: this module is server-only.
 */

import { createServiceRoleClient } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/db/pagination'
import type { AdminUserFilters } from './types'
import { dayBounds, getAdminTimezone, isValidDay } from './security-digest/time'

export type { AdminUserFilters }

/** Result returned by `queryUserIds` and `countMatchingUsers`. */
export interface UserFilterResult {
  /** Ordered user IDs that match all filters. */
  userIds: string[]
  /** Total count of matching users (before pagination). */
  total: number
}

/** Result for a paginated user query (IDs for this page only). */
export interface PagedUserFilterResult extends UserFilterResult {
  page: number
  pageSize: number
  totalPages: number
}

export interface UserFilterOptions {
  /** Keep people whose address is unsubscribed or bounced. For lists, never for sends. */
  includeSuppressed?: boolean
  /** Leave out people who turned off all email, learning email or product updates. */
  respectEmailOptOut?: boolean
  /** Keep only people who opted in to marketing email (the setting is off by default). */
  requireMarketingOptIn?: boolean
}

export interface SampledUser {
  id: string
  name: string | null
  email: string
  career_role: string | null
  goal: string | null
  onboarding_completed: boolean
}

type SupabaseClient = ReturnType<typeof createServiceRoleClient>
type UserIdRow = { user_id: string | null }

/** Ids per `.in()` list: more than this and the request URL gets too long. */
export const ID_CHUNK_SIZE = 100

export function chunkIds<T>(items: readonly T[], size = ID_CHUNK_SIZE): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

/* --- Sub-queries -------------------------------------------------------- */

const idSet = (rows: UserIdRow[]): Set<string> =>
  new Set(rows.map((row) => row.user_id).filter((id): id is string => Boolean(id)))

async function fetchVerifiedUserIds(supabase: SupabaseClient): Promise<Set<string>> {
  const verified = new Set<string>()
  const perPage = 1000
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(error.message)
    for (const user of data.users) {
      if (user.email_confirmed_at) verified.add(user.id)
    }
    if (data.users.length < perPage) return verified
  }
}

/** People who earned XP in the given range (ISO timestamps, either end open). */
async function fetchActiveUserIds(supabase: SupabaseClient, from?: string, to?: string): Promise<Set<string>> {
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) => {
      let query = supabase.from('xp_events').select('user_id')
      if (from) query = query.gte('created_at', from)
      if (to) query = query.lte('created_at', to)
      return query.order('id').range(start, end)
    })
  )
}

/** People with at least one completed lesson. */
async function fetchUsersWithProgress(supabase: SupabaseClient): Promise<Set<string>> {
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) =>
      supabase
        .from('user_lesson_progress')
        .select('user_id')
        .eq('status', 'completed')
        .order('user_id')
        .order('lesson_id')
        .range(start, end)
    )
  )
}

/** Either badge means every lesson and capstone is done: the key was renamed, old awards keep theirs. */
const COMPLETION_BADGE_KEYS = ['pm_academy_graduate', 'cpo_completion']

async function fetchCompletedUserIds(supabase: SupabaseClient): Promise<Set<string>> {
  const { data: badges, error } = await supabase.from('badges').select('id').in('key', COMPLETION_BADGE_KEYS)
  if (error) throw new Error(error.message)
  const badgeIds = (badges ?? []).map((badge) => badge.id)
  if (badgeIds.length === 0) return new Set()
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) =>
      supabase
        .from('user_badges')
        .select('user_id')
        .in('badge_id', badgeIds)
        .order('user_id')
        .order('badge_id')
        .range(start, end)
    )
  )
}

async function fetchMarketingOptInIds(supabase: SupabaseClient): Promise<Set<string>> {
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) =>
      supabase
        .from('user_notification_preferences')
        .select('user_id')
        .eq('marketing_email', true)
        .order('user_id')
        .range(start, end)
    )
  )
}

async function fetchEmailOptOutIds(supabase: SupabaseClient): Promise<Set<string>> {
  const optedOut = ['all_notifications', 'all_email', 'learning_email', 'product_updates_email']
    .map((column) => `${column}.eq.false`)
    .join(',')
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) =>
      supabase
        .from('user_notification_preferences')
        .select('user_id')
        .or(optedOut)
        .order('user_id')
        .range(start, end)
    )
  )
}

async function fetchUsersReceivedTemplate(supabase: SupabaseClient, templateKey: string): Promise<Set<string>> {
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) =>
      supabase
        .from('email_queue')
        .select('user_id')
        .eq('template_key', templateKey)
        .eq('status', 'delivered')
        .order('id')
        .range(start, end)
    )
  )
}

/** People a broadcast has already reached, or is about to. */
async function fetchUsersReceivedBroadcast(supabase: SupabaseClient, broadcastId: string): Promise<Set<string>> {
  return idSet(
    await fetchAllRows<UserIdRow>((start, end) =>
      supabase
        .from('email_queue')
        .select('user_id')
        .eq('broadcast_id', broadcastId)
        .in('status', ['delivered', 'pending', 'processing', 'retrying'])
        .order('id')
        .range(start, end)
    )
  )
}

const normalizeEmail = (email: string | null | undefined): string => email?.trim().toLowerCase() ?? ''

async function fetchSuppressedUserIds(
  supabase: SupabaseClient,
  loadPeople: () => Promise<Array<{ id: string; email: string }>>
): Promise<Set<string>> {
  const rows = await fetchAllRows<{ email: string }>((start, end) =>
    supabase.from('email_suppressions').select('email').order('id').range(start, end)
  )
  const suppressed = new Set(rows.map((row) => normalizeEmail(row.email)).filter(Boolean))
  if (suppressed.size === 0) return new Set()
  const people = await loadPeople()
  return new Set(people.filter((person) => suppressed.has(normalizeEmail(person.email))).map((person) => person.id))
}

/* --- Filter rules ------------------------------------------------------- */

/** A bad date must stop the query: skipping the filter would silently widen the audience. */
function dayBound(name: string, day: string | undefined, end: 'start' | 'end'): string | undefined {
  if (!day) return undefined
  if (!isValidDay(day)) throw new Error(`${name} is not a valid date. Use YYYY-MM-DD.`)
  const { startIso, endIso } = dayBounds(day, getAdminTimezone())
  // The filter is inclusive, so the end is the last millisecond of that day.
  return end === 'start' ? startIso : new Date(Date.parse(endIso) - 1).toISOString()
}

const daysAgo = (days: number): string => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

const without = (from: Set<string>, removed: Set<string>): Set<string> =>
  new Set([...from].filter((id) => !removed.has(id)))

const intersectAll = (sets: Array<Set<string>>): Set<string> | null => {
  if (sets.length === 0) return null
  const [smallest, ...rest] = [...sets].sort((a, b) => a.size - b.size)
  return new Set([...smallest].filter((id) => rest.every((set) => set.has(id))))
}

/** One entry per active filter: the ids it keeps, or the ids it removes. */
function buildConstraints(
  filters: AdminUserFilters,
  supabase: SupabaseClient,
  options: UserFilterOptions,
  loadPeople: () => Promise<Array<{ id: string; email: string }>>
): { keep: Array<Promise<Set<string>>>; remove: Array<Promise<Set<string>>> } {
  const keep: Array<Promise<Set<string>>> = []
  const remove: Array<Promise<Set<string>>> = []

  if (filters.userIds) keep.push(Promise.resolve(new Set(filters.userIds)))

  if (filters.verification) {
    const target = filters.verification === 'verified' ? keep : remove
    target.push(fetchVerifiedUserIds(supabase))
  }

  const activeDays = filters.activeLastDays ?? (filters.activity === 'active' ? 30 : undefined)
  const inactiveDays = filters.inactiveLastDays ?? (filters.activity === 'inactive' ? 30 : undefined)
  if (activeDays !== undefined) {
    keep.push(fetchActiveUserIds(supabase, daysAgo(activeDays)))
  } else if (inactiveDays !== undefined) {
    // Inactive means active at some point, but not since the cutoff.
    const cutoff = daysAgo(inactiveDays)
    keep.push(fetchActiveUserIds(supabase, undefined, cutoff))
    remove.push(fetchActiveUserIds(supabase, cutoff))
  }

  const activeFrom = dayBound('activeFrom', filters.activeFrom, 'start')
  const activeTo = dayBound('activeTo', filters.activeTo, 'end')
  if (activeFrom || activeTo) keep.push(fetchActiveUserIds(supabase, activeFrom, activeTo))

  if (filters.progress === 'none') remove.push(fetchUsersWithProgress(supabase))
  if (filters.progress === 'started') {
    keep.push(fetchUsersWithProgress(supabase))
    remove.push(fetchCompletedUserIds(supabase))
  }
  if (filters.progress === 'completed') keep.push(fetchCompletedUserIds(supabase))

  if (filters.marketingEmailOptIn || options.requireMarketingOptIn) keep.push(fetchMarketingOptInIds(supabase))
  if (filters.excludeIfReceivedTemplate) {
    remove.push(fetchUsersReceivedTemplate(supabase, filters.excludeIfReceivedTemplate))
  }
  if (filters.onlyIfReceivedTemplate) keep.push(fetchUsersReceivedTemplate(supabase, filters.onlyIfReceivedTemplate))
  if (filters.excludeBroadcastId) remove.push(fetchUsersReceivedBroadcast(supabase, filters.excludeBroadcastId))

  if (options.respectEmailOptOut) remove.push(fetchEmailOptOutIds(supabase))
  if (!options.includeSuppressed) remove.push(fetchSuppressedUserIds(supabase, loadPeople))

  return { keep, remove }
}

/* --- Public API --------------------------------------------------------- */

/**
 * The ids allowed by every filter that is not a column on `public.users`. `ids: null` means
 * no such filter applies and everyone passes. Column filters (role, level, joined date,
 * onboarding answers) are left to the caller's `users` query, or use `applyUserFilters`.
 */
export async function resolveFilteredUserIds(
  filters: AdminUserFilters,
  supabaseClient?: SupabaseClient,
  options: UserFilterOptions = {}
): Promise<{ ids: Set<string> | null; error?: string }> {
  const supabase = supabaseClient ?? createServiceRoleClient()

  let people: Promise<Array<{ id: string; email: string }>> | null = null
  const loadPeople = () =>
    (people ??= fetchAllRows<{ id: string; email: string }>((start, end) =>
      supabase.from('users').select('id, email').order('id').range(start, end)
    ))

  const { keep, remove } = buildConstraints(filters, supabase, options, loadPeople)
  const [kept, removed] = await Promise.all([Promise.all(keep), Promise.all(remove)])

  const excluded = new Set(removed.flatMap((set) => [...set]))
  const allowed = intersectAll(kept)
  if (excluded.size === 0) return { ids: allowed }
  return { ids: without(allowed ?? new Set((await loadPeople()).map((person) => person.id)), excluded) }
}

const SORT_COLUMNS: Record<NonNullable<AdminUserFilters['sort']>, string> = {
  createdAt: 'created_at',
  totalXp: 'total_xp',
  level: 'level',
  streakDays: 'current_streak',
}

/** Every matching id, in display order. */
async function matchingUserIds(
  filters: AdminUserFilters,
  supabase: SupabaseClient,
  options: UserFilterOptions
): Promise<string[]> {
  const joinedFrom = dayBound('joinedFrom', filters.joinedFrom, 'start')
  const joinedTo = dayBound('joinedTo', filters.joinedTo, 'end')
  const { ids: allowed } = await resolveFilteredUserIds(filters, supabase, options)
  if (allowed?.size === 0) return []

  const rows = await fetchAllRows<{ id: string }>((start, end) => {
    let query = supabase.from('users').select('id')
    if (allowed && allowed.size <= ID_CHUNK_SIZE) query = query.in('id', [...allowed])
    if (filters.role) query = query.eq('is_admin', filters.role === 'admin')
    if (filters.minLevel !== undefined) query = query.gte('level', filters.minLevel)
    if (joinedFrom) query = query.gte('created_at', joinedFrom)
    if (joinedTo) query = query.lte('created_at', joinedTo)
    if (filters.onboardingStatus) query = query.eq('onboarding_completed', filters.onboardingStatus === 'completed')
    if (filters.experienceLevels?.length) query = query.in('career_role', filters.experienceLevels)
    if (filters.goals?.length) query = query.in('goal', filters.goals)
    if (filters.topics?.length) query = query.overlaps('onboarding_topics', filters.topics)
    if (filters.learningPreference) query = query.eq('onboarding_preference', filters.learningPreference)
    return query
      .order(SORT_COLUMNS[filters.sort ?? 'createdAt'], { ascending: filters.sortDir === 'asc' })
      .order('id')
      .range(start, end)
  })
  const ids = rows.map((row) => String(row.id))
  return allowed ? ids.filter((id) => allowed.has(id)) : ids
}

/** One page of matching ids, plus the total. */
export async function applyUserFilters(
  filters: AdminUserFilters,
  options: UserFilterOptions & {
    page?: number
    pageSize?: number
    supabaseClient?: SupabaseClient
  } = {}
): Promise<PagedUserFilterResult> {
  const { supabaseClient, page: requestedPage = 1, pageSize: requestedSize = 25, ...filterOptions } = options
  const page = Math.max(1, requestedPage)
  const pageSize = Math.max(1, requestedSize)
  const ids = await matchingUserIds(filters, supabaseClient ?? createServiceRoleClient(), filterOptions)

  return {
    userIds: ids.slice((page - 1) * pageSize, page * pageSize),
    total: ids.length,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(ids.length / pageSize)),
  }
}

/** Every matching id. Used to fix the audience of a broadcast or an in-app notification. */
export async function queryUserIds(
  filters: AdminUserFilters,
  supabaseClient?: SupabaseClient,
  options: UserFilterOptions = {}
): Promise<UserFilterResult> {
  const userIds = await matchingUserIds(filters, supabaseClient ?? createServiceRoleClient(), options)
  return { userIds, total: userIds.length }
}

/** How many people match. Runs the same query as the send, so the preview cannot disagree with it. */
export async function countMatchingUsers(
  filters: AdminUserFilters,
  supabaseClient?: SupabaseClient,
  options: UserFilterOptions = {}
): Promise<number> {
  return (await queryUserIds(filters, supabaseClient, options)).total
}

/** The first people who match, with enough detail to recognise them. */
export async function sampleMatchingUsers(
  filters: AdminUserFilters,
  limit = 50,
  supabaseClient?: SupabaseClient,
  options: UserFilterOptions = {}
): Promise<SampledUser[]> {
  const supabase = supabaseClient ?? createServiceRoleClient()
  const ids = (await matchingUserIds(filters, supabase, options)).slice(0, limit)
  return loadUserDetails(ids, supabase)
}

async function loadUserDetails(ids: string[], supabase: SupabaseClient): Promise<SampledUser[]> {
  const chunks = await Promise.all(
    chunkIds(ids).map(async (chunk) => {
      const { data, error } = await supabase
        .from('users')
        .select('id, name, email, career_role, goal, onboarding_completed')
        .in('id', chunk)
      if (error) throw new Error(error.message)
      return data as SampledUser[]
    })
  )
  const byId = new Map(chunks.flat().map((user) => [user.id, user]))
  return ids.map((id) => byId.get(id)).filter((user): user is SampledUser => Boolean(user))
}
