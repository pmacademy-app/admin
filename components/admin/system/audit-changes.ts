import { SETTING_LABELS } from '@/components/admin/settings/setting-labels'
import { EMPTY_VALUE, formatDateTime, formatNumber, humanizeKey } from '@/lib/admin/format'

export interface AuditChange {
  field: string
  before: string
  after: string
}

/** How the older audit rows name the two sides of a change: `[before, after, what changed]`. */
const NAMED_PAIRS: ReadonlyArray<[string, string, string]> = [
  ['fromStatus', 'toStatus', 'Status'],
  ['previousStatus', 'status', 'Status'],
  ['previousStatus', 'newStatus', 'Status'],
  ['before', 'after', 'Value'],
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** `retryDelay` and `target_role` as words. A setting goes by the name on its form. */
const fieldLabel = (key: string) =>
  SETTING_LABELS[key] ??
  humanizeKey(key.replace(/([a-z\d])([A-Z])/g, (_, end: string, start: string) => `${end} ${start.toLowerCase()}`))

/** One stored value in words. An item in a list goes by its label when it has one. */
export function auditValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return EMPTY_VALUE
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return formatNumber(value)
  if (typeof value === 'string') return ISO_TIME.test(value) ? formatDateTime(value) : value
  if (Array.isArray(value)) return value.map(auditValue).join(', ') || EMPTY_VALUE
  if (!isRecord(value)) return String(value)
  if (typeof value.label === 'string') return value.label
  return Object.entries(value)
    .map(([key, part]) => `${fieldLabel(key)}: ${auditValue(part)}`)
    .join('; ')
}

function change(field: string, before: unknown, after: unknown): AuditChange {
  const words = { field, before: auditValue(before), after: auditValue(after) }
  // The part that changed is not in the words, so show everything.
  if (words.before === words.after) return { field, before: JSON.stringify(before), after: JSON.stringify(after) }
  return words
}

/**
 * What an audit row says about a change, split from the rest of what it recorded. A row with
 * only one side of a change keeps that value under `facts`: the other side was never stored.
 */
export function readAuditDetails(details: Record<string, unknown> | null | undefined): {
  changes: AuditChange[]
  facts: Array<{ label: string; value: string }>
} {
  const rest = { ...details }
  const changes: AuditChange[] = []

  if (isRecord(rest.changes)) {
    for (const [key, pair] of Object.entries(rest.changes)) {
      if (isRecord(pair) && 'from' in pair && 'to' in pair) changes.push(change(fieldLabel(key), pair.from, pair.to))
    }
    if (changes.length > 0) delete rest.changes
  }

  if (isRecord(rest.before) && isRecord(rest.after)) {
    const { before, after } = rest
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
        changes.push(change(fieldLabel(key), before[key], after[key]))
      }
    }
    delete rest.before
    delete rest.after
  }

  for (const [before, after, field] of NAMED_PAIRS) {
    if (before in rest && after in rest) {
      changes.push(change(field, rest[before], rest[after]))
      delete rest[before]
      delete rest[after]
    }
  }

  return {
    changes,
    facts: Object.entries(rest).map(([key, value]) => ({ label: fieldLabel(key), value: auditValue(value) })),
  }
}
