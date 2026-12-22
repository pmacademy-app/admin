import { createServiceRoleClient, type Json } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/db/pagination'
import { readIgnoredFingerprints } from './monitoring-ignore-service'
import { ATTENTION_WINDOW_DAYS, attentionSinceIso, rowNeedsAttention } from './ops-signals'
import { logAdminRouteFailure } from './route-failure'
import type { AdminAlertSummary, AdminErrorGroup, AdminErrorGroupResult, AdminOldAlertCount } from './types'

/**
 * `system_errors` seen as error groups: every row that shares a fingerprint is one problem.
 *
 * The Errors tab, the Alerts tab and every status change go through here, so they agree on
 * what a group is, what state it is in and which rows a change touches. The logger in both
 * apps already folds repeats into one row, but each app keeps its own copy of that code and
 * old rows predate it, so a problem can still have many rows.
 */

export const ERROR_SEVERITIES = ['critical', 'error', 'warning'] as const
export const ERROR_STATUSES = ['new', 'acknowledged', 'resolved'] as const
/** Fingerprints are md5 hex today; a little wider so a future hash still fits. */
export const FINGERPRINT_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export type ErrorStatusKey = (typeof ERROR_STATUSES)[number]

type ServiceClient = ReturnType<typeof createServiceRoleClient>

const DAY_MS = 86_400_000
/** Fingerprints per update. Each is 32 characters in the request URL. */
const UPDATE_CHUNK = 100
/** Rows written at the same time when each one needs its own update. */
const PARALLEL_UPDATES = 10

/** The rows a status change applies to. Rows already in the target state are left alone. */
const CHANGES_FROM: Record<ErrorStatusKey, ErrorStatusKey[]> = {
  acknowledged: ['new'],
  resolved: ['new', 'acknowledged'],
  new: ['acknowledged', 'resolved'],
}

interface ErrorRow {
  id: string
  fingerprint: string
  severity: string
  category: string
  operation: string
  message: string
  next_action?: string | null
  status: string
  timestamp: string
  updated_at: string | null
  first_seen_at: string | null
  occurrence_count: number | null
  app: string | null
  release: string | null
  regression: string | null
}

export interface ErrorGroupFilters {
  severity?: string
  category?: string
  /** `open` is new plus acknowledged. */
  status?: ErrorStatusKey | 'open'
  app?: string
  release?: string
  q?: string
  showIgnored?: boolean
  /** Only what the sidebar badge counts. */
  needsAttention?: boolean
  page?: number
  pageSize?: number
  /** Numbers of days to count old open groups for. Counts every group and filters nothing. */
  countOlderThanDays?: number[]
}

const ROW_COLUMNS =
  'id, fingerprint, severity, category, operation, message, next_action, status, timestamp, updated_at, first_seen_at, occurrence_count, app:details->>app, release:details->>release, regression:details->>regression'

/** Every row, newest first. Throws when a page cannot be read. */
function readErrorRows(supabase: ServiceClient): Promise<ErrorRow[]> {
  return fetchAllRows<ErrorRow>(
    (from, to) =>
      supabase
        .from('system_errors')
        .select(ROW_COLUMNS)
        .order('timestamp', { ascending: false })
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: ErrorRow[] | null; error: { message: string } | null }>
  )
}

const lastSeenOf = (row: ErrorRow) => row.updated_at || row.timestamp
const isBefore = (a: string, b: string) => Date.parse(a) < Date.parse(b)

/**
 * Folds rows into groups, most recently seen first. Rows must arrive newest first: the
 * newest one supplies the message, severity, app, release and regression flag.
 *
 * A group is in the state of its most open row. A group with one `new` row is `new`, which
 * is also how the attention count reads it (see ops-signals.ts).
 */
function groupErrorRows(rows: readonly ErrorRow[], ignored: ReadonlySet<string>): AdminErrorGroup[] {
  const since = attentionSinceIso()
  const groups = new Map<string, AdminErrorGroup>()
  for (const row of rows) {
    const occurrences = Math.max(1, Number(row.occurrence_count) || 1)
    const firstSeen = row.first_seen_at || row.timestamp
    const lastSeen = lastSeenOf(row)
    const needsAttention = rowNeedsAttention(row, since, ignored)
    const group = groups.get(row.fingerprint)
    if (!group) {
      groups.set(row.fingerprint, {
        fingerprint: row.fingerprint,
        severity: row.severity as AdminErrorGroup['severity'],
        category: row.category,
        operation: row.operation,
        message: row.message,
        nextAction: row.next_action ?? null,
        status: row.status as AdminErrorGroup['status'],
        firstSeen,
        lastSeen,
        occurrences,
        rows: 1,
        latestId: row.id,
        needsAttention,
        app: row.app ?? null,
        release: row.release ?? null,
        regression: row.regression === 'true',
        ignored: ignored.has(row.fingerprint),
      })
      continue
    }
    group.rows += 1
    group.occurrences += occurrences
    if (isBefore(firstSeen, group.firstSeen)) group.firstSeen = firstSeen
    if (isBefore(group.lastSeen, lastSeen)) group.lastSeen = lastSeen
    if (needsAttention) group.needsAttention = true
    if (ERROR_STATUSES.indexOf(row.status as ErrorStatusKey) < ERROR_STATUSES.indexOf(group.status)) {
      group.status = row.status as AdminErrorGroup['status']
    }
  }
  return Array.from(groups.values()).sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen))
}

