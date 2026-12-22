/**
 * Prodily Builders: the admin data layer for contributions from a public form.
 *
 * Neither the form nor the tables exist yet (see "Builders" in README.md). Until the tables do,
 * the page says Builders is not set up.
 *
 * Reads and writes public.builder_contributions and public.builder_contribution_events through
 * the service-role client: the tables must have RLS on with no policy.
 *
 * - Lists page on the server (25 per page) with status, type, date and search filters and a
 *   whitelisted sort. The search term goes through `buildIlikeOrFilter`, so it can never add
 *   a filter condition of its own.
 * - A status change goes through the `builder_contribution_set_status` RPC, which applies only
 *   when the row is still at the status the admin saw (a stale screen gets 'stale', never a
 *   lost update) and writes the history event in the same transaction.
 * - A note is an insert into the events table plus an `updated_at` bump on the contribution.
 * - Every write is audited with `logAdminActionStrict` (`builders.status_change`,
 *   `builders.note_add`). Opening a contribution is audited as `builders.view` with the
 *   non-strict logger, so a logging failure never blocks reading.
 *
 * The generated database types do not know these tables yet, so the client is narrowed to a
 * small local interface (`BuildersDb`) instead of casting at every call.
 */

import { createServiceRoleClient } from '../supabase'
import { logAdminAction, logAdminActionStrict } from './guard'
import { readCount } from './count-rows'
import { isMissingTableError } from './ops-signals'
import { normalizeModerationPaging, runCountedPage, type RangeableCountQuery } from './moderation-service'
import { buildIlikeOrFilter } from './search-filter'
import { BUILDERS_SORTS, type BuildersFilters, type BuildersSort, type BuildersStatusFilter } from './builders-display'
import {
  CONTRIBUTION_STATUSES,
  isContributionStatus,
  isContributionType,
  type BuilderContributionEventRow,
  type BuilderContributionRow,
  type ContributionStatus,
} from '../builders/contribution-schema'

// ─── Narrow client typing ──────────────────────────────────────────────────────

type QueryResult = { data: unknown; error: { code?: string; message: string } | null; count: number | null }

interface DBChain extends PromiseLike<QueryResult> {
  select(columns?: string, options?: { count?: 'exact'; head?: boolean }): DBChain
  insert(values: Record<string, unknown>): DBChain
  update(values: Record<string, unknown>): DBChain
  eq(column: string, value: unknown): DBChain
  gte(column: string, value: unknown): DBChain
  lte(column: string, value: unknown): DBChain
  or(filter: string): DBChain
  order(column: string, options?: { ascending?: boolean }): DBChain
  range(from: number, to: number): DBChain
  limit(count: number): DBChain
  maybeSingle(): PromiseLike<QueryResult>
}

type BuildersTable = 'builder_contributions' | 'builder_contribution_events'

interface SetStatusArgs {
  p_id: string
  p_expected_status: ContributionStatus
  p_to_status: ContributionStatus
  p_reason: string | null
  p_outcome_note: string | null
  p_actor_id: string
  p_actor_email: string
}

interface BuildersDb {
  from(table: BuildersTable): DBChain
  rpc(fn: 'builder_contribution_set_status', args: SetStatusArgs): PromiseLike<QueryResult>
}

function buildersDb(): BuildersDb {
  return createServiceRoleClient() as unknown as BuildersDb
}

// ─── Constants and URL params ──────────────────────────────────────────────────

export const BUILDERS_PAGE_SIZE = 25
export const BUILDERS_AUDIT_TARGET = 'builder_contribution'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** A real calendar date in YYYY-MM-DD form, else null. */
function normalizeDate(value: string | null | undefined): string | null {
  if (!value || !DATE_RE.test(value)) return null
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value
}

export interface BuildersPageParams {
  status?: string | null
  type?: string | null
  from?: string | null
  to?: string | null
  q?: string | null
  sort?: string | null
  page?: number | string | null
}

