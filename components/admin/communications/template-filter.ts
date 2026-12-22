import type { AdminTemplateListItem } from '@/lib/admin/communications-service'

export const TEMPLATE_FILTERS = [
  { value: 'all', label: 'All templates' },
  { value: 'broadcast', label: 'Can go to many people' },
  { value: 'paused', label: 'Paused' },
  { value: 'unsendable', label: 'Cannot be sent yet' },
  { value: 'custom', label: 'Made in this console' },
] as const

export type TemplateFilter = (typeof TEMPLATE_FILTERS)[number]['value']

export const toTemplateFilter = (value: string | undefined): TemplateFilter =>
  TEMPLATE_FILTERS.find((filter) => filter.value === value)?.value ?? 'all'

const MATCHES: Record<TemplateFilter, (template: AdminTemplateListItem) => boolean> = {
  all: () => true,
  broadcast: (template) => template.canBroadcast && !template.isPaused,
  paused: (template) => template.isPaused === true,
  unsendable: (template) => !template.sendable,
  custom: (template) => template.isCustom === true,
}

export function filterTemplates(
  templates: AdminTemplateListItem[],
  filter: TemplateFilter,
  search: string
): AdminTemplateListItem[] {
  const words = search.toLowerCase()
  return templates.filter(
    (template) =>
      MATCHES[filter](template) &&
      [template.name, template.key, template.subjectLine].some((text) => text.toLowerCase().includes(words))
  )
}
