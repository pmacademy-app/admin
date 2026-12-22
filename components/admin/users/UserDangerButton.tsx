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
  onDone: () => void
}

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

  return (
    <>
      <AdminButton size="sm" {...button} onClick={() => setOpen(true)}>
        {label}
      </AdminButton>
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        confirmLabel={confirmLabel}
        confirmText={email}
        tone="danger"
        onConfirm={async () => {
          const result = await run()
          if (result.ok) {
            toast(doneMessage, 'success')
            onDone()
          }
          return result
        }}
      />
    </>
  )
}
