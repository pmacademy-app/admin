'use client'

import React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BookOpen, ExternalLink, TrendingUp, Users } from 'lucide-react'
import { lessonContents, PROGRESS_MEANING } from '@/components/admin/curriculum/lesson-text'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminFilterGroup } from '@/components/admin/ui/AdminFilterGroup'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { formatNumber } from '@/lib/admin/format'
import type { AdminLessonOverview, AdminModuleDetail } from '@/lib/admin/types'
import { learnerUrl } from '@/lib/learner-url'

interface AdminModuleDetailViewProps {
  module: AdminModuleDetail
  /** The learner numbers could not be read. The lessons themselves are always there. */
  loadFailed?: boolean
  /** The ratings could not be read. A lesson without one is then unknown, not unrated. */
  ratingsFailed?: boolean
}

function FinishedBy({ lesson }: { lesson: AdminLessonOverview }) {
  return (
    <div className="flex w-44 items-center gap-2">
      <AdminProgressBar value={lesson.completionPct} showValue={false} className="flex-1" />
      <span className="w-20 text-right tabular-nums">
        {formatNumber(lesson.completions)}{' '}
        <span className="text-admin-fg-muted">({Math.round(lesson.completionPct)}%)</span>
      </span>
    </div>
  )
}

/** The row opens the lesson too. The link is for the mouse: a new tab, or the copied address. */
function LessonTitle({ lesson, href }: { lesson: AdminLessonOverview; href: string }) {
  return (
    <div className="flex min-w-0 max-w-md gap-2.5">
      <span className="w-5 shrink-0 text-right tabular-nums text-admin-fg-muted">{lesson.order}</span>
      <Link href={href} tabIndex={-1} className="font-semibold text-admin-fg hover:underline">
        {lesson.title}
      </Link>
    </div>
  )
}

function Rating({ lesson }: { lesson: AdminLessonOverview }) {
  if (lesson.clarityScore == null) return <span className="text-admin-fg-muted">No ratings</span>
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="whitespace-nowrap tabular-nums text-admin-fg">{lesson.clarityScore.toFixed(1)} of 5</span>
      {lesson.needsReview && <AdminStatusBadge status="needs_review" label="Rated low" tone="warning" />}
    </div>
  )
}

const CONTENTS: Column<AdminLessonOverview> = { header: 'Contents', cell: (lesson) => lessonContents(lesson.types) }
const FINISHED: Column<AdminLessonOverview> = { header: 'Finished by', cell: (lesson) => <FinishedBy lesson={lesson} /> }
const RATING: Column<AdminLessonOverview> = { header: 'Rating', cell: (lesson) => <Rating lesson={lesson} /> }

export function AdminModuleDetailView({ module, loadFailed = false, ratingsFailed = false }: AdminModuleDetailViewProps) {
  const router = useRouter()
  const { params, setFilter } = useUrlParams()
  const hrefOf = (lesson: AdminLessonOverview) => `/admin/curriculum/${module.slug}/${lesson.id}`
  const columns: Column<AdminLessonOverview>[] = [
    { header: 'Lesson', cell: (lesson) => <LessonTitle lesson={lesson} href={hrefOf(lesson)} /> },
    CONTENTS,
    ...(loadFailed ? [] : [FINISHED]),
    ...(ratingsFailed ? [] : [RATING]),
  ]
  const ratedLow = module.lessons.filter((lesson) => lesson.needsReview)
  const onlyRatedLow = params.get('rating') === 'low'

  return (
    <AdminPageShell
      title={`Module ${module.number}: ${module.name}`}
      description={module.description}
      icon={BookOpen}
      actions={
        <>
          <Link href="/admin/curriculum" className={adminButtonClass({ size: 'sm' })}>
            All modules
          </Link>
          <a
            href={learnerUrl(`/academy#${module.slug}`)}
            target="_blank"
            rel="noopener noreferrer"
            className={adminButtonClass({ size: 'sm' })}
          >
            <ExternalLink aria-hidden="true" className="size-3.5" />
            Open on the learner site
          </a>
        </>
      }
      kpiGridClassName="sm:grid-cols-3 lg:grid-cols-3"
      kpis={
        <>
          <AdminKpiCard
            title="Lessons"
            value={module.lessonCount}
            subtitle="In this module"
            icon={BookOpen}
            className="max-sm:col-span-2"
          />
          <AdminKpiCard
            title="Started"
            value={loadFailed ? null : module.learnersStarted}
            subtitle="Learners, since launch"
            icon={Users}
          />
          <AdminKpiCard
            title="Average progress"
            value={loadFailed ? null : `${module.avgCompletionPct.toFixed(1)}%`}
            subtitle="Of learners who started"
            icon={TrendingUp}
          />
        </>
      }
      toolbar={
        ratedLow.length > 0 || onlyRatedLow ? (
          <AdminFilterGroup
            label="Lessons"
            options={[
              { value: 'all', label: 'All lessons' },
              { value: 'low', label: `Rated low (${ratedLow.length})` },
            ]}
            value={onlyRatedLow ? 'low' : 'all'}
            onChange={(value) => setFilter({ rating: value === 'low' ? 'low' : null })}
          />
        ) : undefined
      }
    >
      {loadFailed ? (
        <AdminLoadWarning message="How far learners got could not be loaded" />
      ) : (
        <p className="max-w-3xl text-xs leading-relaxed text-admin-fg-muted">
          {PROGRESS_MEANING} Rated low is an average below 3.5 of 5.
        </p>
      )}

      {ratingsFailed && <AdminLoadWarning message="The ratings could not be loaded" />}

      <AdminDataTable
        label="Lessons"
        columns={columns}
        data={onlyRatedLow ? ratedLow : module.lessons}
        keyExtractor={(lesson) => lesson.id}
        onRowClick={(lesson) => router.push(hrefOf(lesson))}
        rowAriaLabel={(lesson) => `Open lesson ${lesson.title}`}
        emptyTitle={onlyRatedLow ? 'No lesson is rated low' : 'This module has no lessons'}
        emptyDescription={onlyRatedLow ? 'Every rated lesson has 3.5 or more.' : 'Lessons appear here once they are published.'}
      />
    </AdminPageShell>
  )
}
