import { POSTGREST_PAGE_SIZE } from '@/lib/db/pagination'

import { fetchAllRowsInParallel, mapInParallel, type CountedPage } from './parallel-pages'

/**
 * The tables that grow with every lesson, question and point. `key` is unique among one
 * person's rows, and among the rows without a person where there can be any.
 */
const PERSON_TABLES = {
  xp_events: { key: 'id', personOptional: true },
  quiz_attempts: { key: 'id', personOptional: true },
  user_lesson_progress: { key: 'lesson_id', personOptional: false },
} as const

type PersonTable = keyof typeof PERSON_TABLES

/** The query builder with names that are only known at run time, which its generated types cannot follow. */
interface RowQuery extends PromiseLike<CountedPage<Record<string, unknown>>> {
  eq: (column: string, value: unknown) => RowQuery
  gte: (column: string, value: unknown) => RowQuery
  lte: (column: string, value: unknown) => RowQuery
  in: (column: string, values: readonly unknown[]) => RowQuery
  is: (column: string, value: null) => RowQuery
  order: (column: string) => RowQuery
  range: (from: number, to: number) => RowQuery
}
type RowClient = { from: (table: string) => { select: (columns: string, options?: { count: 'exact' }) => RowQuery } }

interface PersonRowsQuery<Table extends PersonTable = PersonTable> {
  table: Table
  columns: string[]
  /** Adds the filters. `column` turns a column of `table` into the name to filter on. */
  where?: (query: RowQuery, column: (name: string) => string) => RowQuery
}

/** Keeps one response around a megabyte: an active learner has some forty rows in a table. */
const PEOPLE_PER_PAGE = 500

/**
 * Every matching row of a table, read person by person instead of row by row: a page holds 500
 * people with all their rows, where a page of the table itself holds 1,000 rows. Thirty pages of
 * XP become two.
 *
 * The row limit also applies to each person's list, without an error. A list that long is read
 * again in pages. Rows without a person belong to no list and are read separately. The order of
 * the result means nothing.
 *
 * Throws on a failed read.
 */
export function fetchRowsByPerson<T extends object>(
  supabase: unknown,
  query: PersonRowsQuery<'user_lesson_progress'>
): Promise<Array<T & { user_id: string }>>
export function fetchRowsByPerson<T extends object>(supabase: unknown, query: PersonRowsQuery): Promise<Array<T & { user_id: string | null }>>
export async function fetchRowsByPerson<T extends object>(
  supabase: unknown,
  { table, columns, where = (query) => query }: PersonRowsQuery
): Promise<Array<T & { user_id: string | null }>> {
  const client = supabase as RowClient
  const { key, personOptional } = PERSON_TABLES[table]

  const people = fetchAllRowsInParallel(
    (from, to, options) =>
      where(
        client.from('users').select(`id, ${table}!${table}_user_id_fkey!inner(${columns.join(', ')})`, options),
        (name) => `${table}.${name}`
      )
        .order('id')
        .range(from, to),
    (person) => String(person.id),
    PEOPLE_PER_PAGE
  )

  const readDirectly = async (personId: string | null) => {
    const rows = await fetchAllRowsInParallel(
      (from, to, options) => {
        const query = where(client.from(table).select([...new Set([key, ...columns])].join(', '), options), (name) => name)
        return (personId === null ? query.is('user_id', null) : query.eq('user_id', personId)).order(key).range(from, to)
      },
      (row) => String(row[key])
    )
    return rows.map((row) => ({ ...(row as T), user_id: personId }))
  }

  const [listed, withoutPerson] = await Promise.all([people, personOptional ? readDirectly(null) : []])
  const perPerson = await mapInParallel(listed, async (person) => {
    const personId = String(person.id)
    const rows = person[table] as T[]
    return rows.length < POSTGREST_PAGE_SIZE ? rows.map((row) => ({ ...row, user_id: personId })) : readDirectly(personId)
  })
  return [...perPerson.flat(), ...withoutPerson]
}
