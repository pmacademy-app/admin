import { runCountedPage, type RangeableCountQuery } from './counted-page'

export interface NumberedPage<R> {
  rows: R[]
  total: number
  /** The page the rows are from. */
  page: number
  pageSize: number
  totalPages: number
}

const toPageNumber = (page: number) => (Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1)

/**
 * One page of a counted list, by page number. A page past the end gives the last page: a list
 * gets shorter while someone looks at page 9, for example after "Retry all failed". Throws when
 * the list cannot be read.
 */
export async function readNumberedPage<R>(
  build: () => RangeableCountQuery,
  page: number,
  pageSize: number
): Promise<NumberedPage<R>> {
  const read = async (number: number): Promise<NumberedPage<R>> => {
    const from = (number - 1) * pageSize
    const { rows, total } = await runCountedPage<R>(build, from, from + pageSize - 1)
    return { rows, total, page: number, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
  }
  const asked = await read(toPageNumber(page))
  return asked.page > asked.totalPages ? read(asked.totalPages) : asked
}
