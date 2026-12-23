'use client'

import React from 'react'
import Link from 'next/link'
import { Activity } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { useIsMounted } from '@/lib/admin/use-is-mounted'
import type { AdminRecentActivityItem } from '@/lib/admin/types'
import { formatDateTime } from '@/lib/admin/format'

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return `${days} d ago`
}

function ActivityText({ item }: { item: AdminRecentActivityItem }) {
  return (
    <>
      <span className="font-medium text-admin-fg">{item.userName}</span> {item.activity}
      {item.activity !== 'registered' && `: ${item.entity}`}
    </>
  )
}

export function AdminRecentActivityList({ items, failed = false }: { items: AdminRecentActivityItem[]; failed?: boolean }) {
  // The age of an event depends on the reader's clock, so it is filled in after the first paint.
  const mounted = useIsMounted()

  return (
    <AdminSection title="Recent activity" icon={Activity} bodyClassName="space-y-3">
      {failed && items.length > 0 && <AdminLoadWarning message="Some activity could not be loaded." />}
      {items.length > 0 ? (
        <ol className="divide-y divide-admin-border">
          {items.map((item) => (
            <li key={item.id} className="flex items-baseline justify-between gap-3 py-2 text-xs text-admin-fg-muted first:pt-0 last:pb-0">
              {item.href ? (
                <Link href={item.href} className="min-w-0 [overflow-wrap:anywhere] hover:text-admin-accent hover:underline">
                  <ActivityText item={item} />
                </Link>
              ) : (
                <p className="min-w-0 [overflow-wrap:anywhere]">
                  <ActivityText item={item} />
                </p>
              )}
              <time dateTime={item.timestamp} title={formatDateTime(item.timestamp)} className="shrink-0 tabular-nums">
                {mounted ? timeAgo(item.timestamp) : ''}
              </time>
            </li>
          ))}
        </ol>
      ) : failed ? (
        <AdminErrorState title="Recent activity could not be loaded" className="py-10" />
      ) : (
        <AdminEmptyState
          icon={Activity}
          title="No activity yet"
          description="Sign-ups, finished lessons, capstones and certificates appear here."
          className="py-10"
        />
      )}
    </AdminSection>
  )
}
