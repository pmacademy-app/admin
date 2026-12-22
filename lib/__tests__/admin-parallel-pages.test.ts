import { describe, expect, it } from 'vitest'

import { fetchAllRowsInParallel } from '@/lib/admin/parallel-pages'

interface Row {
  id: number
}

const rowsFrom = (first: number, count: number): Row[] => Array.from({ length: count }, (_, i) => ({ id: first + i }))
const ids = (rows: Row[]) => rows.map((row) => row.id)
const keyOf = (row: Row) => String(row.id)

/**
 * A table read in id order, 1,000 rows at most per request. `onRequest` runs before a request is
 * answered, so a test can change the table between two pages.
 */
function tableOf(rows: Row[], onRequest: (request: number, table: Row[]) => void = () => {}) {
  const requests: Array<{ from: number; to: number; counted: boolean }> = []
  let open = 0
  let mostOpen = 0
  const read = async (from: number, to: number, options?: { count: 'exact' }) => {
    requests.push({ from, to, counted: options?.count === 'exact' })
    const request = requests.length
    open += 1
    mostOpen = Math.max(mostOpen, open)
    await new Promise((resolve) => setTimeout(resolve, 1))
    onRequest(request, rows)
    open -= 1
    const sorted = [...rows].sort((a, b) => a.id - b.id)
    return { data: sorted.slice(from, Math.min(to + 1, from + 1000)), error: null, count: options ? rows.length : null }
  }
  return { read, requests, mostOpen: () => mostOpen }
}

describe('fetchAllRowsInParallel', () => {
  it('asks once when everything fits on the first page', async () => {
    const table = tableOf(rowsFrom(1, 999))
    expect(await fetchAllRowsInParallel(table.read, keyOf)).toHaveLength(999)
    expect(table.requests).toEqual([{ from: 0, to: 999, counted: true }])
  })

  it.each([0, 1000, 1001, 1999, 2000, 12_345])('returns %i rows, each once and in order', async (count) => {
    const table = tableOf(rowsFrom(1, count))
    expect(ids(await fetchAllRowsInParallel(table.read, keyOf))).toEqual(ids(rowsFrom(1, count)))
  })

  it('reads at most six pages at the same time and counts only once', async () => {
    const table = tableOf(rowsFrom(1, 20_000))
    await fetchAllRowsInParallel(table.read, keyOf)
    expect(table.mostOpen()).toBe(6)
    expect(table.requests.filter((request) => request.counted)).toHaveLength(1)
  })

  it('uses a smaller page when asked', async () => {
    const table = tableOf(rowsFrom(1, 1_200))
    expect(ids(await fetchAllRowsInParallel(table.read, keyOf, 500))).toEqual(ids(rowsFrom(1, 1_200)))
    expect(table.requests[0]).toEqual({ from: 0, to: 499, counted: true })
  })

  it('includes rows added at the end while it reads', async () => {
    const table = tableOf(rowsFrom(1, 2_500), (request, rows) => {
      if (request === 2) rows.push(...rowsFrom(2_501, 1_700))
    })
    expect(ids(await fetchAllRowsInParallel(table.read, keyOf))).toEqual(ids(rowsFrom(1, 4_200)))
  })

  it.each([1, 2, 3, 4, 5])('loses and repeats nothing when rows land in front of request %i', async (at) => {
    const existing = rowsFrom(1, 4_800)
    const table = tableOf([...existing], (request, rows) => {
      if (request === at) rows.push(...rowsFrom(-6, 3))
    })
    const found = ids(await fetchAllRowsInParallel(table.read, keyOf))
    expect(new Set(found).size).toBe(found.length)
    expect(found.filter((id) => id > 0)).toEqual(ids(existing))
  })

  it('loses nothing that stayed when a row is removed between two pages', async () => {
    const table = tableOf(rowsFrom(1, 4_800), (request, rows) => {
      if (request === 3) rows.splice(0, 1)
    })
    const found = ids(await fetchAllRowsInParallel(table.read, keyOf))
    expect(new Set(found).size).toBe(found.length)
    expect(found.filter((id) => id > 1)).toEqual(ids(rowsFrom(2, 4_799)))
  })

  it('throws when a page fails, and stops asking for more', async () => {
    const table = tableOf(rowsFrom(1, 50_000))
    const read: typeof table.read = async (from, to, options) => {
      const page = await table.read(from, to, options)
      return from > 0 ? { data: [], error: { message: 'timeout' } as never, count: null } : page
    }
    await expect(fetchAllRowsInParallel(read, keyOf)).rejects.toThrow('timeout')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(table.requests.length).toBeLessThan(10)
  })

  it('throws when the first page is full and the database sent no count', async () => {
    const table = tableOf(rowsFrom(1, 3_000))
    const read: typeof table.read = async (from, to) => table.read(from, to)
    await expect(fetchAllRowsInParallel(read, keyOf)).rejects.toThrow('no count')
  })
})
