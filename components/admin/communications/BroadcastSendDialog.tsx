'use client'

import * as React from 'react'
import { EmailPreview } from '@/components/admin/communications/EmailPreview'
import { attemptSend } from '@/components/admin/communications/send-attempt'
import { SendConfirmDialog, type SendRequest } from '@/components/admin/communications/SendConfirmDialog'
import { describeSendPace } from '@/components/admin/communications/send-pace'
import { useAudienceCount } from '@/components/admin/communications/use-audience'
import { apiGet, apiPost, type ApiResult } from '@/lib/api/client'
import type { BroadcastRecord, ExecuteBroadcastResult } from '@/lib/admin/broadcast-service'
import { REPEAT_TEXT, type CampaignContent, type Repeat } from '@/lib/admin/campaign'
import type { AdminUserFilters } from '@/lib/admin/types'
import { formatNumber } from '@/lib/admin/format'

export const BROADCAST_ROUTE = '/api/admin/emails/broadcasts'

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
  /** The text of a campaign. */
  content?: CampaignContent
  /** Sending it from here ends this. */
  repeat?: Repeat | null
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
  apiPost<{ data: ExecuteBroadcastResult }>(`${BROADCAST_ROUTE}/${id}/execute`, request)

export async function readBroadcast(id: string): Promise<ApiResult<BroadcastRecord>> {
  const result = await apiGet<{ data: BroadcastRecord }>(`${BROADCAST_ROUTE}/${id}`)
  return result.ok ? { ...result, data: result.data.data } : result
}

/** Sends a saved broadcast, or goes on with one that stopped half way. */
export function BroadcastSendDialog({
  target,
  onClose,
  onSent,
  ...outcomes
}: {
  target: BroadcastTarget | null
  onClose: () => void
  onSent: (target: BroadcastTarget, result: ExecuteBroadcastResult) => void
  /** It is on its way or over, although the answer did not say so. */
  onMoved: (broadcast: BroadcastRecord) => void
  /** Closed without knowing whether it went out. */
  onUnsure: (message: string) => void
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
      noun="email"
      title={isContinuing ? 'Continue sending?' : 'Send this email?'}
      facts={[
        { label: 'Channel', value: 'Email' },
        { label: 'Broadcast', value: target?.name },
        { label: 'Template', value: target?.templateName },
        { label: 'When', value: 'Now' },
        // Zero can also mean that nobody has counted yet.
        ...(target?.alreadyQueued ? [{ label: 'Already queued', value: formatNumber(target.alreadyQueued) }] : []),
      ]}
      count={isFixed ? (target?.fixedCount ?? null) : count}
      countFailed={isFailed}
      onRetryCount={retry}
      consequence={(count) =>
        (isContinuing ? 'Nobody gets this email twice. ' : '') +
        (target?.repeat ? `It will no longer repeat ${REPEAT_TEXT[target.repeat]}. ` : '') +
        describeQueueing(count)
      }
      confirmLabel={(who) => `Send to ${who} now`}
      onConfirm={(request) =>
        attemptSend(() => executeBroadcast(target?.id ?? '', { ...request, ...target?.seen }), {
          read: () => readBroadcast(target?.id ?? ''),
          isWaiting: ({ status }) => status === 'draft' || status === 'scheduled',
        })
      }
      onDone={({ data }) => target && onSent(target, data)}
      {...outcomes}
    >
      {target && (
        <details className="rounded-lg border border-admin-border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-admin-fg">Read the email</summary>
          <div className="mt-2">
            <EmailPreview
              templateKey={target.templateKey}
              version={target.seen?.expectedTemplateUpdatedAt}
              content={target.content}
            />
          </div>
        </details>
      )}
    </SendConfirmDialog>
  )
}
