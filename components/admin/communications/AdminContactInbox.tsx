'use client'

import * as React from 'react'
import { Inbox, MailOpen } from 'lucide-react'
import {
  CONTACT_STATUSES,
  sortForReading,
  type ContactMessage,
  type ContactStatus,
} from '@/components/admin/communications/contact-message'
import { ContactMessageView, ContactStatusBadge } from '@/components/admin/communications/ContactMessageView'
import { useContactMessages } from '@/components/admin/communications/use-contact-messages'
import { useTypedNotes } from '@/components/admin/communications/use-typed-notes'
import { useUnsavedQuestion } from '@/components/admin/communications/use-unsaved-question'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { BulkBar, useBulkRequest, useSelection } from '@/components/admin/ui/BulkBar'
import { cn } from '@/lib/utils'
import { formatShortDate, humanizeKey } from '@/lib/admin/format'

const PAGE_SIZE = 25

interface Filters {
  status: ContactStatus | ''
  topic: string
  search: string
}

function matches(message: ContactMessage, { status, topic, search }: Filters): boolean {
  if (status && message.status !== status) return false
  if (topic && message.topic !== topic) return false
  const text = `${message.name} ${message.email} ${message.subject} ${message.message}`.toLowerCase()
  return text.includes(search.toLowerCase())
}

function MessageRow({
  message,
  isOpen,
  onOpen,
}: {
  message: ContactMessage
  isOpen: boolean
  onOpen: () => void
}) {
  const isNew = message.status === 'new'
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={isOpen ? 'true' : undefined}
      className={cn(
        'focus-inset block w-full cursor-pointer px-4 py-3 text-left transition-colors',
        isOpen ? 'bg-admin-accent-soft' : 'hover:bg-admin-bg'
      )}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className={cn('min-w-0 truncate text-sm text-admin-fg', isNew ? 'font-semibold' : 'font-medium')}>
          {message.subject}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-admin-fg-muted">{formatShortDate(message.createdAt)}</span>
      </span>
      <span className="mt-1.5 flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-xs text-admin-fg-muted">{message.name}</span>
        <ContactStatusBadge status={message.status} />
      </span>
    </button>
  )
}

export interface AdminContactInboxProps {
  /** The newest messages, or `null` when they could not be read. */
  loaded: ContactMessage[] | null
  /** How many were asked for. With this many there can be older ones that are not shown. */
  limit: number
}

/** Messages from the contact form and the support address. New ones first. */
export function AdminContactInbox({ loaded, limit }: AdminContactInboxProps) {
  if (!loaded) {
    return (
      <AdminErrorState title="The messages could not be loaded" description="Nothing is lost. Try again in a minute." />
    )
  }
  if (loaded.length === 0) {
    return (
      <AdminEmptyState
        icon={Inbox}
        title="No messages yet"
        description="What people send through the contact form or to the support address lands here. You answer from your own mail program and keep the status here."
      />
    )
  }
  return <InboxPanes loaded={loaded} isCut={loaded.length >= limit} />
}

