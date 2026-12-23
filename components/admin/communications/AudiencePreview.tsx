'use client'

import * as React from 'react'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { people } from '@/components/admin/communications/send-problem'
import {
  useAudienceCount,
  useAudienceSample,
  useSettled,
  type AudienceRequest,
} from '@/components/admin/communications/use-audience'

const LEFT_OUT = {
  email: 'People who unsubscribed or turned these emails off are already left out.',
  'in-app': 'People who turned these notifications off are left out when it is sent.',
} as const

/** How many people get the message, and some of them by name, to check the filters did what was meant. */
export function AudiencePreview({
  request,
  warningFor,
}: {
  request: AudienceRequest | null
  /** Shown as soon as the number is known, when this many people is a problem. */
  warningFor?: (count: number) => React.ReactNode
}) {
  const settled = useSettled(request)
  const isCurrent = JSON.stringify(settled) === JSON.stringify(request)
  // Without a question in between, filters that are put back would show their old number again.
  const asked = isCurrent ? settled : null
  const { count: shown, isFailed, retry } = useAudienceCount(asked)
  const { sample, isFailed: isSampleFailed, retry: retrySample } = useAudienceSample(asked)

  if (!request) return null

  if (isFailed) {
    return <AdminLoadWarning message="The number of people could not be read." onRetry={retry} />
  }

  return (
    <section aria-label="Who gets it" className="rounded-lg border border-admin-border bg-admin-surface-raised p-4">
      <div role="status">
        {shown === null ? (
          <p className="text-sm font-semibold leading-7 text-admin-fg-muted">Counting…</p>
        ) : (
          <p className="text-lg font-semibold leading-7 tabular-nums text-admin-fg">
            {shown === 0 ? 'Nobody matches' : `${people(shown)} right now`}
          </p>
        )}
      </div>
      <p className="text-xs leading-relaxed text-admin-fg-muted">
        {shown === 0 ? 'Remove a filter to reach someone.' : LEFT_OUT[request.channel]}
      </p>

      {shown !== null && warningFor?.(shown)}

      {shown !== 0 && (
        <div className="mt-3 border-t border-admin-border pt-3">
          {isSampleFailed ? (
            <AdminLoadWarning message="Example people could not be read." onRetry={retrySample} />
          ) : sample ? (
            <>
              <p className="text-xs font-medium text-admin-fg-muted">
                {shown !== null && shown > sample.length ? `${sample.length} of them` : 'Who they are'}
              </p>
              <ul className="mt-1.5 grid gap-x-6 gap-y-1 sm:grid-cols-2">
                {sample.map((person) => (
                  <li key={person.id} className="min-w-0 truncate text-xs text-admin-fg-muted">
                    <span className="font-medium text-admin-fg">{person.name || 'No name'}</span> {person.email}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <AdminSkeleton className="h-12" />
          )}
        </div>
      )}
    </section>
  )
}
