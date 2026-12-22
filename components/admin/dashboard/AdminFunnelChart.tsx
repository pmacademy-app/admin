import React from 'react'
import { Funnel } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import type { AdminFunnelStage } from '@/lib/admin/types'
import { formatNumber } from '@/lib/admin/format'

interface AdminFunnelChartProps {
  stages: AdminFunnelStage[]
}

export function AdminFunnelChart({ stages }: AdminFunnelChartProps) {
  const maxCount = stages.length > 0 && stages[0]?.count > 0 ? stages[0].count : (stages.find((s) => s.count > 0)?.count || 1)
  const hasData = stages.some((s) => s.count > 0)

  return (
    <AdminSection title="Learning Funnel" icon={Funnel} meta="All-time journey">
      {!hasData ? (
        <AdminEmptyState
          icon={Funnel}
          title="No funnel data yet"
          description="Conversion across registration, onboarding, lessons, quizzes and certificates will appear here as learners progress."
          className="py-10"
        />
      ) : (
        <div className="space-y-3">
          {stages.map((stage, idx) => {
            const width = maxCount === 0 ? 0 : Math.max((stage.count / maxCount) * 100, stage.count > 0 ? 4 : 0)
            return (
              <div key={stage.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-admin-fg">{stage.label}</span>
                  <span className="flex items-center gap-2">
                    {stage.pctOfPrevious !== null && (
                      <span className="text-xs tabular-nums text-admin-fg-muted">
                        {stage.pctOfPrevious}% of prev
                      </span>
                    )}
                    <span className="tabular-nums font-bold text-admin-fg">{formatNumber(stage.count)}</span>
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-admin-bg border border-admin-border overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      idx === 0 ? 'bg-admin-accent' : 'bg-admin-accent/60'
                    )}
                    style={{ width: `${width}%` }}
                  />
                </div>
                <div className="text-xs tabular-nums text-admin-fg-muted">
                  {stage.pctOverall}% of registered
                </div>
              </div>
            )
          })}
        </div>
      )}
    </AdminSection>
  )
}