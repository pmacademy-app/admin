'use client'

import React from 'react'
import Link from 'next/link'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { GroupSwitch, PagedTable, nameColumn, numberColumn, useGroup } from '@/components/admin/analytics/TrafficParts'
import { BarList, toLargest } from '@/components/admin/dashboard/BarList'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { formatDateKey, formatNumber } from '@/lib/admin/format'
import {
  VISITS_FROM,
  periodsBetween,
  sinceText,
  visitsText,
  type AdminTrafficData,
  type JourneyData,
  type JourneyDay,
} from '@/lib/admin/traffic'

interface Stage {
  label: string
  text: string
  /** Null unless the number covers every day asked for, so it can be compared. */
  count: number | null
}

const LABELS = [
  'Visits started',
  'Opened the sign-up page',
  'Signed up',
  'Finished onboarding',
  'Opened a first lesson',
  'Finished a first lesson',
] as const

/** The six stages for the days `from` to `to`. */
function stagesFor(journey: JourneyData, from: string, to: string): Stage[] {
  const within = <T extends { date: string }>(days: readonly T[]) => days.filter((day) => day.date >= from && day.date <= to)
  const cohort = within(journey.days)
  const people = (key: 'signedUp' | 'onboarded' | 'opened' | 'finished') => cohort.reduce((sum, day) => sum + day[key], 0)
  const views = journey.views === 'missing' ? null : within(journey.views)
  const landings = views?.reduce((sum, day) => sum + day.landings, 0) ?? 0
  const signupViews = views?.reduce((sum, day) => sum + day.signupViews, 0) ?? 0
  const viewsFrom = views ? journey.firstViewDay : null

  const counted: Stage[] = [
    {
      label: LABELS[0],
      text: views ? visitsText(landings, from, to) : 'Not recorded',
      count: views && from >= VISITS_FROM ? landings : null,
    },
    {
      label: LABELS[1],
      text: sinceText(signupViews, from, to, viewsFrom),
      // Earlier views left out visitors who refused cookies, so they are shown but not compared.
      count: viewsFrom !== null && from >= viewsFrom && from >= VISITS_FROM ? signupViews : null,
    },
  ]
  return [
    ...counted,
    ...(['signedUp', 'onboarded', 'opened', 'finished'] as const).map((key, index) => {
      const count = people(key)
      return { label: LABELS[index + 2], text: formatNumber(count), count }
    }),
  ]
}

/** "40%" of the stage before, or null when either number cannot be compared. */
function ofBefore(stages: Stage[], index: number): number | null {
  const [before, count] = [stages[index - 1]?.count, stages[index].count]
  return before && count !== null ? Math.round((count / before) * 100) : null
}

function biggestDrop(stages: Stage[]): string {
  const drops = stages
    .map((stage, index) => ({ index, kept: ofBefore(stages, index) }))
    .filter((drop): drop is { index: number; kept: number } => drop.kept !== null && drop.kept < 100)
  if (drops.length === 0) return 'There is no drop to compare in this period.'
  const worst = drops.reduce((a, b) => (b.kept < a.kept ? b : a))
  const name = (index: number) => stages[index].label.toLowerCase()
  return `The biggest drop is from "${name(worst.index - 1)}" to "${name(worst.index)}": the second number is ${worst.kept}% of the first.`
}

