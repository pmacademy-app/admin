/** Changing the status and the notes of a message in the contact inbox. */
import { updateInGroups, type BulkResult } from '@/lib/admin/bulk-status'
import { RouteError } from '@/lib/api/with-route'
import { createServiceRoleClient } from '@/lib/supabase'

/** From migration 20260810000002. The table has no check of its own, so this is the only one. */
export const CONTACT_STATUS_VALUES = ['new', 'in_progress', 'replied', 'archived'] as const
export type ContactStatusValue = (typeof CONTACT_STATUS_VALUES)[number]

export interface ContactChange {
  status?: ContactStatusValue
  notes?: string
  /** What the admin had on screen. The table has no time of the last change to compare instead. */
  seenStatus?: ContactStatusValue
  seenNotes?: string
}

interface StoredMessage {
  status: string
  admin_notes: string | null
}

/** Filters go into the address of the request, where notes of a few thousand letters do not fit. */
const MAX_FILTER_LENGTH = 2_000

/** What the inbox shows for a stored status: one it does not know counts as new. */
const shownStatus = (status: string): ContactStatusValue =>
  CONTACT_STATUS_VALUES.find((known) => known === status) ?? 'new'

async function readMessage(id: string): Promise<StoredMessage> {
  const { data, error } = await createServiceRoleClient()
    .from('contact_messages')
    .select('status, admin_notes')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`The message could not be read: ${error.message}`)
  if (!data) throw new RouteError(404, 'NOT_FOUND', 'This message no longer exists. Refresh the list.')
  return data
}

function changedBySomeoneElse(what: 'status' | 'notes', stored: StoredMessage): RouteError {
  return new RouteError(
    409,
    'CONTENT_CHANGED',
    what === 'status'
      ? 'Someone else already changed the status of this message. Check it, then decide again.'
      : 'Someone else changed the notes of this message. Your text is still here. Compare both, then save again.',
    { current: { status: shownStatus(stored.status), adminNotes: stored.admin_notes ?? '' } }
  )
}

/** True when saving would replace something the admin did not see. The same change twice is fine. */
const isOutdated = (stored: string, seen: string | undefined, wanted: string | undefined) =>
  wanted !== undefined && seen !== undefined && stored !== seen && stored !== wanted

/** Saves only what is given, and refuses when that part is no longer what the admin had on screen. */
export async function updateContactMessage(id: string, change: ContactChange): Promise<void> {
  const { status, notes, seenStatus, seenNotes } = change
  const stored = await readMessage(id)
  if (isOutdated(shownStatus(stored.status), seenStatus, status)) throw changedBySomeoneElse('status', stored)
  if (isOutdated(stored.admin_notes ?? '', seenNotes, notes)) throw changedBySomeoneElse('notes', stored)

  let query = createServiceRoleClient()
    .from('contact_messages')
    .update({ ...(status && { status }), ...(notes !== undefined && { admin_notes: notes }) })
    .eq('id', id)
  // Someone can save between the read above and this. Then no row matches.
  if (status !== undefined && seenStatus !== undefined) query = query.eq('status', stored.status)
  if (notes !== undefined && seenNotes !== undefined) {
    if (stored.admin_notes === null) query = query.is('admin_notes', null)
    else if (encodeURIComponent(stored.admin_notes).length <= MAX_FILTER_LENGTH) {
      query = query.eq('admin_notes', stored.admin_notes)
    }
  }
  const { data, error } = await query.select('id').maybeSingle()
  if (error) throw new Error(`The message could not be saved: ${error.message}`)
  if (!data) throw changedBySomeoneElse(status === undefined ? 'notes' : 'status', await readMessage(id))
}

/**
 * One status for many messages. A message the inbox would no longer show with the status the
 * admin saw is left alone. Notes are not touched.
 */
export async function updateContactStatuses(
  status: ContactStatusValue,
  items: Array<{ id: string; expectedStatus: string }>
): Promise<BulkResult> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('contact_messages')
    .select('id, status')
    .in(
      'id',
      items.map((item) => item.id)
    )
  if (error) throw new Error(`The messages could not be read: ${error.message}`)
  const stored = new Map((data ?? []).map((row) => [row.id, row.status]))

  // Grouped by the stored status, which can differ from the shown one for an old value.
  const seen = items.flatMap(({ id, expectedStatus }) => {
    const now = stored.get(id)
    return now !== undefined && shownStatus(now) === expectedStatus ? [{ id, now }] : []
  })
  const result = await updateInGroups(
    seen,
    (item) => item.now,
    (ids, { now }) => supabase.from('contact_messages').update({ status }).in('id', ids).eq('status', now).select('id')
  )
  const skipped = items.filter((item) => !seen.some(({ id }) => id === item.id)).map((item) => item.id)
  return { ...result, left: [...result.left, ...skipped] }
}