/** Reduces raw params to known values; anything unknown falls back to the default view. */
export function normalizeBuildersFilters(params: BuildersPageParams = {}): BuildersFilters {
  const status: BuildersStatusFilter =
    params.status === 'all' ? 'all' : isContributionStatus(params.status) ? params.status : 'new'
  const sort: BuildersSort =
    params.sort && (BUILDERS_SORTS as readonly string[]).includes(params.sort) ? (params.sort as BuildersSort) : 'newest'
  return {
    status,
    type: isContributionType(params.type) ? params.type : null,
    from: normalizeDate(params.from),
    to: normalizeDate(params.to),
    q: typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '',
    sort,
    page: normalizeModerationPaging(params.page, BUILDERS_PAGE_SIZE).page,
  }
}

/** The search columns: the PB reference, the title and the contributor's name and email. */
export const BUILDERS_SEARCH_COLUMNS = ['reference', 'title', 'name', 'email'] as const

const SORT_ORDER: Record<BuildersSort, { column: 'created_at' | 'updated_at'; ascending: boolean }> = {
  newest: { column: 'created_at', ascending: false },
  oldest: { column: 'created_at', ascending: true },
  updated: { column: 'updated_at', ascending: false },
}

export { BUILDERS_SORTS }
export type { BuildersFilters, BuildersSort, BuildersStatusFilter }

// ─── Reads ─────────────────────────────────────────────────────────────────────

const LIST_COLUMNS = 'id, reference, name, email, contribution_type, title, status, created_at, updated_at'

export type BuilderContributionListItem = Pick<
  BuilderContributionRow,
  'id' | 'reference' | 'name' | 'email' | 'contribution_type' | 'title' | 'status' | 'created_at' | 'updated_at'
>

export interface BuildersPage {
  items: BuilderContributionListItem[]
  total: number
  page: number
  pageSize: number
  filters: BuildersFilters
  /** False when the Builders tables do not exist in this database. */
  available: boolean
  /** True when the read failed. */
  failed: boolean
}

export async function getBuildersPage(params: BuildersPageParams = {}): Promise<BuildersPage> {
  const filters = normalizeBuildersFilters(params)
  const { page, pageSize, from, to } = normalizeModerationPaging(filters.page, BUILDERS_PAGE_SIZE)
  const order = SORT_ORDER[filters.sort]
  const db = buildersDb()

  const build = () => {
    let query = db.from('builder_contributions').select(LIST_COLUMNS, { count: 'exact' })
    if (filters.status !== 'all') query = query.eq('status', filters.status)
    if (filters.type) query = query.eq('contribution_type', filters.type)
    if (filters.from) query = query.gte('created_at', `${filters.from}T00:00:00.000Z`)
    if (filters.to) query = query.lte('created_at', `${filters.to}T23:59:59.999Z`)
    if (filters.q) query = query.or(buildIlikeOrFilter(BUILDERS_SEARCH_COLUMNS, filters.q))
    return query.order(order.column, { ascending: order.ascending }).order('id', { ascending: order.ascending })
  }

  try {
    const { rows, total } = await runCountedPage<BuilderContributionListItem>(
      () => build() as unknown as RangeableCountQuery,
      from,
      to
    )
    return { items: rows, total, page, pageSize, filters, available: true, failed: false }
  } catch (err) {
    const available = !isMissingTableError(err as QueryResult['error'])
    if (available) console.warn('[builders-service] getBuildersPage failed:', err)
    return { items: [], total: 0, page, pageSize, filters, available, failed: available }
  }
}

export interface BuildersKpis {
  total: number
  byStatus: Record<ContributionStatus, number>
  /** False when the Builders tables do not exist in this database. */
  available: boolean
  failed: boolean
}

