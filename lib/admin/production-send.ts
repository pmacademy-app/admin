/**
 * One real email to one learner.
 *
 * This app checks the request, queues the email and asks the learner site to send it. The same
 * email to the same person within ten minutes finds the first one, whoever sent it.
 */
import { RouteError } from '@/lib/api/with-route'
import { renderEmailTemplate } from '@/emails'
import { enqueueNotificationItem, type EnqueueRefusal } from '@/lib/notifications/queue/processor'
import { createServiceRoleClient } from '@/lib/supabase'
import { CAMPAIGN_TEMPLATE } from './campaign'
import { actionPrefix, EARLIER_ROWS, isRepeat, nextActionKey } from './action-key'
import type { RecordAudit } from './comms-route'
import { emailQueueNotice, runEmailQueue } from './cron-trigger'
import {
  acceptCustomVariables,
  assertEmailSwitchedOn,
  assertSendableTemplate,
  assertVariablesComplete,
  derivedVariables,
  getTemplateRequirements,
} from './template-gate'

export interface ProductionSendInput {
  targetUserId: string
  templateKey: string
  customVariables?: Record<string, string | number | boolean>
  /** Stable for one click. A new one asks for the email again, also within ten minutes. */
  idempotencyKey?: string
}

export interface ProductionSendResult {
  queueId: string
  /** The status of the queue row. */
  status: string
  delivery: 'sent' | 'queued'
  /** True when an identical request had already queued this email. */
  alreadyQueued: boolean
  message: string
}

interface Recipient {
  email: string
  name: string
}

interface QueueRow {
  id: string
  status: string
  error_message: string | null
  skipped_reason: string | null
}

const QUEUE_COLUMNS = 'id, status, error_message, skipped_reason'

const learnerSiteUrl = () => process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || 'https://prodily.app'

/** What to say when a queue row will not be sent. */
const STOPPED: Record<string, string> = {
  skipped: 'The learner site did not send this email because of its settings or the settings of this person.',
  suppressed: 'This email was not sent: the address is blocked, or it unsubscribed or bounced.',
  failed: 'The email service refused this email. Open the queue to see why and try again.',
  dead_letter: 'This email failed too many times. Open the queue to see why and try again.',
}

const REFUSALS: Partial<Record<EnqueueRefusal, { status: number; code: string; message: string }>> = {
  switched_off: { status: 409, code: 'EMAIL_SWITCHED_OFF', message: 'Not sent: email sending is switched off.' },
  paused: { status: 409, code: 'EMAIL_PAUSED', message: 'Not sent: all learner email is paused.' },
  suppressed: {
    status: 409,
    code: 'RECIPIENT_SUPPRESSED',
    message: 'Not sent: this address is blocked, or it unsubscribed or bounced.',
  },
  opted_out: { status: 409, code: 'RECIPIENT_OPTED_OUT', message: 'Not sent: this person turned these emails off.' },
  check_failed: {
    status: 503,
    code: 'CHECK_FAILED',
    message: 'Not sent: the email settings of this person could not be checked. Try again in a minute.',
  },
}

async function loadRecipient(userId: string): Promise<Recipient> {
  const supabase = createServiceRoleClient()
  const { data: user, error } = await supabase.from('users').select('email, name').eq('id', userId).maybeSingle()
  if (error) throw new Error(`The learner account could not be read: ${error.message}`)

  let email = user?.email ?? ''
  let name = user?.name ?? ''
  if (!email) {
    // The profile row is written after sign-up, so a brand new account may only exist in auth.
    const { data } = await supabase.auth.admin.getUserById(userId)
    email = data?.user?.email ?? ''
    name ||= (data?.user?.user_metadata as { full_name?: string } | undefined)?.full_name ?? ''
  }
  if (!email) throw new RouteError(404, 'NOT_FOUND', 'Target user account not found. Refresh the list.')
  return { email, name: name || email.split('@')[0] || 'Learner' }
}

async function createSignInLink(email: string, appUrl: string): Promise<string> {
  const { data, error } = await createServiceRoleClient().auth.admin.generateLink({
    type: 'magiclink',
    email,
    options: { redirectTo: `${appUrl}/verified` },
  })
  const link = data?.properties?.action_link
  if (link) return link
  console.error('[production-send] Sign-in link not created:', error?.message)
  throw new RouteError(503, 'LINK_NOT_CREATED', 'Not sent: the verification link could not be created. Try again in a minute.')
}

async function readQueueRow(column: 'id' | 'idempotency_key', value: string): Promise<QueueRow | null> {
  const { data, error } = await createServiceRoleClient()
    .from('email_queue')
    .select(QUEUE_COLUMNS)
    .eq(column, value)
    .maybeSingle()
  if (error) throw new Error(`The email queue could not be read: ${error.message}`)
  return data
}

/** The email this request would repeat, or the key to queue a new one under. */
async function findRepeat(input: ProductionSendInput): Promise<{ earlier: QueueRow | null; idempotencyKey: string }> {
  const { targetUserId, templateKey, customVariables = {} } = input
  const prefix = actionPrefix('admin-prod', [targetUserId, templateKey, Object.entries(customVariables).sort()])
  if (input.idempotencyKey) {
    const idempotencyKey = `${prefix}${input.idempotencyKey}`
    return { earlier: await readQueueRow('idempotency_key', idempotencyKey), idempotencyKey }
  }
  const { data, error } = await createServiceRoleClient()
    .from('email_queue')
    .select(`${QUEUE_COLUMNS}, created_at`)
    .like('idempotency_key', `${prefix}%`)
    .order('created_at', { ascending: false })
    .order('id')
    .limit(EARLIER_ROWS)
  if (error) throw new Error(`The email queue could not be read: ${error.message}`)
  // One that was refused or failed never reached the person, so it does not count.
  const earlier = data.find((row) => isRepeat(row.created_at) && !STOPPED[row.status]) ?? null
  return { earlier, idempotencyKey: nextActionKey(prefix, data[0]) }
}

