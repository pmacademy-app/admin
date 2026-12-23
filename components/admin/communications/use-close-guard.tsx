'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { useLeaveGuard } from '@/components/admin/ui/use-leave-guard'

/**
 * Asks before a dialog with unsaved text goes away: by Escape, a press outside, its own
 * buttons, a link, or the browser tab. Close the dialog with `close`, and render `question`
 * next to it.
 */
export function useCloseGuard(
  hasUnsavedText: boolean,
  /** Really closes the dialog. */
  onClose: () => void,
  /** What is lost. */
  description = 'What you wrote here will be lost.'
) {
  const router = useRouter()
  const { leavingTo, stay } = useLeaveGuard(hasUnsavedText)
  const [isAsking, setIsAsking] = React.useState(false)

  const question = (
    <AdminConfirmDialog
      open={isAsking || leavingTo !== null}
      onOpenChange={() => {
        setIsAsking(false)
        stay()
      }}
      title="Close without saving?"
      description={description}
      confirmLabel="Close without saving"
      cancelLabel="Keep writing"
      tone="danger"
      onConfirm={() => {
        onClose()
        if (leavingTo) router.push(leavingTo)
      }}
    />
  )
  return { close: () => (hasUnsavedText ? setIsAsking(true) : onClose()), question }
}
