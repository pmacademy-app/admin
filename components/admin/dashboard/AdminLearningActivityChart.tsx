'use client'

import React, { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { CHART_ACCENT, TimeSeriesChart } from '@/components/admin/dashboard/TimeSeriesChart'
import type { AdminTimeSeriesPoint } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

/** One at a time: a day can have a thousand answers and two capstones, which no one scale can show. */
const METRICS = [
  { key: 'lessonsCompleted', name: 'Lessons', unit: 'Lessons completed per day', nothing: 'No lessons were completed in this period' },
  { key: 'questionsAnswered', name: 'Quiz answers', unit: 'Quiz questions answered per day', nothing: 'No quiz questions were answered in this period' },
  { key: 'capstonesSubmitted', name: 'Capstones', unit: 'Capstones submitted per day', nothing: 'No capstones were submitted in this period' },
] as const

export function AdminLearningActivityChart({ data }: { data: AdminTimeSeriesPoint[] }) {
  const [metric, setMetric] = useState<(typeof METRICS)[number]>(METRICS[0])
  const hasData = data.some((day) => day[metric.key] > 0)

  return (
    <AdminSection
      title="Learning per day"
      description="What learners finished each day."
      icon={BookOpen}
      actions={
        <div role="group" aria-label="What to show" className="flex gap-0.5 rounded-lg border border-admin-border-strong bg-admin-surface p-0.5">
          {METRICS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={option === metric}
              onClick={() => setMetric(option)}
              className={cn(
                'h-7 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors max-sm:h-9',
                option === metric
                  ? 'bg-admin-accent text-admin-accent-fg'
                  : 'text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg'
              )}
            >
              {option.name}
            </button>
          ))}
        </div>
      }
    >
      {hasData ? (
        <TimeSeriesChart
          points={data}
          series={[{ key: metric.key, label: metric.name, color: CHART_ACCENT }]}
          kind="bar"
          unit={metric.unit}
        />
      ) : (
        <AdminEmptyState
          icon={BookOpen}
          title={metric.nothing}
          description="Choose a longer period to see earlier activity."
          className="py-10"
        />
      )}
    </AdminSection>
  )
}
