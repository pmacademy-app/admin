/**
 * In-memory database for the communications tests. It keeps the PostgREST behaviour the old
 * code got wrong: a read stops at 1,000 rows without an error, a long `.in()` list does not fit
 * in a URL, a query that is never awaited never runs, unique indexes refuse a second row, and a
 * counted page that starts past the end is an error instead of an empty page.
 */
export type Row = Record<string, unknown>
export type DbError = { message: string; code?: string }
type Op = 'select' | 'insert' | 'update' | 'upsert' | 'delete'

const ROW_CAP = 1000
const MAX_IN_LIST = 200
const MAX_FILTER = 8_000

let nextId = 0
/** A valid, predictable UUID, in insertion order. */
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const like = (pattern: string, flags = '') =>
  new RegExp(`^${pattern.split('%').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, flags)

const compare = (a: unknown, b: unknown) =>
  a === b ? 0 : a == null ? 1 : b == null ? -1 : (a as string) < (b as string) ? -1 : 1

class Query implements PromiseLike<{ data: unknown; error: DbError | null; count: number | null }> {
  private op: Op = 'select'
  private payload: unknown
  private readonly tests: Array<(row: Row) => boolean> = []
  private readonly sorts: Array<{ column: string; ascending: boolean }> = []
  private from = 0
  private to = ROW_CAP - 1
  private wantsCount = false
  private head = false
  private returning = false
  private one: 'single' | 'maybeSingle' | null = null
  private onConflict = 'id'
  private keepsExisting = false
  private longList = false

  constructor(private readonly db: CommsDb, private readonly table: string) {}

  select(...[, options]: [columns?: string, options?: { count?: string; head?: boolean }]) {
    if (this.op !== 'select') this.returning = true
    this.wantsCount ||= Boolean(options?.count)
    this.head = Boolean(options?.head)
    return this
  }
  private write(op: Op, payload: unknown, options?: { count?: string }) {
    this.op = op
    this.payload = payload
    this.wantsCount = Boolean(options?.count)
    return this
  }
  insert(payload: unknown) { return this.write('insert', payload) }
  update(payload: unknown, options?: { count?: string }) { return this.write('update', payload, options) }
  upsert(payload: unknown, options?: { onConflict?: string; count?: string; ignoreDuplicates?: boolean }) {
    this.keepsExisting = Boolean(options?.ignoreDuplicates)
    this.onConflict = options?.onConflict ?? this.db.primaryKeys[this.table] ?? 'id'
    return this.write('upsert', payload, options)
  }
  delete(options?: { count?: string }) { return this.write('delete', null, options) }

  private where(test: (row: Row) => boolean) { this.tests.push(test); return this }
  eq(c: string, v: unknown) {
    if (encodeURIComponent(String(v)).length > MAX_FILTER) this.longList = true
    return this.where((r) => r[c] === v)
  }
  neq(c: string, v: unknown) { return this.where((r) => r[c] !== v) }
  gt(c: string, v: unknown) { return this.where((r) => r[c] != null && compare(r[c], v) > 0) }
  gte(c: string, v: unknown) { return this.where((r) => r[c] != null && compare(r[c], v) >= 0) }
  lt(c: string, v: unknown) { return this.where((r) => r[c] != null && compare(r[c], v) < 0) }
  lte(c: string, v: unknown) { return this.where((r) => r[c] != null && compare(r[c], v) <= 0) }
  /** Only `not(column, 'in', '(a,b)')`. */
  not(c: string, _op: 'in', list: string) {
    const values = list.slice(1, -1).split(',')
    return this.where((r) => !values.includes(String(r[c])))
  }
  is(c: string, v: unknown) { return this.where((r) => (r[c] ?? null) === v) }
  in(c: string, values: readonly unknown[]) {
    if (values.length > MAX_IN_LIST) this.longList = true
    return this.where((r) => values.includes(r[c]))
  }
  like(c: string, pattern: string) { return this.where((r) => like(pattern).test(String(r[c] ?? ''))) }
  ilike(c: string, pattern: string) { return this.where((r) => like(pattern, 'i').test(String(r[c] ?? ''))) }
  overlaps(c: string, values: readonly unknown[]) {
    return this.where((r) => Array.isArray(r[c]) && (r[c] as unknown[]).some((v) => values.includes(v)))
  }
  /** Supports `column.eq.value`, `column.lte.value` and `column.is.null`, joined by commas. */
  or(expression: string) {
    const parts = expression.split(',').map((part) => {
      const [column, op, ...rest] = part.split('.')
      return { column, op, value: rest.join('.') }
    })
    return this.where((r) =>
      parts.some(({ column, op, value }) => {
        if (op === 'is') return (r[column] ?? null) === null
        if (op === 'lte') return r[column] != null && String(r[column]) <= value
        return String(r[column]) === value
      })
    )
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: options?.ascending !== false })
    return this
  }
  limit(n: number) { this.to = this.from + Math.min(n, ROW_CAP) - 1; return this }
  range(from: number, to: number) { this.from = from; this.to = Math.min(to, from + ROW_CAP - 1); return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybeSingle'; return this }

  then<A, B>(
    resolve?: ((v: { data: unknown; error: DbError | null; count: number | null }) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null
  ) {
    return Promise.resolve().then(() => this.run()).then(resolve, reject)
  }

  private run() {
    const { db, table } = this
    db.log.push({ table, op: this.op, payload: this.payload })
    db.beforeQuery?.({ table, op: this.op, payload: this.payload })
    const fail = (error: DbError) => ({ data: null, error, count: null })
    const forced = db.failures.get(`${table}:${this.op}`) ?? db.failures.get(table)
    if (forced) return fail(forced)
    if (this.longList) return fail({ message: 'URI too long' })
    const rows = (db.tables[table] ??= [])

    if (this.op === 'insert' || this.op === 'upsert') {
      const saved: Row[] = []
      for (const raw of (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[]) {
        const existing = this.op === 'upsert' ? rows.find((r) => r[this.onConflict] === raw[this.onConflict]) : undefined
        if (existing && this.keepsExisting) continue
        if (existing) {
          saved.push(Object.assign(existing, raw))
          continue
        }
        const now = new Date().toISOString()
        const row: Row = { id: uuid(900_000 + ++nextId), created_at: now, updated_at: now, ...raw }
        for (const key of db.uniqueKeys[table] ?? []) {
          const clash = key.every((c) => row[c] != null) && rows.some((r) => key.every((c) => r[c] === row[c]))
          if (clash) return fail({ code: '23505', message: 'duplicate key value violates unique constraint' })
        }
        rows.push(row)
        saved.push(row)
      }
      return this.answer(saved, saved.length)
    }

    const matches = rows.filter((r) => this.tests.every((test) => test(r)))
    if (this.op === 'update') {
      for (const row of matches) Object.assign(row, this.payload)
      return this.answer(matches, matches.length)
    }
    if (this.op === 'delete') {
      db.tables[table] = rows.filter((r) => !matches.includes(r))
      return this.answer(matches, matches.length)
    }
    const sorted = [...matches].sort((a, b) => {
      for (const { column, ascending } of this.sorts) {
        const result = compare(a[column], b[column])
        if (result !== 0) return ascending ? result : -result
      }
      return 0
    })
    if (this.wantsCount && this.from > matches.length) {
      return fail({ code: 'PGRST103', message: 'Requested range not satisfiable' })
    }
    this.returning = true
    return this.answer(this.head ? [] : sorted.slice(this.from, this.to + 1), matches.length)
  }

  private answer(rows: Row[], total: number) {
    const count = this.wantsCount ? total : null
    if (!this.returning) return { data: null, error: null, count }
    const data = rows.slice(0, ROW_CAP).map((r) => ({ ...r }))
    if (this.one === 'single' && data.length !== 1) {
      return { data: null, error: { code: 'PGRST116', message: 'expected one row' }, count }
    }
    if (this.one) return { data: data[0] ?? null, error: null, count }
    return { data: this.head ? null : data, error: null, count }
  }
}

export class CommsDb {
  readonly failures = new Map<string, DbError>()
  readonly log: Array<{ table: string; op: Op; payload: unknown }> = []
  beforeQuery?: (query: { table: string; op: Op; payload: unknown }) => void
  authUsers: Array<{ id: string; email?: string; email_confirmed_at: string | null }> = []
  authFails = false
  readonly primaryKeys: Record<string, string> = { system_settings: 'key' }
  readonly uniqueKeys: Record<string, string[][]> = {
    email_queue: [['idempotency_key'], ['broadcast_id', 'user_id']],
    in_app_broadcasts: [['idempotency_key']],
    in_app_notifications: [['user_id', 'idempotency_key']],
    notification_templates: [['template_key']],
    notification_template_versions: [['template_id', 'version']],
  }

  constructor(readonly tables: Record<string, Row[]> = {}) {}

  from(table: string) { return new Query(this, table) }

  /** `fail('users')` fails every query on a table, `fail('users', 'update')` only that kind. */
  fail(table: string, op?: Op, error: DbError = { message: `${table} is unavailable` }) {
    this.failures.set(op ? `${table}:${op}` : table, error)
  }

  readonly auth = {
    admin: {
      listUsers: async ({ page, perPage }: { page: number; perPage: number }) =>
        this.authFails
          ? { data: { users: [] }, error: { message: 'auth is unavailable' } }
          : { data: { users: this.authUsers.slice((page - 1) * perPage, page * perPage) }, error: null },
      getUserById: async (id: string) => ({ data: { user: this.authUsers.find((user) => user.id === id) ?? null }, error: null }),
      generateLink: async ({ email, type }: { email: string; type: string }) => ({
        data: { properties: { action_link: `https://learner.test/verify?type=${type}&email=${email}` } },
        error: null,
      }),
    },
  }
}
