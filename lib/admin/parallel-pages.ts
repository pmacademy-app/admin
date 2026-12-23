import { fetchAllRows, POSTGREST_PAGE_SIZE, type PageResult } from '@/lib/db/pagination'

import { readCount } from './count-rows'

const READS_AT_ONCE = 6

export interface CountedPage<T> extends PageResult<T> {
  count: number | null
}

/** Reads rows `from` to `to`. `options` goes to `.select()`; only the first page asks for the count. */
export type BuildCountedPage<T> = (from: number, to: number, options?: { count: 'exact' }) => PromiseLike<CountedPage<T>>

/** Runs `work` for every item, at most `limit` at a time. After a failure nothing new is started. */
export async function mapInParallel<A, B>(items: readonly A[], work: (item: A) => Promise<B>, limit = READS_AT_ONCE): Promise<B[]> {
  const results = new Array<B>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      try {
        results[index] = await work(items[index])
      } catch (err) {
        next = items.length
        throw err
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/** Puts overlapping pages together. Null when two neighbours do not share their edge row. */
function joinPages<T>(pages: T[][], keyOf: (row: T) => string): T[] | null {
  const rows = [...pages[0]]
  for (const page of pages.slice(1)) {
    if (page.length === 0 || keyOf(page[0]) !== keyOf(rows[rows.length - 1])) return null
    for (const row of page.slice(1)) rows.push(row)
  }
  return rows
}

/**
 * `fetchAllRows` for reads of many pages: the first page also brings the exact count, and the
 * rest are read about six at a time. The query needs a stable order on a unique key, as for
 * `fetchAllRows`, and `keyOf` names that key.
 *
 * Rows can be added or removed while the pages are on their way, which moves the rows behind
 * them to another page. So every page starts with the last row of the page before it. When both
 * have the same row there, nothing was lost or repeated between them. Otherwise everything is
 * read again one page after another, where an added row can only repeat a row, and repeats are
 * dropped.
 *
 * Throws on a failed page.
 */
export async function fetchAllRowsInParallel<T>(
  buildPage: BuildCountedPage<T>,
  keyOf: (row: T) => string,
  pageSize: number = POSTGREST_PAGE_SIZE
): Promise<T[]> {
  const readPage = async (start: number, options?: { count: 'exact' }) => {
    const page = await buildPage(start, start + pageSize - 1, options)
    if (page.error) throw new Error(page.error.message)
    return { rows: page.data ?? [], count: page.count }
  }

  const first = await readPage(0, { count: 'exact' })
  if (first.rows.length < pageSize) return first.rows

  const total = readCount({ count: first.count, error: null }, 'paged read')
  const step = pageSize - 1
  const starts: number[] = []
  for (let start = step; start + 1 < total; start += step) starts.push(start)
  const pages = [first.rows, ...(await mapInParallel(starts, async (start) => (await readPage(start)).rows))]
  // A full last page means that rows were added at the end after they were counted.
  while (pages[pages.length - 1].length === pageSize) pages.push((await readPage(pages.length * step)).rows)

  const joined = joinPages(pages, keyOf)
  if (joined) return joined
  const inOrder = await fetchAllRows<T>((from, to) => buildPage(from, to))
  return [...new Map(inOrder.map((row) => [keyOf(row), row])).values()]
}