/** Everything the email shows. Values set on the server always win over the ones in the request. */
async function buildVariables(input: ProductionSendInput, recipient: Recipient): Promise<Record<string, unknown>> {
  const { templateKey } = input
  if (templateKey === CAMPAIGN_TEMPLATE) {
    throw new RouteError(409, 'TEMPLATE_NOT_SENDABLE', 'A campaign is written and sent as a broadcast.')
  }
  const requirements = await getTemplateRequirements(templateKey)
  if (!requirements) throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Pick another one.')
  const appUrl = learnerSiteUrl()
  const custom = acceptCustomVariables(requirements, input.customVariables ?? {}, appUrl)
  const variables: Record<string, unknown> = {
    ...custom,
    ...derivedVariables(templateKey, appUrl, custom),
    userName: recipient.name,
    email: recipient.email,
    appUrl,
  }
  if (templateKey === 'auth.verify_email') {
    variables.verificationUrl = await createSignInLink(recipient.email, appUrl)
  }
  // The learner site adds the unsubscribe link itself, so a missing token is not a gap.
  const required = requirements.required.filter((name) => name !== 'unsubscribeToken')
  assertVariablesComplete({ ...requirements, required }, variables)
  return variables
}

async function queueEmail(
  input: ProductionSendInput,
  recipient: Recipient,
  idempotencyKey: string,
  recordAudit: RecordAudit
): Promise<{ row: QueueRow; alreadyQueued: boolean }> {
  const templateVariables = await buildVariables(input, recipient)
  try {
    await renderEmailTemplate(input.templateKey, templateVariables)
  } catch (err) {
    console.error('[production-send] Template does not render:', { templateKey: input.templateKey, err })
    throw new RouteError(409, 'TEMPLATE_BROKEN', 'Not sent: this template could not be built. Open its preview to find the problem.')
  }
  await recordAudit({ templateKey: input.templateKey, recipientEmail: recipient.email })

  const result = await enqueueNotificationItem({
    userId: input.targetUserId,
    toEmail: recipient.email,
    toName: recipient.name,
    channel: 'email',
    templateKey: input.templateKey,
    templateVariables,
    eventType: 'admin.manual_trigger',
    category: 'learning',
    priorityLevel: 'high',
    idempotencyKey,
    skipQueueRun: true,
  })
  if (result.queueId) {
    const row = { id: result.queueId, status: 'pending', error_message: null, skipped_reason: null }
    return { row, alreadyQueued: false }
  }
  const existing = result.duplicate ? await readQueueRow('idempotency_key', idempotencyKey) : null
  if (existing) return { row: existing, alreadyQueued: true }

  const refusal = result.refusal && REFUSALS[result.refusal]
  if (!refusal) throw new Error(`The email could not be queued: ${result.reason ?? 'unknown reason'}`)
  throw new RouteError(refusal.status, refusal.code, refusal.message)
}

export async function sendProductionEmail(
  input: ProductionSendInput,
  recordAudit: RecordAudit
): Promise<ProductionSendResult> {
  assertSendableTemplate(input.templateKey)
  const recipient = await loadRecipient(input.targetUserId)
  await assertEmailSwitchedOn(input.templateKey)

  // Looked up before anything is prepared: a second sign-in link would break the first one.
  const { earlier, idempotencyKey } = await findRepeat(input)
  const { row: queued, alreadyQueued } = earlier
    ? { row: earlier, alreadyQueued: true }
    : await queueEmail(input, recipient, idempotencyKey, recordAudit)

  const isWaiting = queued.status === 'pending' || queued.status === 'retrying'
  const run = isWaiting ? await runEmailQueue() : null
  // From here on the email exists, so a failed read is "queued", never an error to retry.
  const row = isWaiting ? await readQueueRow('id', queued.id).catch(() => null) : queued
  const status = row?.status ?? queued.status

  if (STOPPED[status]) {
    throw new RouteError(409, 'NOT_DELIVERED', STOPPED[status], {
      queueId: queued.id,
      status,
      detail: row?.error_message ?? row?.skipped_reason ?? null,
    })
  }
  const outcome = { queueId: queued.id, status, alreadyQueued }
  if (status === 'delivered') {
    return {
      ...outcome,
      delivery: 'sent',
      message: alreadyQueued
        ? `This email was already sent to ${recipient.email} a few minutes ago. It was not sent again.`
        : `Email sent to ${recipient.email}.`,
    }
  }
  const intro = alreadyQueued ? `This email to ${recipient.email} was already queued.` : `Email to ${recipient.email} queued.`
  const next =
    status === 'retrying'
      ? 'The first try did not work. It is tried again automatically.'
      : run
        ? emailQueueNotice(run)
        : 'It is being sent now.'
  return { ...outcome, delivery: 'queued', message: `${intro} ${next}` }
}
