/**
 * One page of a list together with its exact total. Kept free of other services so every
 * admin list can use it.
 */

type PageQueryResult = {
  data: unknown
  error: { code?: string; message?: string } | null
  count: number | null
}

/** A PostgREST select that was built with `{ count: 'exact' }` and can still take a range. */
export interface RangeableCountQuery {
  range(from: number, to: number): PromiseLike<PageQueryResult>
}

/** An Error, so a caller that records it keeps the reason, with the database's code on it. */
const toError = ({ code, message }: { code?: string; message?: string }) =>
  Object.assign(new Error(message || 'the page could not be read'), { code })

/**
 * Runs one page of a counted query. A page past the end makes PostgREST answer 416
 * (PGRST103) instead of an empty page, so that case re-reads the first row only to learn
 * the total and returns no items. Any other error is thrown for the caller to degrade.
 */
export async function runCountedPage<R>(
  build: () => RangeableCountQuery,
  from: number,
  to: number
): Promise<{ rows: R[]; total: number }> {
  const res = await build().range(from, to)
  if (res.error) {
    if (res.error.code !== 'PGRST103') throw toError(res.error)
    const head = await build().range(0, 0)
    if (head.error) throw toError(head.error)
    return { rows: [], total: head.count ?? 0 }
  }
  return { rows: (res.data || []) as R[], total: res.count ?? 0 }
}
