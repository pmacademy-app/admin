import React from 'react'
import Link from 'next/link'
import { ArrowRight, BellRing, TriangleAlert } from 'lucide-react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminAttentionItem } from '@/lib/admin/types'
import { formatNumber } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

/** What is waiting for a person, each with its count and the page that deals with it. */
export function AdminAttentionCenter({
  items,
  partial = false,
}: {
  items: AdminAttentionItem[]
  /** Some counts could not be read, so an empty list does not mean nothing is waiting. */
  partial?: boolean
}) {
  const waiting = items.filter((item) => item.count !== 0)

  return (
    <AdminSection title="Needs attention" icon={BellRing}>
      {waiting.length === 0 ? (
        partial ? (
          <p className="text-sm text-admin-fg-muted">The counts that did load are all at zero.</p>
        ) : (
          <AdminAlert variant="success" title="Nothing is waiting for you" />
        )
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {waiting.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="group flex h-full items-center gap-3 rounded-lg border border-admin-border px-3 py-2.5 transition-colors hover:border-admin-border-strong hover:bg-admin-surface-raised"
              >
                <span
                  className={cn(
                    'min-w-11 text-xl font-semibold tabular-nums',
                    item.severity === 'critical' ? 'text-admin-danger' : 'text-admin-fg'
                  )}
                >
                  {item.count === null ? (
                    <>
                      <TriangleAlert aria-hidden="true" className="size-5" />
                      <span className="sr-only">Alert</span>
                    </>
                  ) : (
                    formatNumber(item.count)
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-admin-fg">{item.label}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-admin-accent group-hover:underline">
                    {item.actionLabel}
                    <ArrowRight aria-hidden="true" className="size-3" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AdminSection>
  )
}
