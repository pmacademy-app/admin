import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminTone } from '@/components/admin/ui/tones'
import type { CronJobHealth } from '@/lib/admin/cron-jobs'
import { formatDateTime } from '@/lib/admin/format'

function describeRun(job: CronJobHealth | null): { label: string; tone: AdminTone; text: string } {
  if (!job) return { label: 'Unknown', tone: 'warning', text: 'The last run could not be read.' }
  switch (job.state) {
    case 'failed':
      return { label: 'Failed', tone: 'danger', text: `The last run failed, ${formatDateTime(job.lastRunAt)}.` }
    case 'stale':
      return {
        label: 'Late',
        tone: 'warning',
        text: `It should run every hour. The last run was ${formatDateTime(job.lastRunAt)}.`,
      }
    case 'ok':
      return { label: 'On time', tone: 'success', text: `Last run ${formatDateTime(job.lastRunAt)}. It runs every hour.` }
    default:
      return { label: 'No run yet', tone: 'neutral', text: 'The learner site has not reported a run yet.' }
  }
}

/** When the learner site last looked for people who should get these emails. `null` when unread. */
export function JobRun({ job }: { job: CronJobHealth | null }) {
  const { label, tone, text } = describeRun(job)
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <AdminStatusBadge status={job?.state ?? 'unknown'} label={label} tone={tone} />
      <p className="text-xs tabular-nums text-admin-fg-muted">{text}</p>
      {job?.state === 'failed' && job.error && (
        <p className="basis-full text-xs text-admin-fg-muted [overflow-wrap:anywhere]">Reported: {job.error}</p>
      )}
    </div>
  )
}
