interface CountResponse {
  count: number | null
  error: { message: string } | null
}

/**
 * The count in a count query's response. Throws when there is none, so that it is never
 * shown as zero.
 *
 * A missing count matters as much as an error: for a table that does not exist, a `head`
 * request comes back with neither, because the empty 404 body gives the client nothing to
 * report.
 */
export function readCount({ count, error }: CountResponse, what: string): number {
  if (error) throw new Error(`${what}: ${error.message}`)
  if (count === null) throw new Error(`${what}: the database sent no count`)
  return count
}
