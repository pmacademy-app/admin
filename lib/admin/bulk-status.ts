/** Changing many items at once, only where each is still as the admin saw it. */
import { z } from 'zod'

import { uuidSchema } from '@/lib/admin/route-params'

export const BULK_MAX = 100

/** 1 to 100 items, one per id. `extra` is what else the admin had on screen. */
export function bulkItems<T extends z.ZodRawShape>(extra: T) {
  return z
    .array(z.object({ id: uuidSchema, expectedStatus: z.string().max(40), ...extra }).strict())
    .min(1, 'Select at least one item.')
    .max(BULK_MAX, `Select at most ${BULK_MAX} items.`)
    .transform((items) => [...new Map(items.map((item) => [(item as { id: string }).id, item])).values()])
}

export interface BulkResult {
  changed: string[]
  /** Not as the admin saw them any more, so not touched. */
  left: string[]
  failed: string[]
}

type Updated = { data: Array<{ id: string }> | null; error: unknown }

/** One update per group of items that were seen the same way. */
export async function updateInGroups<T extends { id: string }>(
  items: T[],
  keyOf: (item: T) => string,
  update: (ids: string[], seen: T) => PromiseLike<Updated>
): Promise<BulkResult> {
  const result: BulkResult = { changed: [], left: [], failed: [] }
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item])

  for (const group of groups.values()) {
    const ids = group.map((item) => item.id)
    const { data, error } = await update(ids, group[0])
    if (error) {
      console.error('[bulk-status] A group could not be saved:', error)
      result.failed.push(...ids)
      continue
    }
    const changed = new Set((data ?? []).map((row) => row.id))
    for (const id of ids) (changed.has(id) ? result.changed : result.left).push(id)
  }
  return result
}

export function bulkMessage({ changed, left, failed }: BulkResult, done = 'changed'): string {
  const were = (count: number) => (count === 1 ? 'was' : 'were')
  return [
    `${changed.length} ${done}.`,
    left.length && `${left.length} ${were(left.length)} changed by someone else and left alone.`,
    failed.length && `${failed.length} could not be saved.`,
  ]
    .filter(Boolean)
    .join(' ')
}