function InboxPanes({ loaded, isCut }: { loaded: ContactMessage[]; isCut: boolean }) {
  const { messages, savingId, update, applyStatus } = useContactMessages(loaded)
  const [filters, setFilters] = React.useState<Filters>({ status: '', topic: '', search: '' })
  const [page, setPage] = React.useState(1)
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [bulkStatus, setBulkStatus] = React.useState<ContactStatus | ''>('')
  const bulk = useBulkRequest()
  const { toast } = useAdminToast()

  const sorted = sortForReading(messages)
  const found = sorted.filter((message) => matches(message, filters))
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const shown = found.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const shownIds = shown.map((message) => message.id)
  const selection = useSelection(`${filters.status} ${filters.topic} ${filters.search} ${currentPage}`, shownIds)
  const open = messages.find((message) => message.id === openId) ?? null
  const topics = [...new Set(messages.map((message) => message.topic))].sort()
  const notes = useTypedNotes(open)
  const { askBefore, question } = useUnsavedQuestion(
    notes.isUnsaved,
    {
      title: 'Leave without saving?',
      description: 'Your notes on this message are not saved. They will be lost.',
      confirmLabel: 'Leave',
    },
    notes.discard
  )

  // Read after a save, when more may have been typed than at the press.
  const hasUnsavedNotes = React.useRef(false)
  React.useEffect(() => {
    hasUnsavedNotes.current = notes.isUnsaved
  })

  const changeStatus = async (message: ContactMessage, status: ContactStatus) => {
    // In the order on screen at the press: below this one first, then above.
    const at = found.findIndex(({ id }) => id === message.id)
    const others = [...found.slice(at + 1), ...found.slice(0, Math.max(at, 0))].filter(({ id }) => id !== message.id)
    const next =
      others.find((other) => other.status === 'new') ?? others.find((other) => other.status === 'in_progress')
    const saved = await update(message, { status }, `Moved to ${CONTACT_STATUSES[status].label.toLowerCase()}.`)
    // Back to new is not finishing it, and unsaved notes keep the message open.
    if (!saved || !next || status === 'new' || hasUnsavedNotes.current) return
    setOpenId((current) => (current === message.id ? next.id : current))
  }

  const applyToSelected = async () => {
    if (!bulkStatus) return
    const chosen = shown.filter((message) => selection.selected.includes(message.id))
    const items = chosen
      .filter((message) => message.status !== bulkStatus)
      .map((message) => ({ id: message.id, expectedStatus: message.status }))
    if (items.length === 0) {
      toast(`Those are already ${CONTACT_STATUSES[bulkStatus].label.toLowerCase()}.`, 'info')
      return selection.set([])
    }
    const answer = await bulk.send('/api/admin/contact/bulk', { status: bulkStatus, items })
    if (!answer) return
    const unchanged = [...answer.left, ...answer.failed]
    selection.drop(chosen.map((message) => message.id).filter((id) => !unchanged.includes(id)))
    applyStatus(answer.changed, bulkStatus)
  }

  /** Shows another message, or the list with `null`. */
  const show = (id: string | null) => {
    if (id === openId) return
    askBefore(() => {
      notes.discard()
      setOpenId(id)
    })
  }

  const saveNotes = async (message: ContactMessage) => {
    const text = notes.text.trim()
    if (await update(message, { notes: text }, 'Notes saved.')) notes.markSaved(message.id, text)
  }

  const filterBy = (changes: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...changes }))
    setPage(1)
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className={cn('min-w-0 space-y-3', open && 'max-lg:hidden')}>
        <AdminSearchInput
          value={filters.search}
          onValueChange={(search) => filterBy({ search: search.trim() })}
          placeholder="Search messages"
          aria-label="Search messages"
        />
        <div className="grid grid-cols-2 gap-2">
          <AdminSelect
            aria-label="Status"
            value={filters.status}
            onChange={(event) => filterBy({ status: event.target.value as Filters['status'] })}
          >
            <option value="">All ({messages.length})</option>
            {Object.entries(CONTACT_STATUSES).map(([status, { label }]) => (
              <option key={status} value={status}>
                {label} ({messages.filter((message) => message.status === status).length})
              </option>
            ))}
          </AdminSelect>
          <AdminSelect aria-label="Topic" value={filters.topic} onChange={(event) => filterBy({ topic: event.target.value })}>
            <option value="">Any topic</option>
            {topics.map((topic) => (
              <option key={topic} value={topic}>
                {humanizeKey(topic)}
              </option>
            ))}
          </AdminSelect>
        </div>

        <BulkBar
          total={shownIds.length}
          count={selection.selected.length}
          onToggleAll={() => selection.set(selection.selected.length === shownIds.length ? [] : shownIds)}
        >
          <AdminSelect
            controlSize="sm"
            aria-label="Status for the selected"
            value={bulkStatus}
            onChange={(event) => setBulkStatus(event.target.value as ContactStatus | '')}
            className="w-40"
          >
            <option value="">Choose a status</option>
            {Object.entries(CONTACT_STATUSES).map(([status, { label }]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </AdminSelect>
          <AdminButton
            size="sm"
            busy={bulk.busy}
            disabled={!bulkStatus || savingId !== null}
            onClick={() => void applyToSelected()}
          >
            Apply to {selection.selected.length} selected
          </AdminButton>
        </BulkBar>

        <div className="overflow-hidden rounded-xl border border-admin-border bg-admin-surface shadow-card">
          {found.length === 0 ? (
            <AdminEmptyState title="No messages match" description="Change the search or the filters." className="py-10" />
          ) : (
            <ul aria-label="Messages" className="divide-y divide-admin-border">
              {shown.map((message) => (
                <li key={message.id} className="flex items-stretch">
                  {/* The whole strip beside the row ticks it. */}
                  <label className="flex shrink-0 cursor-pointer items-center pl-4 pr-1">
                    <input
                      type="checkbox"
                      checked={selection.selected.includes(message.id)}
                      onChange={() => selection.toggle(message.id)}
                      aria-label={`Select the message ${message.subject}`}
                      className="size-4 cursor-pointer accent-admin-accent"
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <MessageRow message={message} isOpen={message.id === openId} onOpen={() => show(message.id)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {totalPages > 1 && (
          <AdminPagination
            currentPage={currentPage}
            totalPages={totalPages}
            pageSize={PAGE_SIZE}
            totalItems={found.length}
            onPageChange={setPage}
          />
        )}
        {isCut && <p className="text-xs text-admin-fg-muted">These are the newest {messages.length} messages.</p>}
      </div>

      <div className={cn('min-w-0', !open && 'max-lg:hidden')}>
        {open ? (
          <ContactMessageView
            key={open.id}
            message={open}
            notes={notes}
            isSaving={savingId !== null}
            onBack={() => show(null)}
            onStatusChange={(status) => void changeStatus(open, status)}
            onSaveNotes={() => void saveNotes(open)}
          />
        ) : (
          <AdminEmptyState icon={MailOpen} title="Pick a message" description="You can read and answer it here." />
        )}
      </div>
      {question}
    </div>
  )
}
