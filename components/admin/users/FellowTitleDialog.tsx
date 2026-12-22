'use client'

import React from 'react'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { apiPost } from '@/lib/api/client'

export interface FellowCandidate {
  userId: string
  name: string
  isFellow: boolean
}

/** Asks before giving or removing the Fellow title, then does it. Open while there is a `person`. */
export function FellowTitleDialog({
  person,
  onClose,
  onSaved,
}: {
  person: FellowCandidate | null
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useAdminToast()
  const { userId = '', name = '', isFellow = false } = person ?? {}

  const save = async () => {
    const result = await apiPost(`/api/admin/users/${userId}/fellow-status`, { isFellow: !isFellow })
    if (result.ok) {
      toast(isFellow ? `${name} is no longer a Fellow` : `${name} is now a Fellow`, 'success')
      onSaved()
    }
    return result
  }

  return (
    <AdminConfirmDialog
      open={person !== null}
      onOpenChange={(open) => !open && onClose()}
      title={isFellow ? `Remove the Fellow title from ${name}?` : `Make ${name} a Fellow?`}
      description={
        isFellow
          ? 'The title disappears from their public portfolio.'
          : 'Their public portfolio shows “Product Management Fellow at Prodily” from now on.'
      }
      confirmLabel={isFellow ? 'Remove title' : 'Make Fellow'}
      tone={isFellow ? 'danger' : 'default'}
      onConfirm={save}
    />
  )
}
