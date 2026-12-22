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
 */
import type { Json } from '@/types/database'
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

/** The columns for a broadcast this app is working on, or has just stopped working on. */
export function storedProgress(status: BroadcastStatus, audience: FixedAudience) {
  return status === 'sending'
    ? { status: 'paused', recipient_filters: toJson({ ...audience, sendingFrom: 'admin' }) }
    : { status, recipient_filters: toJson(audience) }
}

/** The columns for a cancelled broadcast. Cancelling again keeps what the first time stored. */
export function storedCancel(filters: unknown, cancelledAt: string) {
  if (read(filters).cancelledAt) return { status: 'cancelled', recipient_filters: toJson(read(filters)) }
  const audienceIds = audienceBeforeCancel(filters)
  return {
    status: 'cancelled',
    recipient_filters: toJson({
      userIds: [NOBODY],
      sourceFilters: fixedAudience(filters)?.sourceFilters ?? ((filters ?? {}) as AdminUserFilters),
      cancelledAt,
      ...(audienceIds && { audienceIds }),
    }),
  }
}