/** Exact counts per status, plus the total. */
export async function getBuildersKpis(): Promise<BuildersKpis> {
  const db = buildersDb()
  const head = { count: 'exact', head: true } as const
  const empty = Object.fromEntries(CONTRIBUTION_STATUSES.map((s) => [s, 0])) as Record<ContributionStatus, number>
  try {
    const [totalRes, ...statusRes] = await Promise.all([
      // Not a head request: that one would not say that the table is missing.
      db.from('builder_contributions').select('id', { count: 'exact' }).limit(1),
      ...CONTRIBUTION_STATUSES.map((status) => db.from('builder_contributions').select('id', head).eq('status', status)),
    ])
    if (totalRes.error) throw totalRes.error
    const byStatus = { ...empty }
    CONTRIBUTION_STATUSES.forEach((status, i) => {
      byStatus[status] = readCount(statusRes[i], status)
    })
    return { total: readCount(totalRes, 'builder_contributions'), byStatus, available: true, failed: false }
  } catch (err) {
    const available = !isMissingTableError(err as QueryResult['error'])
    if (available) console.warn('[builders-service] getBuildersKpis failed:', err)
    return { total: 0, byStatus: empty, available, failed: available }
  }
}

export interface AdminActor {
  userId: string
  email: string
}

export type BuilderDetailResult =
  | { status: 'ok'; contribution: BuilderContributionRow; events: BuilderContributionEventRow[] }
  | { status: 'not_found' }
  | { status: 'failed' }

/**
 * One contribution and its history, oldest event first. When `viewer` is given and the row
 * exists, the read is audited as `builders.view` (best effort: a logging failure never
 * blocks the read).
 */
export async function getBuilderDetail(id: string, viewer?: AdminActor | null): Promise<BuilderDetailResult> {
  if (!isUuid(id)) return { status: 'not_found' }
  const db = buildersDb()
  try {
    const [rowRes, eventsRes] = await Promise.all([
      db.from('builder_contributions').select('*').eq('id', id).maybeSingle(),
      db
        .from('builder_contribution_events')
        .select('id, contribution_id, kind, from_status, to_status, body, actor_id, actor_email, created_at')
        .eq('contribution_id', id)
        .order('created_at', { ascending: true })
        .limit(500),
    ])
    if (rowRes.error || eventsRes.error) throw rowRes.error ?? eventsRes.error
    if (!rowRes.data) return { status: 'not_found' }
    const contribution = rowRes.data as BuilderContributionRow
    if (viewer) {
      await logAdminAction(viewer.userId, viewer.email, 'builders.view', BUILDERS_AUDIT_TARGET, id, {
        reference: contribution.reference,
      })
    }
    return {
      status: 'ok',
      contribution,
      events: (eventsRes.data ?? []) as BuilderContributionEventRow[],
    }
  } catch (err) {
    console.warn('[builders-service] getBuilderDetail failed:', err)
    return { status: 'failed' }
  }
}

async function readContribution(db: BuildersDb, id: string): Promise<BuilderContributionRow | null> {
  const res = await db.from('builder_contributions').select('*').eq('id', id).maybeSingle()
  if (res.error) throw res.error
  return (res.data as BuilderContributionRow | null) ?? null
}

// ─── Writes ────────────────────────────────────────────────────────────────────

export const SET_STATUS_RESULTS = [
  'ok',
  'not_found',
  'stale',
  'invalid_transition',
  'reason_required',
  'outcome_required',
] as const
export type SetStatusRpcResult = (typeof SET_STATUS_RESULTS)[number]

export type BuilderWriteResult =
  | { result: 'ok'; contribution: BuilderContributionRow; auditRecorded: boolean }
  | { result: Exclude<SetStatusRpcResult, 'ok'> }
  | { result: 'failed' }

export interface SetBuilderStatusInput {
  id: string
  expectedStatus: ContributionStatus
  toStatus: ContributionStatus
  reason?: string
  outcomeNote?: string
  actor: AdminActor
}

