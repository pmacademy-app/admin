import { RouteError } from '@/lib/api/with-route'

const isSameMoment = (a: string | null, b: string | null): boolean =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b))

/**
 * Refuses when something was edited after the admin looked at it. `seen` is the time their screen
 * got from the API, null for something never edited. Without it there is nothing to compare.
 */
export function assertUnchanged(
  field: 'updatedAt' | 'templateUpdatedAt',
  current: string | null,
  seen: string | null | undefined,
  message: string
): void {
  if (seen === undefined || isSameMoment(current, seen)) return
  throw new RouteError(409, 'CONTENT_CHANGED', message, { [field]: current })
}
