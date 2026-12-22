'use client'

import * as React from 'react'
import Link from 'next/link'
import { Popover } from '@base-ui/react/popover'
import { Bell } from 'lucide-react'
import { useAdminShell } from '@/components/admin/shell/admin-shell-context'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminAttentionItem } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

/** The bell: what is waiting for an admin, most urgent first, with a link to each. */
export function AdminAttentionBell({ items }: { items: AdminAttentionItem[] }) {
  const shellRef = useAdminShell()
  const [open, setOpen] = React.useState(false)
  const total = items.reduce((sum, item) => sum + item.count, 0)

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={total > 0 ? `Needs attention: ${pluralize(total, 'item')}` : 'Needs attention: nothing'}
        className="relative inline-flex size-10 cursor-pointer items-center justify-center rounded-lg text-admin-fg-muted transition-colors hover:bg-admin-surface-raised hover:text-admin-fg data-popup-open:bg-admin-surface-raised data-popup-open:text-admin-fg md:size-9"
      >
        <Bell aria-hidden="true" className="size-5 md:size-4" />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-2.5 top-2.5 size-2 rounded-full bg-admin-danger ring-2 ring-admin-surface md:right-2 md:top-2"
          />
        )}
      </Popover.Trigger>

      <Popover.Portal container={shellRef ?? undefined}>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} collisionPadding={16} className="z-50">
          <Popover.Popup className="w-[calc(100vw-2rem)] max-w-sm origin-(--transform-origin) rounded-2xl border border-admin-border bg-admin-surface p-2 text-admin-fg shadow-popover transition-[scale,opacity] duration-150 ease-out data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-100">
            <Popover.Title className="flex items-center justify-between px-2 pb-1.5 pt-2 text-sm font-semibold">
              Needs attention
              {total > 0 && <span className="tabular-nums text-admin-warning">{formatNumber(total)}</span>}
            </Popover.Title>

            {items.length === 0 ? (
              <p className="px-2 pb-3 pt-1 text-sm text-admin-fg-muted">
                Nothing is waiting. New messages, reviews and errors show up here.
              </p>
            ) : (
              <ul className="max-h-80 overflow-y-auto">
                {items.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className="focus-inset flex min-h-10 items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-admin-surface-raised"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          item.severity === 'critical' ? 'bg-admin-danger' : 'bg-admin-warning'
                        )}
                      />
                      <span className="min-w-0 flex-1">{item.label}</span>
                      <span className="font-semibold tabular-nums">{formatNumber(item.count)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
