'use client'

import * as React from 'react'
import { Play } from 'lucide-react'
import { JobRun } from '@/components/admin/communications/JobRun'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { apiPost } from '@/lib/api/client'
import type { CronJobHealth } from '@/lib/admin/cron-jobs'

export type DigestType = 'daily_reminder' | 'weekly_recap'

const DIGESTS: Record<DigestType, { name: string; period: string; who: string }> = {
  daily_reminder: {
    name: 'daily reminder',
    period: 'day',
    who: 'learners with flashcards to review who have not studied today, and for whom it is reminder time right now',
  },
  weekly_recap: {
    name: 'weekly recap',
    period: 'week',
    who: 'learners who studied this week, and for whom it is recap time right now',
  },
}

/** What the server said about the last run from here. */
interface RunAnswer {
  state: 'finished' | 'running'
  queuedCount: number | null
  message: string
}

/** The last run of a digest, and a way to run it now. Running it sends real emails. */
export function DigestRun({
  type,
  job,
  blockedBecause,
}: {
  type: DigestType
  job: CronJobHealth | null
  /** Why it cannot run right now, or `null` when it can. */
  blockedBecause: string | null
}) {
  const { name, period, who } = DIGESTS[type]
  const [isAsking, setIsAsking] = React.useState(false)
  const [answer, setAnswer] = React.useState<RunAnswer | null>(null)

  const run = async () => {
    setAnswer(null)
    const result = await apiPost<RunAnswer>('/api/admin/emails/automations/run-now', { type })
    if (result.ok) setAnswer(result.data)
    return result
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <JobRun job={job} />
        <AdminButton size="sm" icon={Play} disabled={blockedBecause !== null} onClick={() => setIsAsking(true)}>
          Run the {name} now
        </AdminButton>
      </div>
      {blockedBecause && <p className="text-xs text-admin-fg-muted">{blockedBecause}</p>}
      {answer && (
        <AdminAlert
          announce
          variant={answer.state === 'finished' && answer.queuedCount ? 'success' : 'info'}
          title={answer.message}
        />
      )}
      <AdminConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={`Run the ${name} now?`}
        description={`The learner site queues a real email for ${who}. Nobody gets it twice in one ${period}. It does the same by itself every hour, so this is only needed when a run was missed.`}
        confirmLabel="Run now"
        onConfirm={run}
      />
    </div>
  )
}
