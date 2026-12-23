'use client'

import React from 'react'
import { AdminButton, type AdminButtonProps } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import type { ApiResult } from '@/lib/api/client'

interface UserDangerButtonProps extends Pick<AdminButtonProps, 'size' | 'variant' | 'disabled' | 'aria-label'> {
  label: string
  /** The learner's address. It has to be typed, and the server checks it again. */
  email: string
  title: string
  /** What is deleted and what stays. */
  description: React.ReactNode
  confirmLabel: string
  doneMessage: string
  run: () => Promise<ApiResult<unknown>>
  /** Something changed, so what is on screen is out of date. */
  onDone: () => void
}

/** How far a reset got before it stopped. */
interface PartialReset {
  cleared: string[]
  notCleared: string[]
}

export const isPartialReset = (result: ApiResult<unknown>) => !result.ok && result.error.code === 'RESET_INCOMPLETE'

/** A button for something that cannot be undone, with the dialog that has to be passed first. */
export function UserDangerButton({
  label,
  email,
  title,
  description,
  confirmLabel,
  doneMessage,
  run,
  onDone,
  ...button
}: UserDangerButtonProps) {
  const { toast } = useAdminToast()
  const [open, setOpen] = React.useState(false)
  const [partial, setPartial] = React.useState<PartialReset | null>(null)
  const changedPartly = React.useRef(false)

  const confirm = async () => {
    const result = await run()
    if (result.ok) {
      changedPartly.current = false
      // The learner site was not told, so it shows the old pages until it reads them again.
      const { learnerCachePurged } = (result.data ?? {}) as { learnerCachePurged?: boolean }
      if (learnerCachePurged === false) {
        toast(`${doneMessage}. Their public pages can still show the old progress for up to an hour.`, 'info')
      } else {
        toast(doneMessage, 'success')
      }
      onDone()
      return result
    }
    if (!isPartialReset(result)) return result
    changedPartly.current = true
    const { cleared = [], notCleared = [] } = (result.error.extra ?? {}) as Partial<PartialReset>
    setPartial({ cleared, notCleared })
    return { error: 'The reset stopped before it finished. It is safe to run it again.' }
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) return
    setPartial(null)
    // Not sooner: with what is gone, this button can go too, and the message with it.
    if (changedPartly.current) onDone()
    changedPartly.current = false
  }

  return (
    <>
      <AdminButton size="sm" {...button} onClick={() => setOpen(true)}>
        {label}
      </AdminButton>
      <AdminConfirmDialog
        open={open}
        onOpenChange={handleOpenChange}
        title={title}
        description={description}
        confirmLabel={confirmLabel}
        confirmText={email}
        tone="danger"
        onConfirm={confirm}
      >
        {partial && (
          <ul className="space-y-1 text-sm leading-relaxed text-admin-fg">
            {partial.cleared.length > 0 && <li>Reset: {partial.cleared.join(', ')}</li>}
            {partial.notCleared.length > 0 && <li>Not reset: {partial.notCleared.join(', ')}</li>}
          </ul>
        )}
      </AdminConfirmDialog>
    </>
  )
}
