'use client'

import React from 'react'
import { Brain, Flame, Users, Zap } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { EmptyPeriod } from '@/components/admin/analytics/EmptyPeriod'
import { AnalyticsXpSourceChart } from '@/components/admin/analytics/AnalyticsXpSourceChart'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { CHART_ACCENT, TimeSeriesChart } from '@/components/admin/dashboard/TimeSeriesChart'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminEngagementAnalytics } from '@/lib/admin/types'

export function AnalyticsEngagementTab({ data, range, read }: { data: AdminEngagementAnalytics } & TabContext) {
  const { xpBySource, dailyXpSeries } = data
  const [first, second] = xpBySource
  const onAStreak = data.streakDistribution
    .filter(({ bucket }) => bucket !== '0 days')
    .reduce((sum, { count }) => sum + count, 0)

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="What do learners earn XP for?"
        answer={
          first
            ? `${first.label} gave ${first.percentage}% of the XP earned ${range.during}` +
              (second ? `, followed by ${second.label.toLowerCase()} with ${second.percentage}%.` : '.')
            : read(0) === null
              ? null
              : `Nobody earned XP ${range.during}.`
        }
        note={`Counted: ${range.dates}.`}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard title="XP earned" value={read(data.xpEarned)} subtitle={`By all learners, ${range.window}`} icon={Zap} />
        <AdminKpiCard title="On a streak" value={read(onAStreak)} subtitle="People with a streak of a day or more, now" icon={Flame} />
        <AdminKpiCard
          title="Reviewing flashcards"
          value={read(data.activeFlashcardLearners)}
          subtitle="Learners with cards in review now"
          icon={Users}
        />
        <AdminKpiCard
          title="Flashcards in review"
          value={read(data.flashcardsInReview)}
          subtitle="Cards of all learners, now"
          icon={Brain}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <AnalyticsXpSourceChart data={xpBySource} dates={range.dates} read={read} />
        <AdminSection title="XP per day" description="What all learners earned together." icon={Zap}>
          {dailyXpSeries.some((day) => day.xp > 0) ? (
            <TimeSeriesChart
              points={dailyXpSeries}
              series={[{ key: 'xp', label: 'XP', color: CHART_ACCENT }]}
              kind="bar"
              unit="XP per day"
            />
          ) : (
            <EmptyPeriod icon={Zap} none="No XP was earned in this period" unread="XP per day could not be loaded" read={read} />
          )}
        </AdminSection>
      </div>
    </div>
  )
}
