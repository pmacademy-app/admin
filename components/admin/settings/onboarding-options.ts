import { DEFAULT_EXPERIENCE_OPTIONS, DEFAULT_GOAL_OPTIONS } from '@/lib/admin/onboarding-defaults'
import { parseSettingsChange } from '@/lib/admin/settings-schema'
import type { OnboardingFieldOption, OnboardingSettings } from '@/lib/admin/types'

export type OptionGroup = 'goal' | 'experience_level'

const DEFAULTS: Record<OptionGroup, OnboardingFieldOption[]> = {
  goal: DEFAULT_GOAL_OPTIONS,
  experience_level: DEFAULT_EXPERIENCE_OPTIONS,
}

/** The choices learners get. A group that was never saved runs on the built-in list. */
export function optionsOf(settings: Pick<OnboardingSettings, 'fieldOptions'>, group: OptionGroup): OnboardingFieldOption[] {
  const stored = settings.fieldOptions?.[group]
  return stored && stored.length > 0 ? stored : DEFAULTS[group]
}

/** What is wrong with one text of an option, by the same rules the server applies to the whole list. */
export function optionError(field: 'label' | 'badge' | 'description', value: string): string | undefined {
  const option = { id: 'option', label: 'Option', [field]: value }
  const parsed = parseSettingsChange('onboarding', { fieldOptions: { goal: [option] } }, {})
  return parsed.ok ? undefined : parsed.error
}

export function newOption(): OnboardingFieldOption {
  return { id: `opt_${crypto.randomUUID().slice(0, 8)}`, label: '', enabled: true }
}

/** The list with the item at `index` moved by one place. */
export function moved<T>(list: T[], index: number, by: -1 | 1): T[] {
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(index + by, 0, item)
  return next
}
