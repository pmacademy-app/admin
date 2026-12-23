import React from 'react'
import { DoorOpen, FlaskConical, Scissors, Trophy } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { ExperimentComparison } from '@/components/admin/analytics/ExperimentComparison'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { RecordList, RecordRow } from '@/components/admin/users/detail-rows'
import type { AdminTone } from '@/components/admin/ui/tones'
import type { ExperimentReadout, ExperimentRunState } from '@/lib/admin/experiment-readout-service'
import { formatDateTime, pluralize } from '@/lib/admin/format'

const STATES: Record<ExperimentRunState, { label: string; tone: AdminTone }> = {
  running: { label: 'Running', tone: 'success' },
  rolled_out: { label: 'On for everyone', tone: 'info' },
  off: { label: 'Off', tone: 'neutral' },
  unknown: { label: 'Not known here', tone: 'neutral' },
}

const RUNNING = 'Some learners get the change and some do not. The results are below.'
const UNKNOWN = 'The learner site switches this on or off, and this panel cannot read its setting.'

type ExperimentKey = 'recut' | 'moduleEntry' | 'capstoneThreshold'

const EXPERIMENTS: Record<ExperimentKey, { title: string; states: Record<ExperimentRunState, string> }> = {
  recut: {
    title: 'Shorter lessons',
    states: {
      running: RUNNING,
      rolled_out: 'Every learner gets the shorter lesson with an optional deep dive.',
      off: 'Every learner gets the full lesson and quiz.',
      unknown: UNKNOWN,
    },
  },
  moduleEntry: {
    title: 'Start any module',
    states: {
      running: RUNNING,
      rolled_out: 'Every learner can start with any module.',
      off: 'Every learner takes the modules in order.',
      unknown: UNKNOWN,
    },
  },
  capstoneThreshold: {
    title: 'Earlier capstone',
    states: {
      running: RUNNING,
      rolled_out: 'Every new learner can send in a capstone before finishing 8 lessons of its module.',
      off: 'Every learner needs 8 lessons of a module before its capstone.',
      unknown: UNKNOWN,
    },
  },
}

const share = (value: number) => `${(value * 100).toFixed(1)}%`
const average = (value: number) => value.toFixed(2)

const LESSONS_IN_30_DAYS = {
  label: 'Lessons finished per learner',
  hint: 'In the first 30 days after signing up',
  get: (group: { meanLessonsCompletedD30: number }) => group.meanLessonsCompletedD30,
  format: average,
}
const FINISHED_A_LESSON = {
  label: 'Finished at least one lesson',
  get: (group: { firstLessonCompletionRate: number }) => group.firstLessonCompletionRate,
  format: share,
}

function whichRun(status: ExperimentReadout['status']): string {
  const keys = Object.keys(EXPERIMENTS) as ExperimentKey[]
  const running = keys.filter((key) => status[key].running).map((key) => EXPERIMENTS[key].title)
  if (running.length > 0) return `${running.join(' and ')}. The results are below.`
  const unknown = keys.filter((key) => status[key].state === 'unknown').length
  if (unknown === keys.length) return 'This panel cannot tell. The learner site holds the settings and does not share them.'
  return unknown > 0 ? `None that this panel can see. It cannot read the setting of ${pluralize(unknown, 'experiment')}.` : 'None right now.'
}

/** The state of the three experiments, and both groups of each one that is running. */
export function ExperimentReadoutView({ data }: { data: ExperimentReadout }) {
  if (data.failed) return <AdminErrorState title="The experiments could not be loaded" />
  const { recut, moduleEntry, capstoneThreshold } = data

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="Which experiments are running?"
        answer={whichRun(data.status)}
        note={
          `Checked ${formatDateTime(data.generatedAt)}` +
          (data.populationSize === null ? '.' : `, with ${pluralize(data.populationSize, 'learner')}.`) +
          ' Checked again after 5 minutes.'
        }
      />

      <AdminSection title="All experiments" icon={FlaskConical}>
        <RecordList>
          {(Object.keys(EXPERIMENTS) as ExperimentKey[]).map((key) => {
            const { state } = data.status[key]
            return (
              <RecordRow key={key} title={EXPERIMENTS[key].title} detail={EXPERIMENTS[key].states[state]}>
                <AdminStatusBadge status={state} label={STATES[state].label} tone={STATES[state].tone} />
              </RecordRow>
            )
          })}
        </RecordList>
      </AdminSection>

      {recut && (
        <ExperimentComparison
          title={EXPERIMENTS.recut.title}
          icon={Scissors}
          control={recut.control}
          treatment={recut.treatment}
          main={LESSONS_IN_30_DAYS}
          mainInWords="lessons per learner"
          others={[
            { label: 'Lessons finished per learner, all time', get: (group) => group.meanLessonsCompleted, format: average },
            FINISHED_A_LESSON,
            { label: 'Opened a deep dive', get: (group) => group.deepDiveOpenRate, format: share },
          ]}
        />
      )}

      {moduleEntry && (
        <ExperimentComparison
          title={EXPERIMENTS.moduleEntry.title}
          icon={DoorOpen}
          control={moduleEntry.control}
          treatment={moduleEntry.treatment}
          main={LESSONS_IN_30_DAYS}
          mainInWords="lessons per learner"
          others={[
            FINISHED_A_LESSON,
            { label: 'Finished module 1', get: (group) => group.module1CompletionRate, format: share },
            { label: 'Opened more than one module', get: (group) => group.moduleSwitchRate, format: share },
          ]}
        />
      )}

      {capstoneThreshold && (
        <ExperimentComparison
          title={EXPERIMENTS.capstoneThreshold.title}
          icon={Trophy}
          control={capstoneThreshold.control}
          treatment={capstoneThreshold.treatment}
          main={{ label: 'Sent in the first capstone', get: (group) => group.capstone1SubmissionRate, format: share }}
          mainInWords="of learners sent in the first capstone"
          others={[
            { label: 'Lessons needed before the capstone', get: (group) => group.requiredLessons, format: String },
            { label: 'Finished that many lessons', get: (group) => group.eligibilityRate, format: share },
            { label: 'Began the first capstone', get: (group) => group.capstone1StartRate, format: share },
            { label: 'Got a review for it', get: (group) => group.capstone1ReviewRate, format: share },
            { label: 'Sent in any capstone', get: (group) => group.anyCapstoneSubmissionRate, format: share },
            LESSONS_IN_30_DAYS,
          ]}
        />
      )}
    </div>
  )
}
