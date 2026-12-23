'use client'

import * as React from 'react'
import Link from 'next/link'
import { AdminButton, adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminModal } from '@/components/admin/ui/AdminModal'
import type { SendOutcome } from '@/components/admin/communications/send-outcome'
import { formatNumber } from '@/lib/admin/format'

/** What a send really did, person by person counted. */
export function SendResultDialog({
  outcome,
  onClose,
  onContinue,
  onCheckAgain,
}: {
  outcome: SendOutcome | null
  onClose: () => void
  /** Sends to the people who are still missing. */
  onContinue: () => void
  /** Reads the message again. */
  onCheckAgain: () => Promise<void>
}) {
  const [isChecking, setIsChecking] = React.useState(false)
  const checkAgain = async () => {
    setIsChecking(true)
    await onCheckAgain()
    setIsChecking(false)
  }

  return (
    <AdminModal
      open={outcome !== null}
      onClose={onClose}
      title={outcome?.title ?? ''}
      footer={
        <>
          {outcome?.isEmail && !outcome.mayBeRunning && (
            <Link href="/admin/communications?tab=queue" className={adminButtonClass()}>
              Open the queue
            </Link>
          )}
          {outcome?.mayBeRunning && (
            <AdminButton busy={isChecking} onClick={() => void checkAgain()}>
              Check again
            </AdminButton>
          )}
          {outcome?.canContinue && <AdminButton onClick={onContinue}>Continue sending</AdminButton>}
          <AdminButton variant="primary" onClick={onClose}>
            Done
          </AdminButton>
        </>
      }
    >
      {outcome && (
        <>
          <AdminAlert variant={outcome.isComplete ? 'success' : 'warning'} announce title={outcome.notice} />
          <dl className="divide-y divide-admin-border rounded-lg border border-admin-border empty:hidden">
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
