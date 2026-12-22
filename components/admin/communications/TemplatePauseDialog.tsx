'use client'

import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { apiPost } from '@/lib/api/client'

export interface PauseTarget {
  key: string
  name: string
  isPaused: boolean
}

/** Pauses one email for everyone, or turns it back on. The same switch as on the Automations tab. */
export function TemplatePauseDialog({
  target,
  onClose,
  onDone,
}: {
  target: PauseTarget | null
  onClose: () => void
  /** Gets the server's message. */
  onDone: (message: string) => void
}) {
  const toggle = async () => {
    if (!target) return
    const result = await apiPost<{ message: string }>(
      `/api/admin/notifications/templates/${encodeURIComponent(target.key)}/toggle-pause`,
      { paused: !target.isPaused }
    )
    if (result.ok) onDone(result.data.message)
    return result
  }

  return (
    <AdminConfirmDialog
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={target ? `${target.isPaused ? 'Resume' : 'Pause'} “${target.name}”?` : ''}
      description={
        target?.isPaused
          ? 'Learners get this email again from now on. Those who missed it while it was paused do not get it later.'
          : 'No learner gets this email until you resume it. Other emails are not affected.'
      }
      confirmLabel={target?.isPaused ? 'Resume email' : 'Pause email'}
      onConfirm={toggle}
    />
  )
}
