'use client'

import * as React from 'react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { describeSendProblem, people } from '@/components/admin/communications/send-problem'
import type { ApiResult } from '@/lib/api/client'

/** Above this many people the exact number has to be typed. */
const TYPE_TO_CONFIRM_ABOVE = 50

export interface SendFact {
  label: string
  value: React.ReactNode
}

export interface SendRequest {
  /** The number of people the admin confirmed. */
  expectedCount: number
  /** Set after the admin confirmed a send that started long ago. */
  confirmStale?: true
}

export interface SendConfirmDialogProps<Data> {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** Channel, what is sent, when. The number of people is added by the dialog. */
  facts: SendFact[]
  /** How many people get it. `null` while it is being counted. */
  count: number | null
  countFailed?: boolean
  onRetryCount?: () => void
  /** What happens after pressing the button, and what cannot be undone, for this many people. */
  consequence: (count: number) => string
  /** Why it cannot go to this many people, or `null` when it can. */
  refusal?: (count: number) => string | null
  /** The button, with the number in it: "Send to 287 people now". */
  confirmLabel: (who: string) => string
  /** Does the work. A failed result keeps the dialog open with the reason. */
  onConfirm: (request: SendRequest) => Promise<ApiResult<Data>>
  onDone: (data: Data) => void
  /** The content is not what the admin saw. The dialog closes, and this shows the new content. */
  onContentChanged: (message: string) => void
  /** The message itself, to read before confirming. */
  children?: React.ReactNode
}

/** The last step before a message goes to real people: what, to how many, and when. */
export function SendConfirmDialog<Data>({
  open,
  onOpenChange,
  title,
  facts,
  count,
  countFailed = false,
  onRetryCount,
  consequence,
  refusal,
  confirmLabel,
  onConfirm,
  onDone,
  onContentChanged,
  children,
}: SendConfirmDialogProps<Data>) {
  // The server answers with a new number when the audience changed since it was counted.
  const [newCount, setNewCount] = React.useState<number | null>(null)
  const [isStale, setIsStale] = React.useState(false)
  const [wasOpen, setWasOpen] = React.useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setNewCount(null)
    setIsStale(false)
  }

  const total = newCount ?? count
  const who = total === null ? 'everyone' : people(total)
  const refused = total === null ? null : (refusal?.(total) ?? null)

  const handleConfirm = async () => {
    if (total === null) return
    const result = await onConfirm({ expectedCount: total, ...(isStale ? { confirmStale: true as const } : {}) })
    if (result.ok) {
      onDone(result.data)
      return
    }
    const problem = describeSendProblem(result.error, total)
    if (problem.isContentChanged) {
      onContentChanged(problem.message)
      return
    }
    if (problem.currentCount !== undefined) setNewCount(problem.currentCount)
    if (problem.isStale) setIsStale(true)
    return { error: problem.message }
  }

  return (
    <AdminConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      confirmLabel={confirmLabel(who)}
      confirmText={total !== null && total > TYPE_TO_CONFIRM_ABOVE && !refused ? String(total) : undefined}
      confirmDisabled={!total || refused !== null}
      onConfirm={handleConfirm}
    >
      <dl className="divide-y divide-admin-border rounded-lg border border-admin-border text-sm">
        {[...facts, { label: 'People', value: total === null ? (countFailed ? 'Unavailable' : 'Counting…') : who }].map(
          ({ label, value }) => (
            <div key={label} className="flex items-baseline justify-between gap-4 px-3 py-2">
              <dt className="shrink-0 text-admin-fg-muted">{label}</dt>
              <dd className="min-w-0 text-right font-medium tabular-nums text-admin-fg [overflow-wrap:anywhere]">
                {value}
              </dd>
            </div>
          )
        )}
      </dl>
      {children}
      {countFailed && total === null && (
        <AdminLoadWarning message="The number of people could not be read." onRetry={onRetryCount} />
      )}
      {total === 0 && <p className="text-sm text-admin-fg">Nobody matches this audience, so there is nothing to send.</p>}
      {refused && <AdminAlert variant="warning" title={refused} />}
      {total && !refused ? (
        <p className="text-sm leading-relaxed text-admin-fg-muted">{consequence(total)}</p>
      ) : null}
    </AdminConfirmDialog>
  )
}
