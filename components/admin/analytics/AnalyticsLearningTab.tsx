'use client'

import React from 'react'
import { BookOpen, GraduationCap, HelpCircle, TrendingUp } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { EmptyPeriod } from '@/components/admin/analytics/EmptyPeriod'
import { LessonStopsTable, WeeklyStudy } from '@/components/admin/analytics/Measurement'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { BarList, toLargest } from '@/components/admin/dashboard/BarList'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminLearningActivityChartLazy as AdminLearningActivityChart } from '@/components/admin/ui/charts-lazy'
import { Fact, FactList } from '@/components/admin/users/detail-rows'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminLearningDeepAnalytics, AdminModuleDropOff, AdminQuizPerformanceStats } from '@/lib/admin/types'

const percent = (value: number | null) => (value === null ? null : `${Math.round(value * 10) / 10}%`)

const MODULE_COLUMNS: Column<AdminModuleDropOff>[] = [
  {
    header: 'Module',
    cell: (module) => (
      <div className="flex min-w-0 gap-2.5">
        <span className="w-4 shrink-0 text-right tabular-nums text-admin-fg-muted">{module.order}</span>
        <span className="font-semibold text-admin-fg">{module.title}</span>
      </div>
    ),
  },
  { header: 'Started', cell: (module) => <span className="tabular-nums">{formatNumber(module.learnersStarted)}</span> },
  { header: 'Finished', cell: (module) => <span className="tabular-nums">{formatNumber(module.learnersCompleted)}</span> },
  {
    header: 'Finished, of those who started',
    cell: (module) => (
      <div className="flex w-44 items-center gap-2">
        <AdminProgressBar value={module.completionPct} showValue={false} className="flex-1" />
        <span className="w-12 text-right tabular-nums">{module.completionPct}%</span>
      </div>
    ),
  },
]

/** The module that most people started and have not finished. */
function whereLearnersStop(modules: AdminModuleDropOff[]): string | null {
  if (modules.length === 0) return null
  const unfinished = (module: AdminModuleDropOff) => module.learnersStarted - module.learnersCompleted
  const most = modules.reduce((worst, module) => (unfinished(module) > unfinished(worst) ? module : worst))
  if (most.learnersStarted === 0) return 'Nobody has finished a lesson yet.'
  if (unfinished(most) === 0) return 'Everyone who started a module has finished it.'
  return `Most stop in module ${most.order}, ${most.title}: ${formatNumber(unfinished(most))} of the ${pluralize(most.learnersStarted, 'learner')} who started it have not finished it.`
}

function QuizResults({ stats, read }: { stats: AdminQuizPerformanceStats } & Pick<TabContext, 'read'>) {
  if (stats.quizzesTaken === 0) {
    return (
      <EmptyPeriod
        icon={HelpCircle}
        none="No quizzes were taken in this period"
        unread="The quiz results could not be loaded"
        read={read}
      />
    )
  }
  const length = toLargest(stats.scoreDistribution.map((band) => band.count))
  return (
    <div className="space-y-5">
      <FactList>
        <Fact label="Quizzes taken">{formatNumber(stats.quizzesTaken)}</Fact>
        <Fact label="Average score">{percent(stats.avgScorePct)}</Fact>
      </FactList>
      <BarList
        label="Quizzes by score"
        rows={stats.scoreDistribution.map((band) => ({
          key: band.range,
          label: `Scored ${band.range}`,
          value: pluralize(band.count, 'quiz', 'quizzes'),
          length: length(band.count),
        }))}
      />
    </div>
  )
}

export function AnalyticsLearningTab({ data, range, read }: { data: AdminLearningDeepAnalytics } & TabContext) {
  const { quizStats, moduleDropOffs } = data

  return (
    <div className="space-y-6">
      <AnalyticsLead question="Where do learners stop?" answer={whereLearnersStop(moduleDropOffs)} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard
          title="Lessons completed"
          value={read(data.totalLessonsCompleted)}
          subtitle={`By all learners, ${range.window}`}
          icon={BookOpen}
        />
        <AdminKpiCard
          title="Correct quiz answers"
          value={quizStats.correctPct === null && read(0) !== null ? 'No answers' : percent(quizStats.correctPct)}
          subtitle={
            quizStats.correctPct === null
              ? `Quiz answers, ${range.window}`
              : `Of ${pluralize(quizStats.questionsAnswered, 'answer')}, ${range.window}`
          }
          icon={HelpCircle}
        />
        <AdminKpiCard
          title="Finish a module they start"
          value={percent(read(data.moduleCompletionPct))}
          subtitle="Average of the modules, all time"
          icon={TrendingUp}
        />
        <AdminKpiCard
          title="Finished the course"
          value={percent(read(data.courseCompletionPct))}
          subtitle="Of everyone who signed up, all time"
          icon={GraduationCap}
        />
      </div>

      {moduleDropOffs.length === 0 ? (
        <AdminErrorState title="The modules could not be loaded" />
      ) : (
        <section aria-labelledby="module-progress" className="space-y-3">
          <div>
            <h2 id="module-progress" className="text-sm font-semibold text-admin-fg">
              Modules
            </h2>
            <p className="mt-0.5 max-w-3xl text-xs text-admin-fg-muted">
              Since launch. Started means the learner finished at least one lesson of the module, finished means all of them.
            </p>
          </div>
          <AdminDataTable
            label="Modules"
            columns={MODULE_COLUMNS}
            data={moduleDropOffs}
            keyExtractor={(module) => module.slug}
          />
        </section>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <AdminLearningActivityChart data={data.learningSeries} />
        <AdminSection
          title="Quiz results"
          description={`One learner answering one lesson's questions is one quiz, ${range.dates}.`}
          icon={HelpCircle}
        >
          <QuizResults stats={quizStats} read={read} />
        </AdminSection>
      </div>

      <WeeklyStudy weeks={data.weeklyTotals ?? null} />
      <LessonStopsTable lessons={data.lessonStops ?? null} />
    </div>
  )
}
