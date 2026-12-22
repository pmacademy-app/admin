'use client'

import * as React from 'react'
import { Eye } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { apiPost } from '@/lib/api/client'
import type { AdminLifecyclePreviewResponse } from '@/lib/api/contracts/admin'
import { formatNumber, pluralize } from '@/lib/admin/format'

export const LIFECYCLE_PREVIEW_PATH = '/api/admin/automations/lifecycle-preview?force=true'

function PreviewList({ title, rows }: { title: string; rows: Array<[label: string, count: number]> }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-admin-fg-muted">{title}</p>
      {rows.length === 0 ? (
        <p className="text-admin-fg-muted">Nobody</p>
      ) : (
        <dl className="space-y-1">
          {rows.map(([label, count]) => (
            <div key={label} className="flex items-baseline justify-between gap-3">
              <dt className="min-w-0 [overflow-wrap:anywhere]">{label}</dt>
              <dd className="font-medium tabular-nums">{formatNumber(count)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function PreviewResult({ result, names }: { result: AdminLifecyclePreviewResponse; names?: Record<string, string> }) {
  const named = (counts: Record<string, number>) =>
    Object.entries(counts).map(([key, count]): [string, number] => [names?.[key] ?? key, count])

  return (
    <div
      data-testid="lifecycle-preview-result"
      className="space-y-3 rounded-lg border border-admin-border bg-admin-surface-raised p-4 text-sm text-admin-fg"
    >
      <p className="text-xs leading-relaxed text-admin-fg-muted">
        This is what a run would do today, for everyone at once. Nothing was sent or saved.
        {result.paused && ' Optional email is paused, so a real run would send nothing.'}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <PreviewList title="Would get a come-back email" rows={named(result.queuedBySequence)} />
        <PreviewList title="Would get a next-step email" rows={named(result.nudges)} />
        <PreviewList
          title="Totals"
          rows={[
            ['Come-back emails', result.lifecycleQueued],
            ['Come-back emails left out on purpose', result.heldOut],
            ['Next-step emails left out on purpose', result.nudgesHeldOut],
            ['Does not match any come-back email', result.skippedNoSegment],
          ]}
        />
      </div>
      {result.nudgePagesSkipped > 0 && (
        <p className="text-xs text-admin-warning">
          {pluralize(result.nudgePagesSkipped, 'group')} of learners could not be read, so the real numbers are higher.
        </p>
      )}
    </div>
  )
}

/** Works out who today's come-back emails would go to, without sending any. */
export function AdminLifecyclePreviewButton({ names }: { names?: Record<string, string> }) {
  const [isLoading, setIsLoading] = React.useState(false)
  const [result, setResult] = React.useState<AdminLifecyclePreviewResponse | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const preview = async () => {
    setIsLoading(true)
    setError(null)
    const answer = await apiPost<AdminLifecyclePreviewResponse>(LIFECYCLE_PREVIEW_PATH)
    setIsLoading(false)
    const isDone = answer.ok && answer.data.success
    setResult(isDone ? answer.data : null)
    if (!isDone) setError((answer.ok ? answer.data.error : answer.error.message) || 'The preview did not work. Try again.')
  }

  return (
    <div className="space-y-3">
      <AdminButton size="sm" icon={Eye} busy={isLoading} onClick={() => void preview()}>
        Preview today&apos;s run (no emails sent)
      </AdminButton>
      <div aria-live="polite">
        {error && (
          <p data-testid="lifecycle-preview-error" className="text-xs text-admin-danger">
            {error}
          </p>
        )}
        {result && <PreviewResult result={result} names={names} />}
      </div>
    </div>
  )
}
