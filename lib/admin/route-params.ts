import { z } from 'zod'
import { RouteError } from '@/lib/api/with-route'

/**
 * Shared pieces for validating what an admin route receives.
 *
 * Ids are checked for the shape Postgres accepts, not for an RFC version digit, so every id
 * the database can hold passes. Without the check a malformed id reached the query and came
 * back as a 500 ("invalid input syntax for type uuid").
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const uuidSchema = z.string().regex(UUID_PATTERN, 'That id is not valid.')

/** Reads one dynamic segment that must be an id, or answers 400. */
export function requireUuidParam(value: unknown): string {
  const parsed = uuidSchema.safeParse(value)
  if (!parsed.success) throw new RouteError(400, 'VALIDATION', 'That id is not valid.')
  return parsed.data
}

/** A list filter: missing, empty and `all` mean no filter, anything else must match. */
export const listFilter = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' || value === 'all' ? undefined : value), schema.optional())

/** `page` and `pageSize`. A value that makes no sense falls back rather than failing the list. */
export const pageQuery = {
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25),
}
