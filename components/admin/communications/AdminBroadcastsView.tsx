'use client'

import * as React from 'react'
import { Plus, Send } from 'lucide-react'
import { AdminCreateBroadcastModal, formFrom } from '@/components/admin/communications/AdminCreateBroadcastModal'
import {
  BROADCAST_ROUTE,
  BroadcastSendDialog,
  readBroadcast,
  type BroadcastTarget,
} from '@/components/admin/communications/BroadcastSendDialog'
import { emailName } from '@/components/admin/communications/automation-copy'
import type { BroadcastForm } from '@/components/admin/communications/BroadcastSteps'
import { SendResultDialog } from '@/components/admin/communications/SendResultDialog'
import { broadcastStanding, emailOutcome, type SendOutcome } from '@/components/admin/communications/send-outcome'
import { bulkSendDays, isProbablySending } from '@/components/admin/communications/send-pace'
import { people } from '@/components/admin/communications/send-problem'
import {
  canContinue,
  continueLabel,
  describeLeft,
  describeUnfinished,
  type StartedMessage,
} from '@/components/admin/communications/send-state'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { apiDelete, apiPost } from '@/lib/api/client'
import { REPEAT_TEXT } from '@/lib/admin/campaign'
import type {
  BroadcastListResult,
  BroadcastRecord,
  BroadcastStatus,
  ExecuteBroadcastResult,
} from '@/lib/admin/broadcast-service'
import type { AdminTemplateListItem } from '@/lib/admin/communications-service'
import { formatDateTime, pluralize } from '@/lib/admin/format'

const DAY_MS = 24 * 60 * 60 * 1000

const STOPPABLE: readonly BroadcastStatus[] = ['scheduled', 'sending', 'paused', 'failed']
const OVER: readonly BroadcastStatus[] = ['completed', 'failed', 'cancelled']

/** What the button does that sends it, or `null` when there is nothing to send. */
function sendLabelOf(message: StartedMessage, now: number, isRepeating: boolean): string | null {
  // Sending a waiting one of a series by hand would end the series.
  if (message.status === 'scheduled' && isRepeating) return null
  if (message.status === 'draft' || message.status === 'scheduled') return 'Send now'
  // Paused here means that the email itself was paused while it was being sent.
  if (message.status === 'paused' || canContinue(message, now)) return continueLabel(message.status)
  return null
}

/** Emails of a finished broadcast can wait in the queue for a while, so stopping can still help. */
function mayStillWait({ status, completed_at, sent_count }: BroadcastRecord, now: number): boolean {
  if (status !== 'completed' || !completed_at || sent_count === 0) return false
  return now - Date.parse(completed_at) < (bulkSendDays(sent_count) + 1) * DAY_MS
}

/** The badge knows the others. */
function statusBadgeOf(broadcast: BroadcastRecord, message: StartedMessage, now: number) {
  if (message.status === 'paused') return { label: 'Stopped part way', tone: 'warning' as const }
  const { status, completed_at, sent_count } = broadcast
  // The panel cannot see each email here, so this is worded as the estimate it is.
  if (status === 'completed' && completed_at && isProbablySending(sent_count, now - Date.parse(completed_at))) {
    return { label: 'Probably still sending', tone: 'info' as const }
  }
  return describeUnfinished(message, now)
}

interface StopQuestion {
  broadcast: BroadcastRecord
  title: string
  description: string
  confirmLabel: string
  isDelete: boolean
}

function stopLabelOf({ status }: BroadcastRecord): string {
  if (status === 'draft') return 'Delete'
  if (status === 'scheduled') return 'Cancel'
  return status === 'cancelled' ? 'Cancel again' : 'Stop'
}

