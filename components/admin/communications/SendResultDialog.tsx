'use client'

import * as React from 'react'
import Link from 'next/link'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import { people } from '@/components/admin/communications/send-problem'
import type { ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import type { ExecuteInAppResult } from '@/lib/admin/in-app-manager-service'
import { formatNumber, pluralize } from '@/lib/admin/format'

export interface SendOutcome {
  title: string
  /** The server's own summary. */
  notice: string
  rows: Array<{ label: string; count: number; note?: string }>
  isComplete: boolean
  /** Shows a link to the queue, where the delivery can be followed. */
  isEmail: boolean
}

/** Emails are only queued here. Whether they arrived is on the Queue tab. */
export function emailOutcome(result: ExecuteBroadcastResult): SendOutcome {
  return {
    title: result.queued > 0 ? `${pluralize(result.queued, 'email')} queued` : 'No new emails queued',
    notice: result.notice,
    isComplete: result.isComplete,
    isEmail: true,
    rows: [
      { label: 'Queued', count: result.queued, note: 'Waiting to go out.' },
      { label: 'Left out', count: result.skipped, note: 'Unsubscribed, turned email off, or already have this email.' },
      { label: 'Not queued', count: result.notQueued, note: 'An error stopped these. Continuing tries them again.' },
      { label: 'Still to go', count: result.remaining, note: 'Nobody has tried these people yet.' },
    ],
  }
}

export function inAppOutcome(result: ExecuteInAppResult): SendOutcome {
  return {
    title: `Delivered to ${people(result.delivered)}`,
    notice: result.notice,
    isComplete: result.isComplete,
    isEmail: false,
    rows: [
      { label: 'Delivered', count: result.delivered, note: 'It is in their inbox on the learner site.' },
      { label: 'Left out', count: result.skipped, note: 'Turned these notifications off.' },
      { label: 'Not delivered', count: result.failed, note: 'An error stopped these. Continuing tries them again.' },
      { label: 'Still to go', count: result.remaining, note: 'Nobody has tried these people yet.' },
    ],
  }
}

/** What a send really did, person by person counted. */
export function SendResultDialog({
  outcome,
  onClose,
  onContinue,
}: {
  outcome: SendOutcome | null
  onClose: () => void
  /** Sends to the people who are still missing. */
  onContinue?: () => void
}) {
  return (
    <AdminModal
      open={outcome !== null}
      onClose={onClose}
      title={outcome?.title ?? ''}
      footer={
        <>
          {outcome?.isEmail && (
            <Link href="/admin/communications?tab=queue" className={adminButtonClass()}>
              Open the queue
            </Link>
          )}
          {outcome && !outcome.isComplete && onContinue && (
            <AdminButton onClick={onContinue}>Continue sending</AdminButton>
          )}
          <AdminButton variant="primary" onClick={onClose}>
            Done
          </AdminButton>
        </>
      }
    >
      {outcome && (
        <>
          <AdminAlert variant={outcome.isComplete ? 'success' : 'warning'} announce title={outcome.notice} />
          <dl className="divide-y divide-admin-border rounded-lg border border-admin-border">
            {outcome.rows.map(({ label, count, note }) => (
              <div key={label} className="flex items-baseline justify-between gap-4 px-3 py-2.5">
                <dt className="min-w-0">
                  <span className="block text-sm font-medium text-admin-fg">{label}</span>
                  {note && count > 0 && <span className="block text-xs text-admin-fg-muted">{note}</span>}
                </dt>
                <dd className="text-sm font-semibold tabular-nums text-admin-fg">{formatNumber(count)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </AdminModal>
  )
}
