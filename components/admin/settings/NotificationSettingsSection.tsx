import React from 'react'
import Link from 'next/link'
import { Bell } from 'lucide-react'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminSection } from '@/components/admin/ui/AdminSection'

/**
 * Nothing to edit here: the reminder and recap schedules live in Communications, the only
 * place the learner site reads them from.
 */
export function NotificationSettingsSection() {
  return (
    <AdminSection title="Notifications are set in Communications" icon={Bell}>
      <p className="max-w-[65ch] text-sm leading-relaxed text-admin-fg-muted">
        Daily reminders, the weekly recap and the switch for each automatic message are all under
        Automations.
      </p>
      <Link href="/admin/communications?tab=automations" className={adminButtonClass()}>
        Open automations
      </Link>
    </AdminSection>
  )
}
