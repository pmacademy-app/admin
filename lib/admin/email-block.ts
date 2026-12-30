/**
 * Addresses the owner never wants to email again. They go on the same list as bounces, which the
 * learner site checks again right before every send, so emails that are waiting stop too. Sign-in
 * emails skip that list, or a blocked learner could never get back into their account.
 */
import { RouteError } from '@/lib/api/with-route'
import { createServiceRoleClient } from '@/lib/supabase'
import type { RecordAudit } from './comms-route'
import { pluralize } from './format'
import { FAILED_EMAIL_STATUSES } from './ops-signals'
import { chunkIds } from './user-filter-query'

/** Blocks the owner may take back. A bounce, a complaint and an unsubscribe stay. */
const CAN_UNBLOCK = ['admin_blocked', 'invalid_address']

/** Emails a learner is locked out without. One that waits for its next try still goes out. */
const SIGN_IN_KEYS = '(auth.verify_email,auth.password_reset,auth.email_change_verify,auth.reauthentication)'

const failure = (what: string, error: { message: string }) => new Error(`${what}: ${error.message}`)
const now = () => new Date().toISOString()

/** Blocks the addresses of these emails, and takes their failed emails out of the failed list. */
export async function blockAddresses(ids: string[], recordAudit: RecordAudit): Promise<{ blocked: number; message: string }> {
  const db = createServiceRoleClient()
  const { data, error } = await db.from('email_queue').select('to_email').in('id', ids)
  if (error) throw failure('The emails could not be read', error)

  const stored = [...new Set(data.map((row) => row.to_email))]
  const addresses = [...new Set(stored.map((address) => address.trim().toLowerCase()))]
  if (addresses.length === 0) {
    throw new RouteError(404, 'NOT_FOUND', 'These emails are no longer in the queue. Refresh the list.')
  }
  await recordAudit({ addresses })

  const { error: blockError } = await db.from('email_suppressions').upsert(
    addresses.map((email) => ({ email, reason: 'admin_blocked', suppressed_at: now() })),
    // An address that is on the list already keeps its reason.
    { onConflict: 'email', ignoreDuplicates: true }
  )
  if (blockError) throw failure('The addresses could not be blocked', blockError)

  for (const chunk of chunkIds(stored)) {
    const suppress = () =>
      db
        .from('email_queue')
        .update({ status: 'suppressed', skipped_reason: 'email_suppressed', updated_at: now() })
        .in('to_email', chunk)
    const [failed, retrying] = await Promise.all([
      suppress().in('status', [...FAILED_EMAIL_STATUSES]),
      suppress().eq('status', 'retrying').not('template_key', 'in', SIGN_IN_KEYS),
    ])
    const queueError = failed.error ?? retrying.error
    if (queueError) throw failure('The addresses are blocked, but their failed emails could not be updated', queueError)
  }
  const who = addresses.length === 1 ? addresses[0] : pluralize(addresses.length, 'address', 'addresses')
  return { blocked: addresses.length, message: `Nothing is sent to ${who} from now on, except sign-in emails.` }
}

/** Takes back a block made here, or made because the email service called the address invalid. */
export async function unblockAddress(id: string, recordAudit: RecordAudit): Promise<{ message: string }> {
  const db = createServiceRoleClient()
  const { data: email, error } = await db.from('email_queue').select('to_email').eq('id', id).maybeSingle()
  if (error) throw failure('The email could not be read', error)
  if (!email) throw new RouteError(404, 'NOT_FOUND', 'This email is no longer in the queue. Refresh the list.')

  const address = email.to_email.trim().toLowerCase()
  const { data: block, error: blockError } = await db
    .from('email_suppressions')
    .select('reason')
    .eq('email', address)
    .maybeSingle()
  if (blockError) throw failure('The block could not be read', blockError)
  if (!block) return { message: `${address} is not blocked. You can retry the email.` }
  if (!CAN_UNBLOCK.includes(block.reason)) {
    throw new RouteError(
      409,
      'BLOCK_STAYS',
      block.reason === 'user_unsubscribe'
        ? 'This person unsubscribed. Only they can turn email back on, in their settings.'
        : 'This address bounced or marked an email as spam, so it stays blocked.'
    )
  }
  await recordAudit({ address, reason: block.reason })
  const { error: deleteError } = await db
    .from('email_suppressions')
    .delete()
    .eq('email', address)
    .in('reason', CAN_UNBLOCK)
  if (deleteError) throw failure('The address could not be unblocked', deleteError)
  return { message: `${address} can get email again. Retry the email if you still want to send it.` }
}
