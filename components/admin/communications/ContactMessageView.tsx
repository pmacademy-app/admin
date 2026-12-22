'use client'

import * as React from 'react'
import Link from 'next/link'
import { ArrowLeft, Reply } from 'lucide-react'
import {
  CONTACT_STATUSES,
  replyHref,
  type ContactMessage,
  type ContactStatus,
} from '@/components/admin/communications/contact-message'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { formatDateTime, humanizeKey } from '@/lib/admin/format'

const STATUS_ORDER = Object.keys(CONTACT_STATUSES) as ContactStatus[]

export function ContactStatusBadge({ status }: { status: ContactStatus }) {
  const { label, tone } = CONTACT_STATUSES[status]
  return <AdminStatusBadge status={status} label={label} tone={tone} />
}

export interface ContactMessageViewProps {
  message: ContactMessage
  isSaving: boolean
  /** Phones show the list or the message, not both. */
  onBack: () => void
  onStatusChange: (status: ContactStatus) => void
  onSaveNotes: (notes: string) => void
}

/** One message with a way to answer it, private notes and its status. Give it the message id as `key`. */
export function ContactMessageView({ message, isSaving, onBack, onStatusChange, onSaveNotes }: ContactMessageViewProps) {
  const [notes, setNotes] = React.useState(message.notes)
  const headingRef = React.useRef<HTMLHeadingElement>(null)

  // Opening a message replaces the list on a phone, so the focus has to follow.
  React.useEffect(() => headingRef.current?.focus(), [])

  return (
    <article className="min-w-0 rounded-xl border border-admin-border bg-admin-surface shadow-card">
      <header className="space-y-3 border-b border-admin-border p-4 sm:p-5">
        <AdminButton size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack} className="-ml-2 lg:hidden">
          All messages
        </AdminButton>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold text-admin-fg outline-none">
              {message.subject}
            </h2>
            <p className="text-sm text-admin-fg-muted">
              {message.name}, {message.email}
            </p>
            <p className="text-xs tabular-nums text-admin-fg-muted">
              {formatDateTime(message.createdAt)}, {message.isEmail ? 'by email' : 'through the contact form'}. Topic:{' '}
              {humanizeKey(message.topic)}.
            </p>
          </div>
          <ContactStatusBadge status={message.status} />
        </div>
        {message.userId && (
          <Link
            href={`/admin/users?userId=${encodeURIComponent(message.userId)}`}
            className="inline-block text-xs font-semibold text-admin-accent hover:underline"
          >
            Open their account
          </Link>
        )}
      </header>

      <div className="space-y-5 p-4 sm:p-5">
        <p className="max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-admin-fg [overflow-wrap:anywhere]">
          {message.message || 'This message has no text.'}
        </p>

        <div className="space-y-2 border-t border-admin-border pt-4">
          <div className="flex flex-wrap gap-2">
            {message.email && (
              <a href={replyHref(message)} className={adminButtonClass({ variant: 'primary' })}>
                <Reply aria-hidden="true" />
                Reply by email
              </a>
            )}
            {STATUS_ORDER.filter((status) => status !== message.status).map((status) => (
              <AdminButton key={status} disabled={isSaving} onClick={() => onStatusChange(status)}>
                {CONTACT_STATUSES[status].action}
              </AdminButton>
            ))}
          </div>
          <p className="text-xs text-admin-fg-muted">
            Reply opens your own mail program. Mark the message as replied after you send it.
          </p>
        </div>

        <div className="space-y-2 border-t border-admin-border pt-4">
          <AdminField label="Notes" hint="Only visible in this console.">
            <AdminTextarea value={notes} maxLength={5000} onChange={(event) => setNotes(event.target.value)} />
          </AdminField>
          <AdminButton size="sm" disabled={isSaving || notes === message.notes} onClick={() => onSaveNotes(notes)}>
            Save notes
          </AdminButton>
        </div>
      </div>
    </article>
  )
}
