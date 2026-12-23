'use client'

import * as React from 'react'
import { Bell, Plus, Send } from 'lucide-react'
import { AdminCreateInAppNotificationModal } from '@/components/admin/communications/AdminCreateInAppNotificationModal'
import { AdminEditInAppNotificationModal } from '@/components/admin/communications/AdminEditInAppNotificationModal'
import {
  NOTE_ROUTE,
  NoteSendDialog,
  readNote,
  type SendableNote,
} from '@/components/admin/communications/NoteSendDialog'
import { inAppOutcome, noteStanding, type SendOutcome } from '@/components/admin/communications/send-outcome'
import { people } from '@/components/admin/communications/send-problem'
import {
  canContinue,
  continueLabel,
  describeLeft,
  describeUnfinished,
  type StartedMessage,
} from '@/components/admin/communications/send-state'
import { SendResultDialog } from '@/components/admin/communications/SendResultDialog'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminTone } from '@/components/admin/ui/tones'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { apiDelete, apiPost } from '@/lib/api/client'
import type {
  ExecuteInAppResult,
  InAppAudienceType,
  InAppBroadcastItem,
  InAppBroadcastListResult,
  InAppBroadcastStatus,
} from '@/lib/admin/in-app-manager-service'
import { formatDateTime, pluralize } from '@/lib/admin/format'

const STATUSES: Record<InAppBroadcastStatus, { label: string; tone: AdminTone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  sending: { label: 'Sending', tone: 'info' },
  completed: { label: 'Delivered', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'danger' },
}

const AUDIENCES: Record<InAppAudienceType, string> = {
  all: 'Everyone',
  filtered: 'Filtered',
  cohort: 'One cohort',
  individual: 'One person',
}

/** What the button does that sends it, or `null` when there is nothing to send. */
function sendLabelOf(note: StartedMessage, now: number): string | null {
  if (['draft', 'scheduled', 'paused'].includes(note.status)) return 'Send now'
  return canContinue(note, now) ? continueLabel(note.status) : null
}
const canCancel = ({ status }: InAppBroadcastItem) => ['scheduled', 'paused', 'sending', 'failed'].includes(status)
const canDelete = ({ status }: InAppBroadcastItem) => status === 'draft' || status === 'cancelled'

function whenOf(note: InAppBroadcastItem): string {
  if (note.sentAt) return `Delivered ${formatDateTime(note.sentAt)}`
  if (note.status === 'paused') return `Was set for ${formatDateTime(note.scheduledAt)}`
  if (note.scheduledAt) return `Goes out ${formatDateTime(note.scheduledAt)}`
  return `Created ${formatDateTime(note.createdAt)}`
}

interface StopQuestion {
  note: InAppBroadcastItem
  kind: 'cancel' | 'delete'
}

function stopText({ note, kind }: StopQuestion) {
  const kept = `${people(note.totalDelivered)} already ${note.totalDelivered === 1 ? 'has' : 'have'} it and will keep it.`
  if (kind === 'delete') {
    return {
      title: note.status === 'draft' ? 'Delete this draft?' : 'Delete this note from the list?',
      description: `“${note.title}” leaves this list and cannot be brought back. ${
        note.totalDelivered > 0 ? kept : 'Nobody ever got it.'
      }`,
      confirmLabel: 'Delete',
    }
  }
  return {
    title: 'Cancel this note?',
    description: `“${note.title}” goes to nobody else. ${
      note.totalDelivered > 0 ? kept : 'Nobody has it yet.'
    } A cancelled note cannot be sent again.`,
    confirmLabel: 'Cancel note',
  }
}

function Metrics({ metrics }: { metrics: InAppBroadcastListResult['metrics'] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <AdminKpiCard title="Delivered" value={metrics.totalDelivered} subtitle={`From ${pluralize(metrics.totalCreated, 'note')}, all time`} />
      <AdminKpiCard title="Read" value={metrics.totalRead} subtitle="Opened by the person, all time" />
      <AdminKpiCard
        title="Read rate"
        value={metrics.totalDelivered > 0 ? `${metrics.averageReadRate}%` : '-'}
        subtitle="Read out of delivered"
      />
      <AdminKpiCard title="Scheduled" value={metrics.scheduledCount} subtitle={`And ${pluralize(metrics.draftCount, 'draft')}`} />
    </div>
  )
}