function TourSection({ days }: { days: JourneyDay[] }) {
  const add = (key: keyof JourneyDay['tour']) => days.reduce((sum, day) => sum + day.tour[key], 0)
  const steps = new Map<number, number>()
  for (const day of days) {
    for (const [step, count] of Object.entries(day.skippedAt)) steps.set(Number(step), (steps.get(Number(step)) ?? 0) + count)
  }
  const rows = [
    ['Finished', add('finished')],
    ['Skipped', add('skipped')],
    ['Opened, not finished or skipped', add('opened')],
    ['Not opened', add('notOpened')],
    ['Not recorded', add('notRecorded')],
  ] as const
  const length = toLargest(rows.map(([, count]) => count))
  const stepRows = [...steps].sort(([a], [b]) => a - b)
  const stepLength = toLargest(stepRows.map(([, count]) => count))

  return (
    <AdminSection title="Quick tour" description="People who signed up in this period. Not recorded: they signed up before the tour was saved.">
      <BarList label="Quick tour" rows={rows.map(([label, count]) => ({ key: label, label, value: formatNumber(count), length: length(count) }))} />
      {stepRows.length > 0 && (
        <>
          <h3 className="text-sm font-semibold text-admin-fg">Skipped at which step</h3>
          <BarList
            label="Skipped at which step"
            rows={stepRows.map(([step, count]) => ({
              key: String(step),
              label: step ? `Step ${step}` : 'Step not recorded',
              value: formatNumber(count),
              length: stepLength(count),
            }))}
          />
        </>
      )}
    </AdminSection>
  )
}

function JourneyBody({ journey, traffic }: { journey: JourneyData; traffic: AdminTrafficData }) {
  const { from, to, today } = traffic
  const [group, setGroup] = useGroup(from, to)
  const stages = stagesFor(journey, from, to)
  const length = toLargest(stages.map((stage) => stage.count ?? 0))
  const periodRows = periodsBetween(from, to, today, group)
    .map((period) => ({
      ...period,
      stages: stagesFor(journey, period.from, period.to),
    }))
    .reverse()
  type Row = (typeof periodRows)[number]

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="Where do people drop off?"
        answer={biggestDrop(stages)}
        note={`Counted: ${formatDateKey(from)} to ${formatDateKey(to)}, India time.`}
      />
      {journey.views === 'missing' && <AdminLoadWarning message="Page views are not collected yet." />}

      <AdminSection
        title="From a visit to a first lesson"
        description="The first two are visits and views, not people. From Signed up on, it follows the people who signed up in this period, up to today."
      >
        <BarList
          label="Journey"
          rows={stages.map((stage, index) => {
            const kept = ofBefore(stages, index)
            return {
              key: stage.label,
              label: `${index + 1}. ${stage.label}`,
              value: stage.text,
              note: kept === null ? undefined : `${kept}% of the stage before`,
              length: stage.count === null ? 0 : length(stage.count),
            }
          })}
        />
        {from < VISITS_FROM && (
          <p className="text-xs text-admin-fg-muted">
            Before {formatDateKey(VISITS_FROM)}, visits were not recorded, and sign-up page views come from Google Analytics, which
            counts only visitors who accepted cookies. So stages 1 to 3 are not compared for this period.
          </p>
        )}
        <p className="text-xs text-admin-fg-muted">
          Percentages between stages 1, 2 and 3 compare two counts, not the same people, so they can pass 100%.
        </p>
        <Link href="/admin/analytics/funnel" className="inline-block text-xs font-semibold text-admin-accent underline">
          Open the Activation funnel
        </Link>
      </AdminSection>

      <AdminSection title={`Journey by ${group}`} actions={<GroupSwitch value={group} onChange={setGroup} />}>
        <PagedTable
          key={group}
          label={`Journey by ${group}`}
          columns={[
            nameColumn<Row>('Period', (row) => row.label),
            ...LABELS.map((label, index) => numberColumn<Row>(label, (row) => row.stages[index].text)),
          ]}
          data={periodRows}
          keyExtractor={(row) => row.start}
        />
      </AdminSection>

      <TourSection days={journey.days.filter((day) => day.date >= from && day.date <= to)} />
    </div>
  )
}

export function AnalyticsJourneyTab({ traffic }: { traffic?: AdminTrafficData }) {
  if (!traffic?.journey) return <AdminErrorState title="The journey could not be loaded" />
  return <JourneyBody journey={traffic.journey} traffic={traffic} />
}
