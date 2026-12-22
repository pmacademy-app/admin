'use client'

import React from 'react'
import { BookOpen, GraduationCap, TrendingUp, HelpCircle } from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminLearningActivityChartLazy as AdminLearningActivityChart } from '@/components/admin/ui/charts-lazy'
import type { AdminLearningDeepAnalytics } from '@/lib/admin/types'
import { formatNumber } from '@/lib/admin/format'


interface AnalyticsLearningTabProps {
  data: AdminLearningDeepAnalytics
}

export function AnalyticsLearningTab({ data }: AnalyticsLearningTabProps) {
  const { totalLessonsCompleted, courseCompletionPct, moduleCompletionPct, quizStats, moduleDropOffs, learningSeries } =
    data

  return (
    <div className="space-y-6">
      {/* Learning KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <AdminKpiCard
          title="Lessons Completed"
          value={formatNumber(totalLessonsCompleted)}
          subtitle="In selected range"
          icon={BookOpen}
          iconColor="text-admin-accent"
        />
        <AdminKpiCard
          title="Module Completion"
          value={`${moduleCompletionPct.toFixed(1)}%`}
          subtitle="Average across all modules"
          icon={TrendingUp}
          iconColor="text-admin-success"
        />
        <AdminKpiCard
          title="Course Completion"
          value={`${courseCompletionPct.toFixed(1)}%`}
          subtitle="All registered learners"
          icon={GraduationCap}
          iconColor="text-admin-warning"
        />
        <AdminKpiCard
          title="Correct answers"
          value={quizStats.correctPct !== null ? `${quizStats.correctPct.toFixed(1)}%` : '-'}
          subtitle={`${formatNumber(quizStats.correctAnswers)} of ${formatNumber(quizStats.questionsAnswered)} questions answered`}
          icon={HelpCircle}
          iconColor="text-admin-info"
        />
      </div>

      {/* Module Progression & Drop-Off Analysis */}
      <AdminSection
        title="Curriculum Drop-Off & Module Completion"
        icon={BookOpen}
        meta="Sequential module progression"
      >
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-admin-border text-admin-fg-muted font-semibold">
                  <th className="pb-2 pl-1">Module</th>
                  <th className="pb-2 text-right">Lessons</th>
                  <th className="pb-2 text-right">Learners Started</th>
                  <th className="pb-2 text-right">Completed</th>
                  <th className="pb-2 text-right">Completion Rate</th>
                  <th className="pb-2 pr-1 text-right">Drop-Off</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-admin-border/50 tabular-nums">
                {moduleDropOffs.map((mod) => (
                  <tr key={mod.slug} className="hover:bg-admin-surface-raised/40 transition-colors">
                    <td className="py-3 pl-1 font-sans font-semibold text-admin-fg">
                      <div className="flex items-center gap-2">
                        <span className="w-5 text-center text-admin-fg-muted tabular-nums">{mod.order}.</span>
                        <span>{mod.title}</span>
                      </div>
                    </td>
                    <td className="py-3 text-right text-admin-fg-muted">{mod.lessonCount}</td>
                    <td className="py-3 text-right text-admin-fg font-bold">{formatNumber(mod.learnersStarted)}</td>
                    <td className="py-3 text-right text-admin-fg font-bold">
                      {formatNumber(mod.learnersCompleted)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="text-admin-success font-bold">{mod.completionPct}%</span>
                        <div className="w-16 h-1.5 rounded-full bg-admin-surface-raised overflow-hidden">
                          <div
                            className="h-full bg-admin-success rounded-full"
                            style={{ width: `${mod.completionPct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-1 text-right">
                      <span className={mod.dropOffPct > 30 ? 'text-admin-danger font-bold' : 'text-admin-fg-muted'}>
                        {mod.dropOffPct > 0 ? `-${mod.dropOffPct}%` : '-'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </AdminSection>

      {/* Quiz Performance Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <AdminSection title="Quiz Performance" icon={HelpCircle} meta="Selected range">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-lg bg-admin-surface-raised border border-admin-border p-3">
                <p className="text-xs font-medium text-admin-fg-subtle">Average score per quiz</p>
                <p className="mt-1 text-xl font-bold text-admin-fg">
                  {quizStats.avgScorePct !== null ? `${quizStats.avgScorePct.toFixed(1)}%` : '-'}
                </p>
              </div>
              <div className="rounded-lg bg-admin-surface-raised border border-admin-border p-3">
                <p className="text-xs font-medium text-admin-fg-subtle">Quizzes taken</p>
                <p className="mt-1 text-xl font-bold text-admin-fg">{formatNumber(quizStats.quizzesTaken)}</p>
              </div>
            </div>

            {/* Score Buckets */}
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-admin-fg-muted">Quizzes by score</p>
              {quizStats.scoreDistribution.map((bucket) => {
                const max = Math.max(1, ...quizStats.scoreDistribution.map((b) => b.count))
                return (
                  <div key={bucket.range} className="flex items-center gap-3 text-xs">
                    <span className="w-20 text-admin-fg-muted tabular-nums">{bucket.range}</span>
                    <div className="flex-1 h-2 rounded-full bg-admin-surface-raised border border-admin-border overflow-hidden">
                      <div
                        className="h-full bg-admin-info rounded-full transition-[width] duration-500 motion-reduce:transition-none"
                        style={{ width: `${(bucket.count / max) * 100}%` }}
                      />
                    </div>
                    <span className="w-12 text-right tabular-nums font-bold text-admin-fg">{bucket.count}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </AdminSection>

        {/* Learning Activity Chart */}
        <AdminLearningActivityChart data={learningSeries} />
      </div>
    </div>
  )
}
