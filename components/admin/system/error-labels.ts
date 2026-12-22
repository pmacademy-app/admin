import type { AdminErrorGroup } from '@/lib/admin/types'
import { humanizeKey } from '@/lib/admin/format'

/** The part of the product an error came from, in the words the rest of the console uses. */
const AREA_LABELS: Record<string, string> = {
  auth: 'Sign-in',
  verification: 'Email verification',
  queue: 'Email queue',
  email: 'Email',
  resend: 'Resend',
  brevo: 'Brevo',
  webhook: 'Webhooks',
  cron: 'Scheduled jobs',
  system: 'System',
  admin: 'Admin console',
  db: 'Database',
  api: 'API',
  config: 'Configuration',
}

const APP_LABELS: Record<string, string> = {
  web: 'Learner site',
  admin: 'Admin console',
}

export const areaLabel = (category: string) => AREA_LABELS[category] ?? humanizeKey(category)
export const appLabel = (app: string) => APP_LABELS[app] ?? humanizeKey(app)

export interface FilterOption {
  value: string
  label: string
}

const toOptions = (labels: Record<string, string>): FilterOption[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }))

export const AREA_OPTIONS = toOptions(AREA_LABELS).sort((a, b) => a.label.localeCompare(b.label))
export const APP_OPTIONS = toOptions(APP_LABELS)
export const SEVERITY_OPTIONS = toOptions({
  critical: 'Critical',
  error: 'Error',
  warning: 'Warning',
} satisfies Record<AdminErrorGroup['severity'], string>)
export const STATUS_OPTIONS = toOptions({
  new: 'New',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
} satisfies Record<AdminErrorGroup['status'], string>)
