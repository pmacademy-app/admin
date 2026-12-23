import { humanizeKey } from '@/lib/admin/format'

/** What learners can answer in the onboarding of the learner site. The values are stored, so they cannot change here. */
export const GOALS = [
  { value: 'become_pm', label: 'Become a PM' },
  { value: 'transition_pm', label: 'Move into PM' },
  { value: 'grow_career', label: 'Grow in a PM career' },
  { value: 'build_skills', label: 'Build practical skills' },
  { value: 'explore_pm', label: 'Explore PM' },
]

/** Older answers, and those added in the settings, are not in the list. Their key is turned into words. */
export function goalLabel(goal: string): string {
  const known = GOALS.find(({ value }) => value === goal)
  if (known) return known.label
  // With a space in it, it is a sentence and not a key.
  return /\s/.test(goal.trim()) ? goal : humanizeKey(goal)
}
