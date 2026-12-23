import React from 'react'
import { Award, BookOpen, Briefcase, CheckCircle2, Compass, Sparkles, Target, TrendingUp } from 'lucide-react'
import { CURRICULUM_MODULE_META, type CurriculumModuleMeta } from '@/lib/admin/curriculum-meta'
import type { OnboardingFieldOption } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

/** The icons the learner site has for these options. It falls back the same way. */
const ICONS: Record<string, React.ElementType> = {
  Target,
  Compass,
  Sparkles,
  TrendingUp,
  BookOpen,
  Briefcase,
  Award,
}

/** The module the learner site suggests for this pair, by the same rules. */
function recommendedStart(
  goal: OnboardingFieldOption | undefined,
  experience: OnboardingFieldOption | undefined
): CurriculumModuleMeta | null {
  if (!goal || !experience) return null
  const forGoal = CURRICULUM_MODULE_META[goal.recommendedModule ?? '']
  const isNew = experience.id === 'beginner' || experience.id === 'learning'
  return forGoal && !isNew ? forGoal : CURRICULUM_MODULE_META.foundations
}

function PreviewOption({
  option,
  selected,
  fallbackIcon,
}: {
  option: OnboardingFieldOption
  selected: boolean
  fallbackIcon: React.ElementType
}) {
  const Icon = ICONS[option.icon ?? ''] ?? fallbackIcon
  return (
    <li
      className={cn(
        'flex items-start gap-2.5 rounded-lg border p-2.5',
        selected ? 'border-admin-accent bg-admin-accent-soft' : 'border-admin-border bg-admin-surface'
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn('mt-0.5 size-4 shrink-0', selected ? 'text-admin-accent' : 'text-admin-fg-muted')}
      />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="text-xs font-semibold text-admin-fg">{option.label || 'No label yet'}</p>
        {option.description && (
          <p className="mt-0.5 text-xs leading-snug text-admin-fg-muted">{option.description}</p>
        )}
      </div>
      {option.badge && <span className="max-w-24 text-right text-xs text-admin-fg-muted">{option.badge}</span>}
      {selected && <CheckCircle2 aria-label="Selected" className="mt-0.5 size-4 shrink-0 text-admin-accent" />}
    </li>
  )
}

function PreviewQuestion({
  title,
  options,
  fallbackIcon,
}: {
  title: string
  options: OnboardingFieldOption[]
  fallbackIcon: React.ElementType
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-admin-fg">{title}</p>
      {options.length === 0 ? (
        <p className="text-xs text-admin-danger">No choice is shown. Keep at least one on.</p>
      ) : (
        <ul className="space-y-1.5">
          {options.map((option, index) => (
            <PreviewOption key={option.id} option={option} selected={index === 0} fallbackIcon={fallbackIcon} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** What a new learner sees, with the first choice of each question picked. */
export function OnboardingPreview({
  goals,
  experience,
}: {
  goals: OnboardingFieldOption[]
  experience: OnboardingFieldOption[]
}) {
  const shownGoals = goals.filter((option) => option.enabled !== false)
  const shownExperience = experience.filter((option) => option.enabled !== false)
  const start = recommendedStart(shownGoals[0], shownExperience[0])

  return (
    <section
      aria-labelledby="onboarding-preview-title"
      className="space-y-3 lg:sticky lg:top-20"
    >
      <h2 id="onboarding-preview-title" className="text-sm font-semibold text-admin-fg">
        Preview with your edits
      </h2>
      <div className="space-y-5 rounded-xl border border-admin-border bg-admin-bg p-4 sm:p-5">
        <p className="text-center font-serif text-lg font-semibold text-admin-fg">Let&apos;s set up your path</p>
        <PreviewQuestion title="What's your primary goal?" options={shownGoals} fallbackIcon={Target} />
        <PreviewQuestion title="What's your experience level?" options={shownExperience} fallbackIcon={Briefcase} />
        {start && (
          <p className="rounded-lg border border-admin-border bg-admin-surface p-3 text-xs text-admin-fg-muted">
            Recommended start: <span className="font-semibold text-admin-fg">{start.name}</span>
          </p>
        )}
      </div>
    </section>
  )
}
