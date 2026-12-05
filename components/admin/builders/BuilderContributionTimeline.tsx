import React from 'react'
import { ArrowRight, MessageSquareText, Send, RefreshCw } from 'lucide-react'
import {
  CONTRIBUTION_STATUS_LABELS,
  type BuilderContributionEventRow,
} from '@/lib/builders/contribution-schema'

function formatWhen(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

const KIND_ICON = {
  submitted: Send,
  status_change: RefreshCw,
  note: MessageSquareText,
} as const

/**
 * A contribution's history, oldest first: the submission, every status change (with its
 * reason or outcome note) and every internal note. Text is rendered as plain text with its
 * line breaks kept, never as HTML or markdown.
 */
export function BuilderContributionTimeline({ events }: { events: BuilderContributionEventRow[] }) {
  if (events.length === 0) {
    return <p className="text-xs text-admin-fg-muted">No history recorded yet.</p>
  }

  return (
    <ol className="space-y-3" aria-label="Contribution history">
      {events.map((event) => {
        const Icon = KIND_ICON[event.kind] ?? MessageSquareText
        const who =
          event.kind === 'submitted' ? 'Contributor' : event.actor_email || 'Unknown admin'
        return (
          <li key={event.id} className="flex gap-3" data-testid="builder-timeline-event">
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-admin-border bg-admin-surface-raised">
              <Icon className="size-3.5 text-admin-fg-subtle" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-semibold text-admin-fg break-all">{who}</span>
                <time dateTime={event.created_at} className="font-mono text-[11px] text-admin-fg-subtle">
                  {formatWhen(event.created_at)}
                </time>
              </div>
              {event.kind === 'submitted' && <p className="text-xs text-admin-fg-muted">Submitted the contribution.</p>}
              {event.kind === 'status_change' && event.from_status && event.to_status && (
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-admin-fg-muted">
                  <span>{CONTRIBUTION_STATUS_LABELS[event.from_status] ?? event.from_status}</span>
                  <ArrowRight className="size-3" aria-label="to" />
                  <span className="font-semibold text-admin-fg">
                    {CONTRIBUTION_STATUS_LABELS[event.to_status] ?? event.to_status}
                  </span>
                </p>
              )}
              {event.kind === 'note' && <p className="text-xs text-admin-fg-muted">Added a note.</p>}
              {event.body && (
                <p className="whitespace-pre-wrap break-words rounded-lg border border-admin-border bg-admin-surface-raised px-3 py-2 text-xs text-admin-fg">
                  {event.body}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
