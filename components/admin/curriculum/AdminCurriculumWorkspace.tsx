'use client'

import React from 'react'
import { BookOpen, FolderCheck, HelpCircle, Layers, WalletCards } from 'lucide-react'
import { AdminModuleCard } from '@/components/admin/curriculum/AdminModuleCard'
import { PROGRESS_MEANING } from '@/components/admin/curriculum/lesson-text'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminFilterGroup, type AdminFilterOption } from '@/components/admin/ui/AdminFilterGroup'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminCurriculumOverview } from '@/lib/admin/types'

interface AdminCurriculumWorkspaceProps {
  overview: AdminCurriculumOverview
  /** The learner numbers could not be read. The modules and lessons themselves are always there. */
  loadFailed: boolean
}

type Activity = 'all' | 'started' | 'none'

const ACTIVITY: AdminFilterOption<Activity>[] = [
  { value: 'all', label: 'All' },
  { value: 'started', label: 'Started' },
  { value: 'none', label: 'Nobody started' },
]

export function AdminCurriculumWorkspace({ overview, loadFailed }: AdminCurriculumWorkspaceProps) {
  const { params, setFilter, setSearch } = useUrlParams()
  const { kpis, modules } = overview
  const search = params.get('search') ?? ''
  const activity = ACTIVITY.find(({ value }) => value === params.get('activity'))?.value ?? 'all'

  const shown = modules.filter((module) => {
    if (!module.name.toLowerCase().includes(search.trim().toLowerCase())) return false
    if (loadFailed || activity === 'all') return true
    return module.learnersStarted > 0 === (activity === 'started')
  })

  return (
    <AdminPageShell
      title="Curriculum"
      description="What learners study, and how far they get."
      icon={BookOpen}
      kpiGridClassName="lg:grid-cols-5"
      kpis={
        <>
          <AdminKpiCard title="Modules" value={kpis.modules} icon={Layers} />
          <AdminKpiCard title="Lessons" value={kpis.lessons} icon={BookOpen} />
          <AdminKpiCard title="Quiz questions" value={kpis.quizzes} icon={HelpCircle} />
          <AdminKpiCard title="Flashcards" value={kpis.flashcards} icon={WalletCards} />
          <AdminKpiCard title="Capstones" value={kpis.capstones} icon={FolderCheck} className="max-lg:col-span-2" />
        </>
      }
      toolbar={
        <>
          <AdminSearchInput
            value={search}
            onValueChange={(value) => setSearch({ search: value.trim() })}
            placeholder="Module name"
            aria-label="Search modules"
            className="w-full sm:max-w-xs sm:flex-1"
          />
          {!loadFailed && (
            <AdminFilterGroup
              label="Activity"
              options={ACTIVITY}
              value={activity}
              onChange={(value) => setFilter({ activity: value === 'all' ? null : value })}
            />
          )}
          {shown.length < modules.length && (
            <p role="status" className="text-xs tabular-nums text-admin-fg-muted">
              {shown.length} of {pluralize(modules.length, 'module')}
            </p>
          )}
        </>
      }
    >
      {loadFailed ? (
        <AdminLoadWarning message="How far learners got could not be loaded" />
      ) : (
        <p className="max-w-3xl text-xs leading-relaxed text-admin-fg-muted">
          {pluralize(overview.totalLearners, 'learner')} finished {formatNumber(overview.totalLessonsCompleted)} lessons
          so far. {PROGRESS_MEANING}
        </p>
      )}

      {shown.length === 0 ? (
        <AdminEmptyState
          icon={BookOpen}
          title="No module matches"
          description="Try a shorter search or show all modules."
          action={
            <AdminButton onClick={() => setFilter({ search: null, activity: null })}>Show all modules</AdminButton>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((module) => (
            <li key={module.slug}>
              <AdminModuleCard module={module} progressUnknown={loadFailed} />
            </li>
          ))}
        </ul>
      )}
    </AdminPageShell>
  )
}
