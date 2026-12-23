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
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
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
  const { messages, savingId, update } = useContactMessages(loaded)
  const [filters, setFilters] = React.useState<Filters>({ status: '', topic: '', search: '' })
  const [page, setPage] = React.useState(1)
  const [openId, setOpenId] = React.useState<string | null>(null)

  const sorted = sortForReading(messages)
  const found = sorted.filter((message) => matches(message, filters))
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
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

        <div className="overflow-hidden rounded-xl border border-admin-border bg-admin-surface shadow-card">
          {found.length === 0 ? (
            <AdminEmptyState title="No messages match" description="Change the search or the filters." className="py-10" />
          ) : (
            <ul aria-label="Messages" className="divide-y divide-admin-border">
              {found.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((message) => (
                <li key={message.id}>
                  <MessageRow message={message} isOpen={message.id === openId} onOpen={() => show(message.id)} />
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
            onStatusChange={(status) =>
              void update(open, { status }, `Moved to ${CONTACT_STATUSES[status].label.toLowerCase()}.`)
            }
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
