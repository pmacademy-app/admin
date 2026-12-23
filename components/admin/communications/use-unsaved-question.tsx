'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { useLeaveGuard } from '@/components/admin/ui/use-leave-guard'

/**
 * Asks before text that is not saved goes away: by a link, browser Back, the browser tab, or an
 * action given to `askBefore`. Render `question` once.
 */
export function useUnsavedQuestion(
  hasUnsavedText: boolean,
  words: { title: string; description: string; confirmLabel: string },
  /** Runs after a yes, unless `askBefore` got an action of its own. */
  onLeave?: () => void
) {
  const router = useRouter()
  // Communications shows one tab at a time, so another tab takes the text away.
  const { leavingTo, stay } = useLeaveGuard(hasUnsavedText, 'tab')
  const [asking, setAsking] = React.useState<{ action?: () => void } | null>(null)

  const question = (
    <AdminConfirmDialog
      {...words}
      open={asking !== null || leavingTo !== null}
      onOpenChange={() => {
        setAsking(null)
        stay()
      }}
      cancelLabel="Keep writing"
      tone="danger"
      onConfirm={() => {
        const leave = asking?.action ?? onLeave
        leave?.()
        if (leavingTo) router.push(leavingTo)
      }}
    />
  )
  return {
    askBefore: (action = onLeave) => {
      if (hasUnsavedText) setAsking({ action })
      else action?.()
    },
    question,
  }
}
