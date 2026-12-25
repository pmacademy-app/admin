/**
 * What the row of an email broadcast means.
 *
 * The learner site works on the same rows. It takes over every row that says `sending`, and the
 * last write of a batch sets a status without looking at the one it replaces. It only ever
 * reads `recipient_filters`, so what has to survive that is kept in there:
 *
 * - `cancelledAt`: cancelled, whatever the status says by now. The audience becomes an id nobody
 *   has, so a batch that starts anyway finds nobody. The real one moves to `audienceIds`.
 * - `sendingFrom`: this app is sending. The status is stored as `paused`, which the learner site
 *   leaves alone.
 * - `content`: the text of a campaign. Every write has to carry it.
 * - `repeat`: the learner site adds the next one when this one is done. Cancelling, or sending
 *   from here, drops it.
 *
 * When the learner site adds the next one of a series, it has `sourceFilters` but no `userIds`.
 */
import type { Json } from '@/types/database'
import type { CampaignContent, Repeat } from './campaign'
import type { AdminUserFilters } from './types'

export type BroadcastStatus = 'draft' | 'scheduled' | 'sending' | 'paused' | 'completed' | 'failed' | 'cancelled'

export interface FixedAudience {
  userIds: string[]
  sourceFilters: AdminUserFilters
}

interface StoredFilters extends Partial<FixedAudience> {
  cancelledAt?: string
  audienceIds?: string[]
  sendingFrom?: 'admin'
  content?: CampaignContent
  repeat?: Repeat
}

/** An empty list would mean everyone to the learner site. */
const NOBODY = '00000000-0000-0000-0000-000000000000'

const read = (filters: unknown): StoredFilters => (filters ?? {}) as StoredFilters
const toJson = (filters: StoredFilters) => filters as unknown as Json

/** The audience once it is fixed, or null while it is still a set of filters. */
export function fixedAudience(filters: unknown): FixedAudience | null {
  const { userIds, sourceFilters } = read(filters)
  return sourceFilters && Array.isArray(userIds) ? { userIds, sourceFilters } : null
}

/** The text of a campaign and how often it repeats. Neither is part of the audience. */
export function campaignOf(filters: unknown): { content: CampaignContent | null; repeat: Repeat | null } {
  const { content, repeat } = read(filters)
  return { content: content ?? null, repeat: repeat ?? null }
}

/** The filters the admin chose, without any mark. This is what may be queried and shown. */
export function chosenFilters(filters: unknown): AdminUserFilters {
  const stored = read(filters) as StoredFilters & AdminUserFilters
  if (stored.sourceFilters) return stored.sourceFilters
  const chosen: Record<string, unknown> = { ...stored }
  for (const mark of ['cancelledAt', 'audienceIds', 'sendingFrom', 'content', 'repeat']) delete chosen[mark]
  return chosen as AdminUserFilters
}

const carried = (content: CampaignContent | null) => (content ? { content } : {})

/** The people a broadcast was for before it was cancelled, or null when it only ever had filters. */
export const audienceBeforeCancel = (filters: unknown): string[] | null => {
  const { cancelledAt, audienceIds, userIds } = read(filters)
  return (cancelledAt ? audienceIds : userIds) ?? null
}

export const isSentFromHere = (filters: unknown): boolean => read(filters).sendingFrom === 'admin'

export function statusOf(row: { status: string; recipient_filters: unknown }): BroadcastStatus {
  if (read(row.recipient_filters).cancelledAt) return 'cancelled'
  if (row.status === 'paused' && isSentFromHere(row.recipient_filters)) return 'sending'
  return row.status as BroadcastStatus
}

/**
 * The columns for a broadcast this app is working on, or has just stopped working on. It never
 * writes `repeat`: once this app sends a broadcast, the series is over.
 */
export function storedProgress(status: BroadcastStatus, audience: FixedAudience, content: CampaignContent | null = null) {
  const stored = { ...audience, ...carried(content) }
  return status === 'sending'
    ? { status: 'paused', recipient_filters: toJson({ ...stored, sendingFrom: 'admin' }) }
    : { status, recipient_filters: toJson(stored) }
}

/** The columns for a cancelled broadcast. Cancelling again keeps what the first time stored. */
export function storedCancel(filters: unknown, cancelledAt: string) {
  if (read(filters).cancelledAt) return { status: 'cancelled', recipient_filters: toJson(read(filters)) }
  const audienceIds = audienceBeforeCancel(filters)
  return {
    status: 'cancelled',
    recipient_filters: toJson({
      userIds: [NOBODY],
      sourceFilters: chosenFilters(filters),
      cancelledAt,
      ...(audienceIds && { audienceIds }),
      ...carried(campaignOf(filters).content),
    }),
  }
}
