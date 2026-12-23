import React from 'react'
import Link from 'next/link'
import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { CurriculumModuleIcon } from '@/components/curriculum/CurriculumModuleIcon'
import { pluralize } from '@/lib/admin/format'
import type { AdminModuleOverview } from '@/lib/admin/types'

/** One module on the curriculum page. The whole card is the link. */
export function AdminModuleCard({
  module,
  progressUnknown,
}: {
  module: AdminModuleOverview
  /** The learner numbers could not be read, so none are shown. */
  progressUnknown: boolean
}) {
  return (
    <Link
      href={`/admin/curriculum/${module.slug}`}
      className="flex h-full flex-col gap-4 rounded-xl border border-admin-border bg-admin-surface p-5 shadow-card transition-colors hover:border-admin-border-strong hover:bg-admin-surface-raised"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-admin-accent-soft">
          <CurriculumModuleIcon slugOrIcon={module.icon || module.slug} className="size-4.5 text-admin-accent" />
        </span>
        <div className="min-w-0">
          <p className="text-xs tabular-nums text-admin-fg-muted">
            Module {module.number}, {pluralize(module.lessonCount, 'lesson')}
          </p>
          <h2 className="text-sm font-semibold text-admin-fg">{module.name}</h2>
        </div>
      </div>
      <p className="line-clamp-2 text-xs leading-relaxed text-admin-fg-muted">{module.description}</p>
      <div className="mt-auto space-y-1.5 border-t border-admin-border pt-4 text-xs tabular-nums text-admin-fg-muted">
        {progressUnknown ? (
          'Progress unavailable'
        ) : (
          <>
            <p>{pluralize(module.learnersStarted, 'learner')} started</p>
            <AdminProgressBar value={module.avgCompletionPct} label="Average progress" showValue />
          </>
        )}
      </div>
    </Link>
  )
}
