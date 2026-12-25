'use client'

import * as React from 'react'
import { Eye } from 'lucide-react'
import { emailName } from '@/components/admin/communications/automation-copy'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { apiPost } from '@/lib/api/client'
import type { AdminLifecyclePreviewResponse } from '@/lib/api/contracts/admin'
import { formatNumber, pluralize } from '@/lib/admin/format'

export const LIFECYCLE_PREVIEW_PATH = '/api/admin/automations/lifecycle-preview?force=true'

function PreviewList({ title, counts, off }: { title: string; counts: Record<string, number>; off: string[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-admin-fg-muted">{title}</p>
      <dl className="space-y-1">
        {Object.entries(counts).map(([key, count]) => (
          <div key={key} className="flex items-baseline justify-between gap-3">
            <dt className="min-w-0 [overflow-wrap:anywhere]">{emailName(key)}</dt>
            <dd className="text-right font-medium tabular-nums">
              {off.includes(key) ? `off now, would reach ${formatNumber(count)}` : formatNumber(count)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function PreviewResult({ result }: { result: AdminLifecyclePreviewResponse }) {
  return (
    <div
      data-testid="lifecycle-preview-result"
      className="space-y-3 rounded-lg border border-admin-border bg-admin-surface-raised p-4 text-sm text-admin-fg"
    >
      <p className="text-xs leading-relaxed text-admin-fg-muted">
        This is what a run would do today, for everyone at once. Nothing was sent or saved.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <PreviewList title="Would get a come-back email" counts={result.queuedBySequence} off={result.switchedOff} />
        <PreviewList title="Would get a next-step email" counts={result.nudges} off={result.switchedOff} />
      </div>
      {result.skippedFrequencyCapped > 0 && (
        <p className="text-xs text-admin-fg-muted">
          Left out because of the email limit: {pluralize(result.skippedFrequencyCapped, 'learner')}.
        </p>
      )}
      {(!result.complete || result.pagesSkipped > 0) && (
        <p className="text-xs text-admin-warning">
          This count is not complete, because not all learners could be checked. The real numbers may be higher.
        </p>
      )}
    </div>
  )
}

/** Works out who today's come-back emails would go to, without sending any. */
export function AdminLifecyclePreviewButton() {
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
        {result && <PreviewResult result={result} />}
      </div>
    </div>
  )
}
