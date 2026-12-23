'use client'

import * as React from 'react'
import { attemptSend } from '@/components/admin/communications/send-attempt'
import { SendConfirmDialog, type SendRequest } from '@/components/admin/communications/SendConfirmDialog'
import { useAudienceCount } from '@/components/admin/communications/use-audience'
import { apiGet, apiPost, type ApiResult } from '@/lib/api/client'
import type { ExecuteInAppResult, InAppBroadcastItem } from '@/lib/admin/in-app-manager-service'
import { formatNumber } from '@/lib/admin/format'

export const NOTE_ROUTE = '/api/admin/notifications/in-app'

export const NOTE_CONSEQUENCE =
  'It shows up in their inbox on the learner site right away and stays there for 45 days. You can still correct the text later, but you cannot take it back.'

/** What sending needs to know about a saved note. */
export type SendableNote = Pick<
  InAppBroadcastItem,
  'id' | 'title' | 'body' | 'status' | 'totalDelivered' | 'audience' | 'targetUserId' | 'targetCohortId' | 'recipientFilters'
> & {
  /** What was on screen: the server refuses when someone edited the note since. Left out after a send from here. */
  updatedAt?: string
}

export const executeNote = (id: string, request: SendRequest & { expectedUpdatedAt?: string }) =>
  apiPost<ExecuteInAppResult>(`${NOTE_ROUTE}/${id}/execute`, request)

export async function readNote(id: string): Promise<ApiResult<InAppBroadcastItem>> {
  const result = await apiGet<{ item: InAppBroadcastItem }>(`${NOTE_ROUTE}/${id}`)
  return result.ok ? { ...result, data: result.data.item } : result
}

/** Sends a saved in-app note, or goes on with one that stopped half way. */
export function NoteSendDialog({
  note,
  onClose,
  onSent,
  ...outcomes
}: {
  note: SendableNote | null
  onClose: () => void
  onSent: (note: SendableNote, result: ExecuteInAppResult) => void
  /** It is on its way or over, although the answer did not say so. */
  onMoved: (note: InAppBroadcastItem) => void
  /** Closed without knowing whether it went out. */
  onUnsure: (message: string) => void
  /** The note was edited since the list was loaded. */
  onContentChanged: (message: string) => void
}) {
  const { count, isFailed, retry } = useAudienceCount(
    note && {
      channel: 'in-app',
      audience: note.audience,
      targetUserId: note.targetUserId,
      targetCohortId: note.targetCohortId,
      recipientFilters: note.recipientFilters,
    }
  )
  const isContinuing = Boolean(note && ['sending', 'failed'].includes(note.status))

  return (
    <SendConfirmDialog
      open={note !== null}
      onOpenChange={(open) => !open && onClose()}
      noun="note"
      title={isContinuing ? 'Continue sending?' : 'Send this note?'}
      facts={[
        { label: 'Channel', value: 'In-app note' },
        { label: 'Title', value: note?.title },
        { label: 'Text', value: note?.body },
        { label: 'When', value: 'Now' },
        // Zero can also mean that nobody has counted yet.
        ...(note?.totalDelivered ? [{ label: 'Already delivered', value: formatNumber(note.totalDelivered) }] : []),
      ]}
      count={count}
      countFailed={isFailed}
      onRetryCount={retry}
      consequence={() => (isContinuing ? 'Nobody gets this note twice. ' : '') + NOTE_CONSEQUENCE}
      confirmLabel={(who) => `Send to ${who} now`}
      onConfirm={(request) =>
        attemptSend(() => executeNote(note?.id ?? '', { ...request, expectedUpdatedAt: note?.updatedAt }), {
          read: () => readNote(note?.id ?? ''),
          isWaiting: ({ status }) => ['draft', 'scheduled', 'paused'].includes(status),
        })
      }
      onDone={(result) => note && onSent(note, result)}
      {...outcomes}
    />
  )
}
