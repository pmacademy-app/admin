'use client'

import React from 'react'
import { Activity, Flame, Shield, Users } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { LearnerStates } from '@/components/admin/analytics/LearnerStates'
import { WeeklyLearners } from '@/components/admin/analytics/Measurement'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { BarList, toLargest } from '@/components/admin/dashboard/BarList'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminLearnerActivityChartLazy as AdminLearnerActivityChart } from '@/components/admin/ui/charts-lazy'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminLearnerDemographics, AdminLevelDistribution, AdminStreakBucket } from '@/lib/admin/types'

const people = (count: number) => pluralize(count, 'person', 'people')

function Streaks({ buckets }: { buckets: AdminStreakBucket[] }) {
  if (buckets.length === 0) return <AdminErrorState title="The streaks could not be loaded" className="py-10" />
  const length = toLargest(buckets.map((bucket) => bucket.count))
  return (
    <BarList
      label="People by streak"
      rows={buckets.map(({ bucket, count }) => ({
        key: bucket,
        label: bucket === '0 days' ? 'No streak' : bucket,
        value: people(count),
        length: length(count),
      }))}
    />
  )
}

function Levels({ levels }: { levels: AdminLevelDistribution[] }) {
  if (levels.length === 0) return <AdminErrorState title="The levels could not be loaded" className="py-10" />
  return (
    <BarList
      label="People by level"
      rows={levels.map((level) => ({
        key: String(level.level),
        label: level.label,
        value: people(level.count),
        note: `${level.percentage}%`,
        length: level.percentage,
      }))}
    />
  )
}

function NewAndReturning({ data }: { data: AdminLearnerDemographics }) {
  const all = data.newLearners + data.returningLearners
  const row = (key: string, label: string, count: number, hint: string) => {
    const share = all > 0 ? Math.round((count / all) * 100) : 0
    return { key, label, value: people(count), note: `${share}%`, length: share, hint }
  }
  return (
    <BarList
      label="New and returning learners"
      rows={[
        row('new', 'New', data.newLearners, 'Earned their first XP in this period.'),
        row('returning', 'Returning', data.returningLearners, 'Had earned XP before this period too.'),
      ]}
    />
  )
}

export function AnalyticsLearnersTab({ data, range, read }: { data: AdminLearnerDemographics } & TabContext) {
  const active = `${pluralize(data.activeLearners, 'learner')} earned XP ${range.during}`
  const splitIsKnown = read(data.newLearners + data.returningLearners) !== null

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="Who is learning?"
        answer={
          read(data.activeLearners) === null
            ? null
            : data.activeLearners === 0
              ? `Nobody earned XP ${range.during}.`
              : splitIsKnown
                ? `${active}: ${formatNumber(data.newLearners)} for the first time, ${formatNumber(data.returningLearners)} who had learned before.`
                : `${active}.`
        }
        note={`Counted: ${range.dates}.`}
      />

      <AdminLearnerActivityChart data={data.growthSeries} />

      <LearnerStates weeks={data.stateWeeks ?? null} />

      <WeeklyLearners weeks={data.weeklyTotals ?? null} />

      <section aria-labelledby="active-now" className="space-y-3">
        <div>
          <h2 id="active-now" className="text-sm font-semibold text-admin-fg">
            Active up to this minute
          </h2>
          <p className="mt-0.5 text-xs text-admin-fg-muted">
            Learners who earned XP, counted back from now. The period above does not change these.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
          <AdminKpiCard title="Last 24 hours" value={read(data.dau)} icon={Activity} className="max-sm:col-span-2" />
          <AdminKpiCard title="Last 7 days" value={read(data.wau)} icon={Activity} />
          <AdminKpiCard title="Last 30 days" value={read(data.mau)} icon={Activity} />
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <AdminSection title="New and returning learners" description={`Everyone who earned XP, ${range.dates}.`} icon={Users}>
            {splitIsKnown ? (
              <NewAndReturning data={data} />
            ) : (
              <AdminErrorState title="New and returning learners could not be loaded" className="py-10" />
            )}
          </AdminSection>
          <AdminSection title="Streaks" description="Days in a row a person has learned, as of now." icon={Flame}>
            <Streaks buckets={data.streakDistribution} />
          </AdminSection>
        </div>
        <AdminSection title="Levels" description="Everyone who signed up, by the level they are on now." icon={Shield}>
          <Levels levels={data.levelDistribution} />
        </AdminSection>
      </div>
    </div>
  )
}
