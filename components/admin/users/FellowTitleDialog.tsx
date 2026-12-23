'use client'

import React from 'react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { isOutOfDate } from '@/components/admin/moderation/use-row-action'
import type { AdminFellowRequestItem } from '@/lib/admin/fellow-request-service'
import { apiPost, type ApiResult } from '@/lib/api/client'

export interface FellowCandidate {
  userId: string
  name: string
  isFellow: boolean
}

const GIVES_TITLE =
  'Their public portfolio shows “Product Management Fellow at Prodily” from now on, and anyone can see it. They get an email and a notification.'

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
          : GIVES_TITLE
      }
      confirmLabel={isFellow ? 'Remove title' : 'Make Fellow'}
      tone={isFellow ? 'danger' : 'default'}
      onConfirm={save}
    />
  )
}

/** Why a yes may be too early. Null when every requirement is met. */
function requirementsNotice(request: AdminFellowRequestItem): string | null {
  const { readinessCompletedCount: done, readinessTotalCount: all, isEligible } = request
  if (done === null || isEligible === null) return 'The requirements could not be checked.'
  return isEligible ? null : `Only ${done} of ${all} requirements are met.`
}

/** Asks before a request for the title is approved. Open while there is a `request`. */
export function FellowApproveDialog({
  request,
  onClose,
  finalFocus,
  onApprove,
}: {
  request: AdminFellowRequestItem | null
  onClose: () => void
  finalFocus: () => HTMLElement | null
  onApprove: (request: AdminFellowRequestItem) => Promise<ApiResult<unknown>>
}) {
  const isFellow = request?.isFellow === true
  const notice = request && !isFellow && requirementsNotice(request)

  return (
    <AdminConfirmDialog
      open={request !== null}
      onOpenChange={(open) => !open && onClose()}
      title={isFellow ? `Close ${request.userName}’s request?` : `Make ${request?.userName} a Fellow?`}
      description={
        isFellow
          ? 'They have the title already. This only marks the request as approved. Their portfolio stays as it is and no email goes out.'
          : GIVES_TITLE
      }
      confirmLabel={isFellow ? 'Close request' : 'Make Fellow'}
      finalFocus={finalFocus}
      onConfirm={async () => {
        if (!request) return
        const result = await onApprove(request)
        // Someone else decided first, or the request is gone: the list shows how it stands now.
        return isOutOfDate(result) ? undefined : result
      }}
    >
      {notice && <AdminAlert variant="warning" title={notice} description="You can still give the title." />}
    </AdminConfirmDialog>
  )
}