/**
 * Moves a contribution to `toStatus` through the guarded RPC and maps its result code.
 *
 * The change and its history event are one transaction in the database and the events table
 * is append-only, so a change cannot be rolled back after the fact. The strict audit runs
 * after it; when the audit row cannot be written the change stands, the failure is logged
 * loudly, and `auditRecorded: false` lets the route and the UI say so.
 */
export async function setBuilderStatus(input: SetBuilderStatusInput): Promise<BuilderWriteResult> {
  if (!isUuid(input.id)) return { result: 'not_found' }
  const db = buildersDb()
  try {
    const res = await db.rpc('builder_contribution_set_status', {
      p_id: input.id,
      p_expected_status: input.expectedStatus,
      p_to_status: input.toStatus,
      p_reason: input.reason?.trim() || null,
      p_outcome_note: input.outcomeNote?.trim() || null,
      p_actor_id: input.actor.userId,
      p_actor_email: input.actor.email,
    })
    if (res.error) throw res.error
    const code = res.data
    if (typeof code !== 'string' || !(SET_STATUS_RESULTS as readonly string[]).includes(code)) {
      throw new Error(`builder_contribution_set_status returned an unknown result: ${String(code)}`)
    }
    if (code !== 'ok') return { result: code as Exclude<SetStatusRpcResult, 'ok'> }

    const contribution = await readContribution(db, input.id)
    if (!contribution) return { result: 'not_found' }

    const auditRecorded = await logAdminActionStrict(
      input.actor.userId,
      input.actor.email,
      'builders.status_change',
      BUILDERS_AUDIT_TARGET,
      input.id,
      {
        reference: contribution.reference,
        fromStatus: input.expectedStatus,
        toStatus: input.toStatus,
        hasReason: Boolean(input.reason?.trim()),
        hasOutcomeNote: Boolean(input.outcomeNote?.trim()),
      }
    )
    if (!auditRecorded) {
      console.error('[builders-service] status change applied but the audit row was not written', {
        id: input.id,
        toStatus: input.toStatus,
      })
    }
    return { result: 'ok', contribution, auditRecorded }
  } catch (err) {
    console.warn('[builders-service] setBuilderStatus failed:', err)
    return { result: 'failed' }
  }
}

export interface AddBuilderNoteInput {
  id: string
  body: string
  actor: AdminActor
}

/** Appends an admin note to the history, then bumps the contribution's `updated_at`. */
export async function addBuilderNote(
  input: AddBuilderNoteInput
): Promise<{ result: 'ok'; contribution: BuilderContributionRow; auditRecorded: boolean } | { result: 'not_found' | 'failed' }> {
  if (!isUuid(input.id)) return { result: 'not_found' }
  const body = input.body.trim()
  if (body.length === 0) return { result: 'failed' }
  const db = buildersDb()
  try {
    const existing = await readContribution(db, input.id)
    if (!existing) return { result: 'not_found' }

    const insert = await db.from('builder_contribution_events').insert({
      contribution_id: input.id,
      kind: 'note',
      body,
      actor_id: input.actor.userId,
      actor_email: input.actor.email,
    })
    if (insert.error) throw insert.error

    const bump = await db
      .from('builder_contributions')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', input.id)
    if (bump.error) console.warn('[builders-service] note added but updated_at was not bumped:', bump.error)

    const contribution = (await readContribution(db, input.id)) ?? existing
    const auditRecorded = await logAdminActionStrict(
      input.actor.userId,
      input.actor.email,
      'builders.note_add',
      BUILDERS_AUDIT_TARGET,
      input.id,
      { reference: contribution.reference, length: body.length }
    )
    if (!auditRecorded) {
      console.error('[builders-service] note added but the audit row was not written', { id: input.id })
    }
    return { result: 'ok', contribution, auditRecorded }
  } catch (err) {
    console.warn('[builders-service] addBuilderNote failed:', err)
    return { result: 'failed' }
  }
}
