'use client'

import React, { useState } from 'react'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminTextarea } from '@/components/admin/ui/AdminControls'
import { AdminField } from '@/components/admin/ui/AdminField'
import { isOutOfDate } from '@/components/admin/moderation/use-row-action'
import type { ApiResult } from '@/lib/api/client'
import type { AdminFellowRequestItem } from '@/lib/admin/fellow-request-service'

/** The longest reason the server accepts. */
const MAX_LENGTH = 500

interface FellowDeclineDialogProps {
  /** The dialog is open while there is one. */
  request: AdminFellowRequestItem | null
  onClose: () => void
  finalFocus: () => HTMLElement | null
  onDecline: (request: AdminFellowRequestItem, reason: string) => Promise<ApiResult<unknown>>
}

export function FellowDeclineDialog({ request, onClose, finalFocus, onDecline }: FellowDeclineDialogProps) {
  const [reason, setReason] = useState('')
  const [seenId, setSeenId] = useState(request?.id)
  if (request && request.id !== seenId) {
    setSeenId(request.id)
    setReason('')
  }

  return (
    <AdminConfirmDialog
      open={request !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Decline ${request?.userName}’s request?`}
      description="They are told, and can ask again later."
      confirmLabel="Decline"
      tone="danger"
      finalFocus={finalFocus}
      onConfirm={async () => {
        if (!request) return
        const result = await onDecline(request, reason.trim())
        // Someone else decided first, or the request is gone: the list shows how it stands now.
        return isOutOfDate(result) ? undefined : result
      }}
    >
      <AdminField label="Reason" hint="Optional. They read this in their notification.">
        <AdminTextarea
          rows={3}
          maxLength={MAX_LENGTH}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </AdminField>
    </AdminConfirmDialog>
  )
}