/** What stops, and what already went out. */
function stopQuestionFor(broadcast: BroadcastRecord): StopQuestion {
  const queued = pluralize(broadcast.sent_count, 'email')
  if (broadcast.status === 'draft') {
    return {
      broadcast,
      title: 'Delete this draft?',
      description: `“${broadcast.name}” was never sent. Deleting it cannot be undone.`,
      confirmLabel: 'Delete draft',
      isDelete: true,
    }
  }
  if (broadcast.status === 'scheduled') {
    return {
      broadcast,
      title: 'Cancel this broadcast?',
      description: `“${broadcast.name}” has not started, so nobody gets this email. A cancelled broadcast cannot be scheduled again.${
        broadcast.repeat ? ' This also ends the series.' : ''
      }`,
      confirmLabel: 'Cancel broadcast',
      isDelete: false,
    }
  }
  return {
    broadcast,
    title: 'Stop this broadcast?',
    description: `Emails that are still waiting in the queue will not go out, and nobody else is added. ${queued} ${
      broadcast.sent_count === 1 ? 'was' : 'were'
    } queued so far. Those that already went out, or are being sent at this moment, cannot be taken back.${
      !broadcast.repeat
        ? ''
        : broadcast.status === 'completed'
          ? ' The next one in the series is already scheduled: cancel that one too if it should not go out.'
          : ' It will not repeat.'
    }`,
    confirmLabel: 'Stop broadcast',
    isDelete: false,
  }
}

function whenOf(broadcast: BroadcastRecord): string {
  if (broadcast.status === 'scheduled') return `Goes out ${formatDateTime(broadcast.scheduled_at)}`
  // The end of the queueing. When the last email went out is not known here.
  if (broadcast.completed_at) return `Queued ${formatDateTime(broadcast.completed_at)}`
  if (broadcast.started_at) return `Started ${formatDateTime(broadcast.started_at)}`
  return `Created ${formatDateTime(broadcast.created_at)}`
}

/** People of a broadcast that is over, but with no count for them. Nobody knows whether they got it. */
function withoutRecord(broadcast: BroadcastRecord): number {
  const { status, started_at, total_recipients, sent_count, skipped_count, failed_count } = broadcast
  // One that was cancelled before it started reached nobody, so there is nothing to explain.
  const isOver = status === 'completed' || (status === 'cancelled' && started_at !== null)
  return isOver ? Math.max(0, (total_recipients ?? 0) - sent_count - skipped_count - failed_count) : 0
}

/** Emails put in the queue so far, with what did not make it. */
function Progress({ broadcast }: { broadcast: BroadcastRecord }) {
  const { status, sent_count, skipped_count, failed_count, total_recipients } = broadcast
  if (status === 'draft' || status === 'scheduled') return <span className="text-admin-fg-muted">Not started</span>
  const left =
    status === 'completed' || status === 'cancelled'
      ? null
      : describeLeft(total_recipients, sent_count + skipped_count + failed_count)
  const unknown = withoutRecord(broadcast)
  return (
    <div className="space-y-0.5 tabular-nums">
      <p className="text-admin-fg">
        {pluralize(sent_count, 'email')} queued{status === 'cancelled' && ' before it was stopped'}
      </p>
      {left && <p className="font-medium text-admin-warning">{left}</p>}
      {skipped_count > 0 && <p>{people(skipped_count)} left out</p>}
      {failed_count > 0 && <p className="text-admin-danger">{failed_count} failed</p>}
      {unknown > 0 && <p className="font-medium text-admin-warning">No record for {people(unknown)}</p>}
    </div>
  )
}

export interface AdminBroadcastsViewProps {
  /** `null` when the list could not be read. */
  list: BroadcastListResult | null
  templates: AdminTemplateListItem[] | null
  /** When the list was read, to tell a recent broadcast from an old one. */
  loadedAt: string
}

