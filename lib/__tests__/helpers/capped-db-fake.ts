/**
 * An in-memory database for the admin metric tests that behaves like PostgREST where the old
 * bugs hid: every read stops at 1,000 rows without an error, a column that does not exist is
 * an error (not an empty value), and a very long `.in()` list is refused because it would not
 * fit in a URL. Rows come back shuffled unless the query orders them, so an unstable paging
 * order shows up as repeated or missing rows. A person's rows can be read along with the person
 * (`users` with `table!table_user_id_fkey(...)`), and each person's list stops at 1,000 as well.
 */

export type FakeRow = Record<string, unknown>

export interface FakeDbError {
  message: string
  code?: string
}

export interface LoggedQuery {
  table: string
  /** The table read along with `table`, one list of rows per person. */
  embedded: string | null
  op: 'select' | 'insert' | 'update' | 'delete'
  columns: string
  head: boolean
  filters: Array<{ op: string; column: string; value: unknown }>
  order: string[]
  payload?: unknown
}

const ROW_CAP = 1000
/** About what fits in a request line: 36 characters and a comma per id. */
const MAX_IN_LIST = 200
/** `xp_events!xp_events_user_id_fkey!inner(xp_amount, created_at)` */
const EMBED = /(\w+)!(\w+)_user_id_fkey(!inner)?\(([^)]*)\)/

type Predicate = (row: FakeRow) => boolean

const compare = (a: unknown, b: unknown): number => {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  // Timestamps are compared as instants, whatever offset or precision they are written with.
  if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d\d-\d\d/.test(a) && /^\d{4}-\d\d-\d\d/.test(b)) {
    return Date.parse(a) - Date.parse(b)
  }
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}

