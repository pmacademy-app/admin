'use client'

import * as React from 'react'
import { EmailPreview } from '@/components/admin/communications/EmailPreview'
import { SendConfirmDialog, type SendRequest } from '@/components/admin/communications/SendConfirmDialog'
import { describeSendPace } from '@/components/admin/communications/send-pace'
import { useAudienceCount } from '@/components/admin/communications/use-audience'
import { apiPost } from '@/lib/api/client'
import type { ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import type { AdminUserFilters } from '@/lib/admin/types'
import { formatNumber } from '@/lib/admin/format'

/** What was on screen. The server refuses when someone edited the broadcast or its template since. */
export interface SeenVersions {
  expectedUpdatedAt?: string
  /** `null` for a built-in text nobody edited. */
  expectedTemplateUpdatedAt?: string | null
}

export interface BroadcastTarget {
  id: string
  name: string
  templateKey: string
  templateName: string
  filters: AdminUserFilters
  /** The number of people once it is fixed: from scheduling or the first send on. */
  fixedCount: number | null
  /** `null` before the first send. */
  alreadyQueued: number | null
  /** Left out for a broadcast this screen just worked on itself. */
  seen?: SeenVersions
}

export const describeQueueing = (count: number) =>
  `The emails go into the queue now. ${describeSendPace(count)} You can stop the ones still waiting, not the ones that went out.`

export const executeBroadcast = (id: string, request: SendRequest & SeenVersions) =>
  apiPost<{ data: ExecuteBroadcastResult }>(`/api/admin/emails/broadcasts/${id}/execute`, request)

/** Sends a saved broadcast, or goes on with one that stopped half way. */
export function BroadcastSendDialog({
  target,
  onClose,
  onSent,
  onContentChanged,
}: {
  target: BroadcastTarget | null
  onClose: () => void
  onSent: (target: BroadcastTarget, result: ExecuteBroadcastResult) => void
  /** The broadcast or its template was edited since the list was loaded. */
  onContentChanged: (message: string) => void
}) {
  const isFixed = target?.fixedCount !== null
  const { count, isFailed, retry } = useAudienceCount(
    target && !isFixed ? { channel: 'email', filters: target.filters, templateKey: target.templateKey } : null
  )
  const isContinuing = target !== null && target.alreadyQueued !== null

  return (
    <SendConfirmDialog
      open={target !== null}
      onOpenChange={(open) => !open && onClose()}
      title={isContinuing ? 'Continue sending?' : 'Send this email?'}
      facts={[
        { label: 'Channel', value: 'Email' },
        { label: 'Broadcast', value: target?.name },
        { label: 'Template', value: target?.templateName },
        { label: 'When', value: 'Now' },
        ...(isContinuing ? [{ label: 'Already queued', value: formatNumber(target?.alreadyQueued) }] : []),
      ]}
      count={isFixed ? (target?.fixedCount ?? null) : count}
      countFailed={isFailed}
      onRetryCount={retry}
      consequence={(count) => (isContinuing ? 'Nobody gets this email twice. ' : '') + describeQueueing(count)}
      confirmLabel={(who) => `Send to ${who} now`}
      onConfirm={(request) => executeBroadcast(target?.id ?? '', { ...request, ...target?.seen })}
      onDone={({ data }) => target && onSent(target, data)}
      onContentChanged={onContentChanged}
    >
      {target && (
        <details className="rounded-lg border border-admin-border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-admin-fg">Read the email</summary>
          <div className="mt-2">
            <EmailPreview templateKey={target.templateKey} version={target.seen?.expectedTemplateUpdatedAt} />
          </div>
        </details>
      )}
    </SendConfirmDialog>
  )
}
