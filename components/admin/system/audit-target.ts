import { humanizeKey } from '@/lib/admin/format'

/** Target types whose stored name does not read as words. */
const TARGET_LABELS: Record<string, string> = {
  cron: 'Scheduled job',
  email_broadcasts: 'Email broadcast',
  in_app_broadcast: 'In-app notification',
  queue: 'Email queue',
  system_announcements: 'Announcement',
  system_error: 'Error',
}

export const auditTargetLabel = (resource: string) => TARGET_LABELS[resource] ?? humanizeKey(resource)