const likePattern = (pattern: string, flags: string) =>
  new RegExp(
    `^${pattern
      .split('%')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
    flags
  )

class Query implements PromiseLike<{ data: unknown; error: FakeDbError | null; count: number | null }> {
  private readonly log: LoggedQuery
  private readonly predicates: Predicate[] = []
  private readonly sorts: Array<{ column: string; ascending: boolean }> = []
  private window: [number, number] = [0, ROW_CAP - 1]
  private wantsCount = false
  private single: 'single' | 'maybeSingle' | null = null

  constructor(
    private readonly db: CappedDb,
    private readonly table: string
  ) {
    this.log = { table, embedded: null, op: 'select', columns: '*', head: false, filters: [], order: [] }
  }

  select(columns = '*', options?: { count?: string; head?: boolean }) {
    this.log.columns = columns
    if (this.table === 'users') this.log.embedded = EMBED.exec(columns)?.[1] ?? null
    this.wantsCount = Boolean(options?.count)
    this.log.head = Boolean(options?.head)
    return this
  }
  insert(payload: unknown) {
    this.log.op = 'insert'
    this.log.payload = payload
    return this
  }
  update(payload: unknown) {
    this.log.op = 'update'
    this.log.payload = payload
    return this
  }
  delete() {
    this.log.op = 'delete'
    return this
  }

  private filter(op: string, column: string, value: unknown, predicate: Predicate) {
    this.log.filters.push({ op, column, value })
    this.predicates.push(predicate)
    return this
  }
  eq(column: string, value: unknown) {
    return this.filter('eq', column, value, (row) => row[column] === value)
  }
  neq(column: string, value: unknown) {
    return this.filter('neq', column, value, (row) => row[column] !== value)
  }
  gt(column: string, value: unknown) {
    return this.filter('gt', column, value, (row) => row[column] != null && compare(row[column], value) > 0)
  }
  gte(column: string, value: unknown) {
    return this.filter('gte', column, value, (row) => row[column] != null && compare(row[column], value) >= 0)
  }
  lt(column: string, value: unknown) {
    return this.filter('lt', column, value, (row) => row[column] != null && compare(row[column], value) < 0)
  }
  lte(column: string, value: unknown) {
    return this.filter('lte', column, value, (row) => row[column] != null && compare(row[column], value) <= 0)
  }
  is(column: string, value: unknown) {
    return this.filter('is', column, value, (row) => (row[column] ?? null) === value)
  }
  in(column: string, values: readonly unknown[]) {
    return this.filter('in', column, values, (row) => values.includes(row[column]))
  }
  like(column: string, pattern: string) {
    return this.filter('like', column, pattern, (row) => likePattern(pattern, '').test(String(row[column] ?? '')))
  }
  ilike(column: string, pattern: string) {
    return this.filter('ilike', column, pattern, (row) => likePattern(pattern, 'i').test(String(row[column] ?? '')))
  }
  not(column: string, op: string, value: unknown) {
    const positive: Predicate = (row) => {
      if (op === 'is') return (row[column] ?? null) === value
      if (op === 'like' || op === 'ilike') return likePattern(String(value), op === 'ilike' ? 'i' : '').test(String(row[column] ?? ''))
      return row[column] === value
    }
    return this.filter(`not.${op}`, column, value, (row) => !positive(row))
  }
  or(expression: string) {
    const parts = expression.split(',').map((part) => {
      const [column, op, ...rest] = part.split('.')
      const value = rest.join('.').replace(/^"|"$/g, '')
      return { column, op, value }
    })
    return this.filter('or', '', expression, (row) =>
      parts.some(({ column, op, value }) =>
        op === 'ilike' ? likePattern(value, 'i').test(String(row[column] ?? '')) : String(row[column]) === value
      )
    )
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: options?.ascending !== false })
    this.log.order.push(column)
    return this
  }
  limit(count: number) {
    this.window = [this.window[0], this.window[0] + Math.min(count, ROW_CAP) - 1]
    return this
  }
  range(from: number, to: number) {
    this.window = [from, Math.min(to, from + ROW_CAP - 1)]
    return this
  }
  maybeSingle() {
    this.single = 'maybeSingle'
    return this
  }

  then<A, B>(
    resolve?: ((value: { data: unknown; error: FakeDbError | null; count: number | null }) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null
  ) {
    return Promise.resolve(this.run()).then(resolve, reject)
  }

  private run() {
    this.db.queries.push(this.log)
    const fail = (error: FakeDbError) => ({ data: null, error, count: null })
    const { embedded } = this.log
    const forced = this.db.failing.get(this.table) ?? (embedded && this.db.failing.get(embedded))
    if (forced) return fail(forced)
    const all = this.db.tables[this.table]
    if (!all) return fail({ code: 'PGRST205', message: `Could not find the table 'public.${this.table}' in the schema cache` })

    if (embedded && !this.db.tables[embedded]) {
      return fail({ code: 'PGRST200', message: `Could not find a relationship between '${this.table}' and '${embedded}' in the schema cache` })
    }
    const badColumn = this.unknownColumn(all) ?? this.unknownEmbeddedColumn()
    if (badColumn) return fail({ code: '42703', message: `column ${this.table}.${badColumn} does not exist` })
    if (this.log.filters.some(({ op, value }) => op === 'in' && (value as unknown[]).length > MAX_IN_LIST)) {
      return fail({ message: 'URI Too Long' })
    }

    if (this.log.op === 'insert') {
      const rows = (Array.isArray(this.log.payload) ? this.log.payload : [this.log.payload]) as FakeRow[]
      all.push(...rows)
      return { data: rows, error: null, count: null }
    }
    const matches = this.withEmbedded(all.filter((row) => this.matches(row, null)))
    if (this.log.op === 'update') {
      for (const row of matches) Object.assign(row, this.log.payload)
      return { data: matches, error: null, count: null }
    }
    if (this.log.op === 'delete') {
      this.db.tables[this.table] = all.filter((row) => !matches.includes(row))
      return { data: matches, error: null, count: null }
    }
    if (this.log.head) return { data: null, error: null, count: matches.length }

    const page = this.sorted(matches).slice(this.window[0], this.window[1] + 1)
    const count = this.wantsCount ? matches.length : null
    if (this.single) return { data: page[0] ?? null, error: null, count }
    return { data: page, error: null, count }
  }

  /** Whether a row passes the filters on its own table, or on the embedded one when that is given. */
  private matches(row: FakeRow, embedded: string | null): boolean {
    return this.predicates.every((test, i) => {
      const isEmbedded = this.log.filters[i].column.startsWith(`${this.log.embedded}.`)
      return isEmbedded !== (embedded !== null) || test(row)
    })
  }

  private withEmbedded(people: FakeRow[]): FakeRow[] {
    const { embedded, columns } = this.log
    if (!embedded) return people
    const byPerson = new Map<unknown, FakeRow[]>()
    for (const row of this.db.tables[embedded]) {
      const named = Object.fromEntries(Object.entries(row).map(([column, value]) => [`${embedded}.${column}`, value]))
      if (row.user_id != null && this.matches(named, embedded)) byPerson.set(row.user_id, [...(byPerson.get(row.user_id) ?? []), row])
    }
    const [, , , inner] = EMBED.exec(columns)!
    return people
      .filter((person) => !inner || byPerson.has(person.id))
      .map((person) => ({ ...person, [embedded]: this.sorted(byPerson.get(person.id) ?? [], []).slice(0, ROW_CAP) }))
  }

  private unknownEmbeddedColumn(): string | null {
    const { embedded, columns, filters } = this.log
    if (!embedded || this.db.tables[embedded].length === 0) return null
    const known = new Set(this.db.tables[embedded].flatMap((row) => Object.keys(row)))
    const filtered = filters.flatMap(({ column }) => (column.startsWith(`${embedded}.`) ? [column.slice(embedded.length + 1)] : []))
    return [...EMBED.exec(columns)![4].split(',').map((column) => column.trim()), ...filtered].find((column) => !known.has(column)) ?? null
  }

  private unknownColumn(rows: FakeRow[]): string | null {
    if (rows.length === 0) return null
    const known = new Set(rows.flatMap((row) => Object.keys(row)))
    const selected = /[*(]/.test(this.log.columns) ? [] : this.log.columns.split(',').map((c) => c.trim()).filter(Boolean)
    const filtered = this.log.filters.map((f) => f.column).filter((column) => column && !column.startsWith(`${this.log.embedded}.`))
    return [...selected, ...filtered, ...this.log.order].find((column) => !known.has(column)) ?? null
  }

  private sorted(rows: FakeRow[], sorts = this.sorts): FakeRow[] {
    // Two queries never promise the same order for ties, so each run breaks them differently.
    this.db.shuffleSeed += 1
    const seed = this.db.shuffleSeed
    const tie = new Map(rows.map((row, i) => [row, (i * 7919 * seed + seed) % 104_729]))
    return [...rows].sort((a, b) => {
      for (const { column, ascending } of sorts) {
        const left = a[column] ?? null
        const right = b[column] ?? null
        if (left === right) continue
        // Postgres sorts nulls last ascending and first descending.
        if (left === null) return ascending ? 1 : -1
        if (right === null) return ascending ? -1 : 1
        const result = compare(left, right)
        if (result !== 0) return ascending ? result : -result
      }
      return (tie.get(a) ?? 0) - (tie.get(b) ?? 0)
    })
  }
}

export class CappedDb {
  readonly queries: LoggedQuery[] = []
  readonly failing = new Map<string, FakeDbError>()
  readonly rpcs = new Map<string, (args: Record<string, unknown>) => unknown>()
  readonly deletedAuthUsers: string[] = []
  authUsers: Array<{ id: string; email_confirmed_at: string | null; last_sign_in_at?: string | null }> = []
  shuffleSeed = 0

  constructor(readonly tables: Record<string, FakeRow[]>) {}

  from(table: string) {
    return new Query(this, table)
  }

  rpc(name: string, args: Record<string, unknown> = {}) {
    const handler = this.rpcs.get(name)
    const result = Promise.resolve(
      handler
        ? { data: handler(args), error: null }
        : { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${name}` } }
    )
    const chain = Object.assign(result, { order: () => chain, range: () => chain })
    return chain as typeof result & { order: () => typeof chain; range: () => typeof chain }
  }

  readonly auth = {
    admin: {
      listUsers: async ({ page = 1, perPage = 50 }: { page?: number; perPage?: number } = {}) => ({
        data: { users: this.authUsers.slice((page - 1) * perPage, page * perPage) },
        error: null,
      }),
      getUserById: async (id: string) => {
        const user = this.authUsers.find((candidate) => candidate.id === id) ?? null
        return { data: { user }, error: user ? null : { message: 'User not found' } }
      },
      deleteUser: async (id: string) => {
        this.deletedAuthUsers.push(id)
        return { data: null, error: null }
      },
    },
  }

  /** The queries that read `table`, on its own or along with its people. */
  queriesFor(table: string): LoggedQuery[] {
    return this.queries.filter((query) => query.table === table || query.embedded === table)
  }
}
