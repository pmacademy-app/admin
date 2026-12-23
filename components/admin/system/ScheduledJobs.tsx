'use client'

import React from 'react'
import { Clock, Play } from 'lucide-react'
import { howLong, howOften, JOB_STATES, RUN_NOW_EFFECT } from '@/components/admin/system/scheduled-jobs'
import { useRefreshHealth } from '@/components/admin/system/use-refresh-health'
import { AdminAlert, type AdminAlertVariant } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { CronJobHealth } from '@/lib/admin/cron-jobs'
import { formatDateTime } from '@/lib/admin/format'
import { apiPost, type ApiResult } from '@/lib/api/client'

interface JobAnswer {
  dryRun: boolean
  message: string
}

interface Outcome {
  job: string
  name: string
  variant: AdminAlertVariant
  message: string
}

/** The route's message for a run that did its work. Any other answer says why nothing was sent. */
const FINISHED = 'The job finished.'

/** 504 means the job was reached and may still finish, so it is not a failure. */
function outcomeOf({ job, name }: CronJobHealth, result: ApiResult<JobAnswer>): Outcome {
  if (!result.ok) {
    return { job, name, variant: result.error.status === 504 ? 'warning' : 'danger', message: result.error.message }
  }
  const { dryRun, message } = result.data
  return { job, name, variant: message === FINISHED && !dryRun ? 'success' : 'info', message }
}

const COLUMNS: Column<CronJobHealth>[] = [
  {
    header: 'Job',
    cell: (job) => (
      <>
        <p className="font-medium text-admin-fg">{job.name}</p>
        <p className="text-xs font-normal text-admin-fg-muted">{howOften(job)}</p>
      </>
    ),
  },
  {
    header: 'State',
    cell: (job) => <AdminStatusBadge status={job.state} label={JOB_STATES[job.state].label} tone={JOB_STATES[job.state].tone} />,
  },
  {
    header: 'Last run',
    className: 'whitespace-nowrap tabular-nums',
    cell: (job) => formatDateTime(job.lastRunAt),
  },
  {
    header: 'Took',
    className: 'whitespace-nowrap tabular-nums',
    cell: howLong,
  },
  {
    header: 'Last success',
    className: 'whitespace-nowrap tabular-nums',
    cell: (job) => formatDateTime(job.lastSuccessAt),
  },
  {
    header: 'Error',
    className: 'font-normal [overflow-wrap:anywhere] md:max-w-xs',
    cell: (job) => job.error && <span className="text-admin-danger">{job.error}</span>,
  },
]

/** When each job on the learner site last ran, and a way to run one now. */
export function ScheduledJobs({ jobs }: { jobs: CronJobHealth[] }) {
  const { refresh } = useRefreshHealth()
  const [asking, setAsking] = React.useState<CronJobHealth | null>(null)
  const [running, setRunning] = React.useState<ReadonlySet<string>>(new Set())
  const [outcomes, setOutcomes] = React.useState<readonly Outcome[]>([])

  const run = async (target: CronJobHealth) => {
    const { job } = target
    setOutcomes((shown) => shown.filter((outcome) => outcome.job !== job))
    setRunning((jobs) => new Set(jobs).add(job))
    const result = await apiPost<JobAnswer>(`/api/admin/system/cron/${job}`)
    setRunning((jobs) => new Set([...jobs].filter((other) => other !== job)))
    setOutcomes((shown) => [...shown, outcomeOf(target, result)])
    void refresh()
  }

  return (
    <AdminSection
      title="Scheduled jobs"
      icon={Clock}
      description="These run on the learner site by themselves. A job is late when it has not succeeded for twice its usual time."
    >
      {outcomes.map(({ job, name, variant, message }) => (
        <AdminAlert key={job} announce variant={variant} title={name} description={message} />
      ))}
      {running.size > 0 && (
        <p role="status" className="text-xs text-admin-fg-muted">
          Running. This can take up to a minute.
        </p>
      )}

      {jobs.length === 0 ? (
        <AdminLoadWarning message="The job history could not be read, so it is not known when the jobs last ran." />
      ) : (
        <AdminDataTable
          label="Scheduled jobs"
          columns={COLUMNS}
          data={jobs}
          keyExtractor={(job) => job.job}
          rowActions={(job) =>
            RUN_NOW_EFFECT[job.job] && (
              <AdminButton
                size="sm"
                icon={Play}
                busy={running.has(job.job)}
                aria-label={`Run now: ${job.name}`}
                onClick={() => setAsking(job)}
              >
                Run now
              </AdminButton>
            )
          }
        />
      )}

      <AdminConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking ? `Run "${asking.name}" now?` : 'Run this job now?'}
        description={asking && RUN_NOW_EFFECT[asking.job]}
        confirmLabel="Run now"
        // The dialog closes at once: a run takes up to a minute, and the row shows that it is going.
        onConfirm={() => {
          if (asking) void run(asking)
        }}
      />
    </AdminSection>
  )
}