/** Case-insensitive match on the text an operator can see. */
function matchesSearch(group: AdminErrorGroup, term: string): boolean {
  const needle = term.trim().toLowerCase()
  return [group.message, group.operation, group.category, group.fingerprint].some((text) =>
    text.toLowerCase().includes(needle)
  )
}

const matchesStatus = (group: AdminErrorGroup, status: ErrorGroupFilters['status']): boolean =>
  !status || (status === 'open' ? group.status !== 'resolved' : group.status === status)

/** Counts of groups that are not on the ignore list, whatever filters the page has applied. */
function summarizeGroups(groups: readonly AdminErrorGroup[]): AdminAlertSummary {
  const summary: AdminAlertSummary = {
    needsAttention: 0,
    attentionWindowDays: ATTENTION_WINDOW_DAYS,
    open: { total: 0, critical: 0, error: 0, warning: 0 },
    new: 0,
    acknowledged: 0,
  }
  for (const group of groups) {
    if (group.ignored || group.status === 'resolved') continue
    summary.open.total += 1
    summary.open[group.severity] += 1
    summary[group.status] += 1
    if (group.needsAttention) summary.needsAttention += 1
  }
  return summary
}

const daysAgoIso = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString()

/** Open groups that nothing has added to since the cutoff, ignored ones included. */
const openNotSeenSince = (groups: readonly AdminErrorGroup[], cutoffIso: string): AdminErrorGroup[] =>
  groups.filter((group) => group.status !== 'resolved' && isBefore(group.lastSeen, cutoffIso))

function countOldGroups(groups: readonly AdminErrorGroup[], days: number): AdminOldAlertCount {
  const old = openNotSeenSince(groups, daysAgoIso(days))
  return { days, groups: old.length, ignored: old.filter((group) => group.ignored).length }
}

/** The ignore list, or an empty one marked unavailable: hiding nothing beats hiding the list. */
async function readIgnoreList(supabase: ServiceClient): Promise<{ available: boolean; fingerprints: Set<string> }> {
  try {
    return { available: true, fingerprints: new Set(await readIgnoredFingerprints(supabase)) }
  } catch (error) {
    await logAdminRouteFailure({
      operation: 'admin.system.ignore_list_read',
      summary: 'Monitoring ignore list could not be read',
      error,
    })
    return { available: false, fingerprints: new Set() }
  }
}

/**
 * One page of groups plus the counts for all of them. Throws when the rows cannot be read:
 * an empty list would say that nothing is wrong.
 *
 * The table is read once and filtered here. It stays small (repeats fold into one row and
 * the cleanup job removes old ones), and the counts need every row anyway.
 */
export async function listErrorGroups(filters: ErrorGroupFilters): Promise<AdminErrorGroupResult> {
  const supabase = createServiceRoleClient()
  const [rows, ignoreList] = await Promise.all([readErrorRows(supabase), readIgnoreList(supabase)])

  const wanted = rows.filter(
    (row) =>
      (!filters.severity || row.severity === filters.severity) &&
      (!filters.category || row.category === filters.category) &&
      (!filters.app || row.app === filters.app) &&
      (!filters.release || row.release === filters.release)
  )
  const matching = groupErrorRows(wanted, ignoreList.fingerprints).filter(
    (group) =>
      matchesStatus(group, filters.status) &&
      (!filters.needsAttention || group.needsAttention) &&
      (!filters.q || matchesSearch(group, filters.q))
  )
  const visible = filters.showIgnored ? matching : matching.filter((group) => !group.ignored)
  const everyGroup = groupErrorRows(rows, ignoreList.fingerprints)

  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25))
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize))
  // Closing the last alerts of the last page leaves the caller one page too far.
  const page = Math.min(totalPages, Math.max(1, filters.page ?? 1))
  return {
    groups: visible.slice((page - 1) * pageSize, page * pageSize),
    total: visible.length,
    page,
    pageSize,
    totalPages,
    ignoredHidden: matching.length - visible.length,
    summary: summarizeGroups(everyGroup),
    ...(filters.countOlderThanDays && {
      olderThan: filters.countOlderThanDays.map((days) => countOldGroups(everyGroup, days)),
    }),
    ...(ignoreList.available ? {} : { ignoreListUnavailable: true }),
  }
}