export interface AdminInAppNotificationViewProps {
  /** `null` when the list could not be read. */
  list: InAppBroadcastListResult | null
  status: string
  search: string
  /** When the list was read, to tell a running send from one that stopped. */
  loadedAt: string
}

export function AdminInAppNotificationView({ list, status, search, loadedAt }: AdminInAppNotificationViewProps) {
  const { toast } = useAdminToast()
  const { isPending, setFilter, setSearch, setPage, refresh } = useUrlParams()
  const [isCreating, setIsCreating] = React.useState(false)
  /** A new number gives the next note an empty form. */
  const [formKey, setFormKey] = React.useState(0)
  const [editing, setEditing] = React.useState<InAppBroadcastItem | null>(null)
  const [sending, setSending] = React.useState<SendableNote | null>(null)
  const [question, setQuestion] = React.useState<StopQuestion | null>(null)
  const [sent, setSent] = React.useState<{ note: SendableNote; outcome: SendOutcome } | null>(null)
  /** Sends from this page that ended with people left. */
  const [cutOff, setCutOff] = React.useState<string[]>([])
  const [busyId, setBusyId] = React.useState<string | null>(null)

  if (!list) return <AdminErrorState title="The in-app notes could not be loaded" />

  const now = Date.parse(loadedAt)
  const startedOf = (note: InAppBroadcastItem): StartedMessage => ({ ...note, isCutOff: cutOff.includes(note.id) })
  const isFiltered = Boolean(status || search)
  const isEmpty = list.total === 0 && !isFiltered

  const startNew = () => {
    setFormKey((key) => key + 1)
    setIsCreating(true)
  }
  const showSaved = (message: string) => {
    toast(message, 'success')
    refresh()
  }
  const showResult = (note: SendableNote, result: ExecuteInAppResult) => {
    if (!result.isComplete) setCutOff((ids) => [...ids, note.id])
    setSent({
      note: { ...note, status: result.status, totalDelivered: result.delivered, updatedAt: undefined },
      outcome: inAppOutcome(result),
    })
    refresh()
  }
  /** The answer to a send got lost: shows where the note stands instead. */
  const showStanding = (note: InAppBroadcastItem) => {
    setSent({ note, outcome: noteStanding(note) })
    refresh()
  }

  const checkAgain = async () => {
    if (!sent) return
    const result = await readNote(sent.note.id)
    if (result.ok) showStanding(result.data)
    else toast(result.error.message, 'error')
  }

  const continueSending = () => {
    if (sent) setSending(sent.note)
    setSent(null)
  }

  const togglePause = async (note: InAppBroadcastItem) => {
    if (busyId) return
    setBusyId(note.id)
    const action = note.status === 'paused' ? 'resume' : 'pause'
    const result = await apiPost<{ message: string }>(`${NOTE_ROUTE}/${note.id}/${action}`, {})
    setBusyId(null)
    if (result.ok) showSaved(result.data.message)
    else toast(result.error.message, 'error')
  }

  const stop = async ({ note, kind }: StopQuestion) => {
    const result =
      kind === 'delete'
        ? await apiDelete<unknown>(`${NOTE_ROUTE}/${note.id}`)
        : await apiPost<unknown>(`${NOTE_ROUTE}/${note.id}/cancel`, {})
    if (result.ok) showSaved(kind === 'delete' ? 'Note deleted.' : 'Note cancelled. Nobody else gets it.')
    return result
  }

  const newButton = (
    <AdminButton variant="primary" size="sm" icon={Plus} onClick={startNew}>
      New note
    </AdminButton>
  )

  const columns: Column<InAppBroadcastItem>[] = [
    {
      header: 'Note',
      className: 'max-w-80',
      cell: (note) => (
        <div className="min-w-0">
          <p className="font-semibold text-admin-fg [overflow-wrap:anywhere]">{note.title}</p>
          <p className="line-clamp-2 text-xs font-normal text-admin-fg-muted">{note.body}</p>
        </div>
      ),
    },
    {
      header: 'Status',
      cell: (note) => (
        <div className="space-y-1">
          <AdminStatusBadge status={note.status} className="max-w-none" {...(describeUnfinished(startedOf(note), now) ?? STATUSES[note.status])} />
          <p className="text-admin-fg-muted">{whenOf(note)}</p>
        </div>
      ),
    },
    { header: 'Audience', cell: (note) => <span className="text-admin-fg">{AUDIENCES[note.audience]}</span> },
    {
      header: 'Delivered',
      cell: (note) =>
        note.totalDelivered > 0 ? (
          <div className="tabular-nums">
            <p className="text-admin-fg">{people(note.totalDelivered)}</p>
            <p className="text-admin-fg-muted">{note.readRate}% read it</p>
            {['sending', 'failed'].includes(note.status) && (
              <p className="font-medium text-admin-warning">{describeLeft(note.totalTargeted, note.totalDelivered)}</p>
            )}
          </div>
        ) : (
          <span className="text-admin-fg-muted">Nobody yet</span>
        ),
    },
    {
      header: 'Actions',
      isActions: true,
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (note) => (
        <div className="flex flex-wrap justify-end gap-2">
          {sendLabelOf(startedOf(note), now) && (
            <AdminButton size="sm" icon={Send} onClick={() => setSending(note)}>
              {sendLabelOf(startedOf(note), now)}
            </AdminButton>
          )}
          {note.status !== 'cancelled' && (
            <AdminButton size="sm" variant="ghost" onClick={() => setEditing(note)}>
              Edit
            </AdminButton>
          )}
          {(note.status === 'scheduled' || note.status === 'paused') && (
            <AdminButton size="sm" variant="ghost" busy={busyId === note.id} onClick={() => void togglePause(note)}>
              {note.status === 'paused' ? 'Resume' : 'Pause'}
            </AdminButton>
          )}
          {canCancel(note) && (
            <AdminButton size="sm" variant="ghost" onClick={() => setQuestion({ note, kind: 'cancel' })}>
              Cancel
            </AdminButton>
          )}
          {canDelete(note) && (
            <AdminButton size="sm" variant="ghost" onClick={() => setQuestion({ note, kind: 'delete' })}>
              Delete
            </AdminButton>
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <Metrics metrics={list.metrics} />
      <AdminSection
        title="In-app notes"
        description="Messages in the inbox on the learner site. They send no email."
        meta={pluralize(list.total, 'note')}
        actions={newButton}
      >
        {isEmpty ? (
          <AdminEmptyState
            icon={Bell}
            title="No in-app notes yet"
            description="Use a note for news that does not need an email. It waits in the inbox until the person opens the learner site."
            action={newButton}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row">
              <AdminSearchInput
                value={search}
                onValueChange={(value) => setSearch({ q: value.trim() })}
                placeholder="Search title or text"
                aria-label="Search in-app notes"
                className="sm:w-72"
              />
              <AdminSelect
                aria-label="Status"
                value={status}
                onChange={(event) => setFilter({ status: event.target.value })}
                className="sm:w-44"
              >
                <option value="">Any status</option>
                {Object.entries(STATUSES).map(([value, { label }]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>
            <AdminDataTable
              label="In-app notes"
              columns={columns}
              data={list.broadcasts}
              keyExtractor={(note) => note.id}
              loading={isPending}
              emptyTitle="No notes match"
              emptyDescription="Change the search or the status."
              emptyAction={
                <AdminButton size="sm" onClick={() => setFilter({ q: null, status: null })}>
                  Clear filters
                </AdminButton>
              }
            />
          </>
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
      </AdminSection>

      <AdminCreateInAppNotificationModal
        key={formKey}
        open={isCreating}
        onClose={() => setIsCreating(false)}
        onSent={showResult}
        onMoved={showStanding}
        onUnsure={(message) => toast(message, 'error')}
        onSaved={showSaved}
        onContentChanged={refresh}
      />
      <AdminEditInAppNotificationModal note={editing} onClose={() => setEditing(null)} onSaved={showSaved} />
      <NoteSendDialog
        note={sending}
        onClose={() => setSending(null)}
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
        {...(question ? stopText(question) : { title: '' })}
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
    </div>
  )
}