export function AdminBroadcastsView({ list, templates, loadedAt }: AdminBroadcastsViewProps) {
  const { toast } = useAdminToast()
  const { isPending, setPage, refresh } = useUrlParams()
  const [isCreating, setIsCreating] = React.useState(false)
  const [initial, setInitial] = React.useState<BroadcastForm>()
  /** A new number gives the next broadcast an empty form. */
  const [formKey, setFormKey] = React.useState(0)
  const [target, setTarget] = React.useState<BroadcastTarget | null>(null)
  const [question, setQuestion] = React.useState<StopQuestion | null>(null)
  /** Sends from this page that ended with people left. */
  const [cutOff, setCutOff] = React.useState<string[]>([])
  /** Cancelled, but some waiting emails could not be stopped. Cancelling again finishes it. */
  const [halfStopped, setHalfStopped] = React.useState<string[]>([])
  const [sent, setSent] = React.useState<{ target: BroadcastTarget; outcome: SendOutcome } | null>(null)

  if (!list) return <AdminErrorState title="The broadcasts could not be loaded" />

  const now = Date.parse(loadedAt)
  const startedOf = (broadcast: BroadcastRecord): StartedMessage => ({
    status: broadcast.status,
    scheduledAt: broadcast.scheduled_at,
    updatedAt: broadcast.updated_at,
    isCutOff: cutOff.includes(broadcast.id),
  })

  const startNew = (from?: BroadcastRecord) => {
    setInitial(from && formFrom(from))
    setFormKey((key) => key + 1)
    setIsCreating(true)
  }

  const targetOf = (broadcast: BroadcastRecord): BroadcastTarget => ({
    id: broadcast.id,
    name: broadcast.name,
    templateKey: broadcast.template_key,
    templateName: emailName(broadcast.template_key),
    filters: broadcast.recipient_filters,
    content: broadcast.content ?? undefined,
    repeat: broadcast.repeat,
    fixedCount: broadcast.status === 'draft' ? null : broadcast.total_recipients,
    alreadyQueued: ['draft', 'scheduled'].includes(broadcast.status) ? null : broadcast.sent_count,
    seen: {
      expectedUpdatedAt: broadcast.updated_at,
      expectedTemplateUpdatedAt: templates?.find(({ key }) => key === broadcast.template_key)?.liveUpdatedAt,
    },
  })

  const showResult = (sentTarget: BroadcastTarget, result: ExecuteBroadcastResult) => {
    if (!result.isComplete) setCutOff((ids) => [...ids, sentTarget.id])
    setSent({
      outcome: emailOutcome(result),
      target: {
        ...sentTarget,
        fixedCount: result.recipientCount,
        alreadyQueued: result.totalQueued,
        seen: undefined,
      },
    })
    refresh()
  }

  /** The answer to a send got lost: shows where the broadcast stands instead. */
  const showStanding = (broadcast: BroadcastRecord) => {
    setSent({ outcome: broadcastStanding(broadcast), target: targetOf(broadcast) })
    refresh()
  }

  const checkAgain = async () => {
    if (!sent) return
    const result = await readBroadcast(sent.target.id)
    if (result.ok) showStanding(result.data)
    else toast(result.error.message, 'error')
  }

  const continueSending = () => {
    if (sent) setTarget(sent.target)
    setSent(null)
  }

  const stop = async ({ broadcast, isDelete }: StopQuestion) => {
    const result = isDelete
      ? await apiDelete<{ message: string }>(`${BROADCAST_ROUTE}/${broadcast.id}`)
      : await apiPost<{ message: string }>(`${BROADCAST_ROUTE}/${broadcast.id}/cancel`, {})
    if (result.ok) {
      setHalfStopped((ids) => ids.filter((id) => id !== broadcast.id))
      toast(result.data.message, 'success')
      refresh()
    } else if (result.error.code === 'CANCEL_INCOMPLETE') {
      setHalfStopped((ids) => [...ids, broadcast.id])
      refresh()
    }
    return result
  }

  const isStoppable = (broadcast: BroadcastRecord) =>
    STOPPABLE.includes(broadcast.status) || mayStillWait(broadcast, now) || halfStopped.includes(broadcast.id)

  const newButton = (
    <AdminButton variant="primary" size="sm" icon={Plus} onClick={() => startNew()} disabled={!templates}>
      New broadcast
    </AdminButton>
  )

  const columns: Column<BroadcastRecord>[] = [
    {
      header: 'Broadcast',
      className: 'max-w-72',
      cell: (broadcast) => (
        <div className="min-w-0">
          <p className="font-semibold text-admin-fg [overflow-wrap:anywhere]">{broadcast.name}</p>
          <p className="text-xs text-admin-fg-muted">{emailName(broadcast.template_key)}</p>
        </div>
      ),
    },
    {
      header: 'Status',
      cell: (broadcast) => (
        <div className="space-y-1">
          <AdminStatusBadge
            status={broadcast.status}
            className="max-w-none"
            {...statusBadgeOf(broadcast, startedOf(broadcast), now)}
          />
          <p className="text-admin-fg-muted">{whenOf(broadcast)}</p>
          {broadcast.repeat && !OVER.includes(broadcast.status) && (
            <p className="text-admin-fg-muted">Repeats {REPEAT_TEXT[broadcast.repeat]}</p>
          )}
        </div>
      ),
    },
    {
      header: 'People',
      cell: (broadcast) =>
        broadcast.total_recipients ? (
          <span className="tabular-nums text-admin-fg">{people(broadcast.total_recipients)}</span>
        ) : (
          <span className="text-admin-fg-muted">
            {broadcast.status === 'scheduled' ? 'Counted when it is sent' : 'Counted when you send'}
          </span>
        ),
    },
    { header: 'Progress', cell: (broadcast) => <Progress broadcast={broadcast} /> },
    {
      header: 'Actions',
      isActions: true,
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (broadcast) => {
        const sendLabel = sendLabelOf(startedOf(broadcast), now, Boolean(broadcast.repeat))
        const canReuse = OVER.includes(broadcast.status) && Boolean(templates)
        const canStop = broadcast.status === 'draft' || isStoppable(broadcast)
        // Nothing at all, so the card on a phone drops its footer too.
        if (!sendLabel && !canStop && !canReuse) return null
        return (
          <div className="flex flex-wrap justify-end gap-2">
            {sendLabel && (
              <AdminButton size="sm" icon={Send} onClick={() => setTarget(targetOf(broadcast))}>
                {sendLabel}
              </AdminButton>
            )}
            {canReuse && (
              <AdminButton size="sm" variant="ghost" onClick={() => startNew(broadcast)}>
                Use again
              </AdminButton>
            )}
            {canStop && (
              <AdminButton size="sm" variant="ghost" onClick={() => setQuestion(stopQuestionFor(broadcast))}>
                {stopLabelOf(broadcast)}
              </AdminButton>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <AdminSection
      title="Email broadcasts"
      description="One email to many people. The learner site does the sending."
      meta={pluralize(list.total, 'broadcast')}
      actions={newButton}
    >
      {!templates && <AdminLoadWarning message="The templates could not be loaded, so a new broadcast has to wait." />}

      {list.total === 0 ? (
        <AdminEmptyState
          icon={Send}
          title="No broadcasts yet"
          description="A broadcast sends one email template to everyone who matches your filters. You see the number of people before anything goes out."
          action={newButton}
        />
      ) : (
        <AdminDataTable
          label="Email broadcasts"
          columns={columns}
          data={list.broadcasts}
          keyExtractor={(broadcast) => broadcast.id}
          loading={isPending}
        />
      )}
      {list.totalPages > 1 && (
        <AdminPagination
          currentPage={list.page}
          totalPages={list.totalPages}
          pageSize={list.pageSize}
          totalItems={list.total}
          onPageChange={setPage}
          busy={isPending}
        />
      )}

      <AdminCreateBroadcastModal
        key={formKey}
        open={isCreating}
        onClose={() => setIsCreating(false)}
        templates={templates ?? []}
        initial={initial}
        onSent={showResult}
        onMoved={showStanding}
        onUnsure={(message) => toast(message, 'error')}
        onSaved={(message) => {
          toast(message, 'success')
          refresh()
        }}
        onContentChanged={refresh}
      />
      <BroadcastSendDialog
        target={target}
        onClose={() => setTarget(null)}
        onSent={showResult}
        onMoved={showStanding}
        onUnsure={(message) => toast(message, 'error')}
        onContentChanged={(message) => {
          toast(message, 'error')
          refresh()
        }}
      />
      <AdminConfirmDialog
        open={question !== null}
        onOpenChange={(open) => !open && setQuestion(null)}
        title={question?.title ?? ''}
        description={question?.description}
        confirmLabel={question?.confirmLabel}
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={async () => question && stop(question)}
      />
      <SendResultDialog
        outcome={sent && sent.outcome}
        onClose={() => setSent(null)}
        onContinue={continueSending}
        onCheckAgain={checkAgain}
      />
    </AdminSection>
  )
}