export type StatusChangeTarget = { fingerprints: string[] } | { id: string } | { olderThanDays: number }

export interface StatusChangeResult {
  /** Groups the request pointed at. 0 means nothing in the database matched it. */
  matchedGroups: number
  /** Groups with at least one row that changed. A repeat of the same request changes 0. */
  changedGroups: number
  changedRows: number
}

const chunk = <T,>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

async function staleFingerprints(supabase: ServiceClient, cutoffIso: string): Promise<string[]> {
  const groups = groupErrorRows(await readErrorRows(supabase), new Set())
  return openNotSeenSince(groups, cutoffIso).map((group) => group.fingerprint)
}

async function existingFingerprints(
  supabase: ServiceClient,
  column: 'id' | 'fingerprint',
  values: string[]
): Promise<string[]> {
  const rows = await fetchAllRows<{ fingerprint: string }>(
    (from, to) =>
      supabase
        .from('system_errors')
        .select('id, fingerprint')
        .in(column, values)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{
        data: Array<{ fingerprint: string }> | null
        error: { message: string } | null
      }>
  )
  return Array.from(new Set(rows.map((row) => row.fingerprint)))
}

interface ChangedRow {
  id: string
  fingerprint: string
  timestamp: string
}

/**
 * Notes the time of an acknowledgement in `details` of each group's newest row, the one the
 * logger reads: it keeps a repeat quiet for a fixed time from then (see countsOnLatest in
 * lib/monitoring/logger.ts). Never throws. The status has already changed, and without the note
 * the logger measures from the first occurrence, so the error only comes back sooner.
 */
async function noteAcknowledgement(supabase: ServiceClient, changed: readonly ChangedRow[]): Promise<void> {
  const newest = new Map<string, ChangedRow>()
  for (const row of changed) {
    const known = newest.get(row.fingerprint)
    if (!known || isBefore(known.timestamp, row.timestamp)) newest.set(row.fingerprint, row)
  }
  if (newest.size === 0) return
  const acknowledgedAt = new Date().toISOString()
  try {
    const { data, error } = await supabase
      .from('system_errors')
      .select('id, details')
      .in('id', Array.from(newest.values(), (row) => row.id))
    if (error) throw new Error(error.message)
    for (const rows of chunk(data as Array<{ id: string; details: Record<string, Json> | null }>, PARALLEL_UPDATES)) {
      const results = await Promise.all(
        rows.map(({ id, details }) =>
          supabase.from('system_errors').update({ details: { ...details, acknowledgedAt } }).eq('id', id)
        )
      )
      const refused = results.find((result) => result.error)?.error
      if (refused) throw new Error(refused.message)
    }
  } catch (error) {
    await logAdminRouteFailure({
      operation: 'admin.system.note_acknowledgement',
      summary: 'The time an error was acknowledged could not be saved, so it may come back early',
      error,
    })
  }
}

/**
 * Moves whole groups to `status`. Throws when the database refuses, so a caller never
 * reports a change that did not happen.
 *
 * `updated_at` is deliberately left alone: it is the last time the error was seen, which
 * drives the dedup window and every "last seen", and closing an error is not seeing it.
 */
export async function setErrorGroupStatus(
  target: StatusChangeTarget,
  status: ErrorStatusKey
): Promise<StatusChangeResult> {
  const supabase = createServiceRoleClient()
  const cutoffIso = 'olderThanDays' in target ? daysAgoIso(target.olderThanDays) : null
  const fingerprints = cutoffIso
    ? await staleFingerprints(supabase, cutoffIso)
    : 'id' in target
      ? await existingFingerprints(supabase, 'id', [target.id])
      : await existingFingerprints(supabase, 'fingerprint', (target as { fingerprints: string[] }).fingerprints)

  const changed: ChangedRow[] = []
  for (const batch of chunk(fingerprints, UPDATE_CHUNK)) {
    let query = supabase
      .from('system_errors')
      .update({ status })
      .in('fingerprint', batch)
      .in('status', CHANGES_FROM[status])
    // An error that came back since the list was read is no longer stale.
    if (cutoffIso) query = query.lt('updated_at', cutoffIso)
    const { data, error } = await query.select('id, fingerprint, timestamp')
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as unknown as ChangedRow[]
    if (status === 'acknowledged') await noteAcknowledgement(supabase, rows)
    changed.push(...rows)
  }
  return {
    matchedGroups: fingerprints.length,
    changedGroups: new Set(changed.map((row) => row.fingerprint)).size,
    changedRows: changed.length,
  }
}
