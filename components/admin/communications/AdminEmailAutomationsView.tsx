'use client'

import * as React from 'react'
import { AutomationResults } from '@/components/admin/communications/AutomationResults'
import { AutomationRow, type EmailActivity } from '@/components/admin/communications/AutomationRow'
import { EMAIL_COPY, type AutomationGroupId } from '@/components/admin/communications/automation-copy'
import { DigestRun, type DigestType } from '@/components/admin/communications/DigestRun'
import { JobRun } from '@/components/admin/communications/JobRun'
import { PauseBanner } from '@/components/admin/communications/PauseBanner'
import { SendingRoom } from '@/components/admin/communications/SendingRoom'
import { isEmailOn, useAutomations } from '@/components/admin/communications/use-automations'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminLifecycleMetrics } from '@/lib/admin/communications-service'
import type { CronJobHealth } from '@/lib/admin/cron-jobs'
import type { EmailBudget } from '@/lib/admin/email-budget'
import type { EmailAutomationKey, EmailAutomationsState } from '@/lib/notifications/automations/types'

interface Group {
  id: AutomationGroupId
  title: string
  description: string
  /** The job on the learner site that sends the whole group. */
  job?: string
}

const GROUPS: readonly Group[] = [
  { id: 'digests', title: 'Reminders and recaps', description: 'They bring learners back to what they already started.' },
  {
    id: 'comeback',
    title: 'Come-back emails',
    description: 'For people who joined or stopped. They go out at the learner’s own reminder hour.',
    job: 'lifecycle',
  },
  {
    id: 'nudges',
    title: 'Next steps',
    description: 'For learners who earned something and did not use it yet.',
    job: 'lifecycle',
  },
  { id: 'milestones', title: 'Milestones', description: 'Sent the moment a learner finishes or earns something.' },
  { id: 'account', title: 'Account', description: 'Emails people need to get in and get started.' },
  { id: 'internal', title: 'For you', description: 'Goes only to the address set as OWNER_SUMMARY_EMAIL on the learner site.', job: 'lifecycle' },
]

const DIGESTS: Partial<Record<EmailAutomationKey, { type: DigestType; job: string }>> = {
  'learning.daily_reminder': { type: 'daily_reminder', job: 'daily-reminder' },
  'learning.weekly_recap': { type: 'weekly_recap', job: 'weekly-recap' },
}

export interface AdminEmailAutomationsViewProps {
  automations: EmailAutomationsState
  /** The jobs of the learner site, or `null` when they could not be read. */
  jobs: CronJobHealth[] | null
  /** What each email did lately, by key. A missing one could not be counted. */
  activity: Record<string, EmailActivity>
  metrics: AdminLifecycleMetrics | null
  /** The daily allowance, or `null` when it could not be read. */
  budget: EmailBudget | null
}

/** Every email that goes out by itself: who gets it, whether it is on, and when it last ran. */
export function AdminEmailAutomationsView({
  automations: loaded,
  jobs,
  activity,
  metrics,
  budget,
}: AdminEmailAutomationsViewProps) {
  const { state, busyKey, switchEmail, setPaused } = useAutomations(loaded)
  const isUnknown = Boolean(state.settingsFailed)
  const jobOf = (name: string) => jobs?.find(({ job }) => job === name) ?? null

  const blockedBecause = (key: EmailAutomationKey): string | null => {
    if (isUnknown) return 'It can run once the settings can be read again.'
    if (state.globalPause) return 'It cannot run while all optional email is paused.'
    return isEmailOn(state, key) ? null : 'Switch it on to run it.'
  }

  return (
    <div className="space-y-6">
      <PauseBanner isPaused={state.globalPause} isUnknown={isUnknown} setPaused={setPaused} />

      {GROUPS.map(({ id, title, description, job }) => (
        <AdminSection key={id} title={title} description={description}>
          {job && <JobRun job={jobOf(job)} />}
          <ul className="divide-y divide-admin-border">
            {state.automations
              .filter(({ key }) => EMAIL_COPY[key].group === id)
              .map((automation) => {
                const { key } = automation
                const digest = DIGESTS[key]
                return (
                  <AutomationRow
                    key={key}
                    automation={automation}
                    isOn={isEmailOn(state, key)}
                    isUnknown={isUnknown}
                    isBusy={busyKey === key}
                    activity={activity[key] ?? null}
                    onSwitch={(enabled) => void switchEmail(key, enabled)}
                  >
                    {digest && <DigestRun type={digest.type} job={jobOf(digest.job)} blockedBecause={blockedBecause(key)} />}
                  </AutomationRow>
                )
              })}
          </ul>
        </AdminSection>
      ))}

      <AutomationResults metrics={metrics} />
      <SendingRoom budget={budget} />
    </div>
  )
}
