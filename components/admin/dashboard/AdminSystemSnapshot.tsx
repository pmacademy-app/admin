import React from 'react'
import Link from 'next/link'
import { Server } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import type { AdminTone } from '@/components/admin/ui/tones'
import type { AdminSystemSnapshotItem } from '@/lib/admin/types'
import { formatTime } from '@/lib/admin/format'

const STATUS: Record<AdminSystemSnapshotItem['status'], { tone: AdminTone; label: string }> = {
  healthy: { tone: 'success', label: 'Working' },
  degraded: { tone: 'warning', label: 'Needs a look' },
  down: { tone: 'danger', label: 'Down' },
  // Nothing reports on it, which is not the same as working.
  unknown: { tone: 'neutral', label: 'Not known' },
}

/** One line per service: what it is, what was found, and the page with the details. */
export function AdminSystemSnapshot({ items, failed = false }: { items: AdminSystemSnapshotItem[]; failed?: boolean }) {
  const checkedAt = items[0]?.lastChecked

  return (
    <AdminSection title="System status" icon={Server} meta={checkedAt ? `Checked at ${formatTime(checkedAt)}` : undefined}>
      {failed ? (
        <AdminErrorState title="System status could not be loaded" className="py-10" />
      ) : (
        <ul className="divide-y divide-admin-border">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0 text-xs">
                <Link href={item.href} className="font-medium text-admin-fg hover:text-admin-accent hover:underline">
                  {item.label}
                </Link>
                <p className="text-admin-fg-muted [overflow-wrap:anywhere]">{item.summary}</p>
              </div>
              <AdminStatusBadge
                status={item.status}
                label={STATUS[item.status].label}
                tone={STATUS[item.status].tone}
                className="shrink-0"
              />
            </li>
          ))}
        </ul>
      )}
    </AdminSection>
  )
}
