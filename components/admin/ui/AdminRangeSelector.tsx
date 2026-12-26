'use client'

import React, { useOptimistic, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminDatePicker } from '@/components/admin/ui/AdminDatePicker'
import { EARLIEST_DAY, toDateKey } from '@/lib/admin/dashboard-aggregation'
import { ADMIN_TIME_ZONE } from '@/lib/admin/format'
import type { AdminDateRangeKey } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

const PRESETS: Array<{ key: AdminDateRangeKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
]

const segmentClass = (selected: boolean) =>
  cn(
    'h-7 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors max-sm:h-9 max-sm:flex-1 max-sm:px-1',
    selected
      ? 'bg-admin-accent text-admin-accent-fg'
      : 'text-admin-fg-muted hover:bg-admin-surface-raised hover:text-admin-fg'
  )

/** Two dates and Apply. Nothing loads until both are set, so a half-typed date asks for nothing. */
function CustomRange({
  initialFrom,
  initialTo,
  onApply,
}: {
  initialFrom: string
  initialTo: string
  onApply: (from: string, to: string) => void
}) {
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const today = toDateKey(new Date(), ADMIN_TIME_ZONE)
  const reversed = Boolean(from && to && from > to)
  const ready = from >= EARLIEST_DAY && Boolean(to) && !reversed

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) onApply(from, to)
      }}
    >
      <AdminDatePicker value={from} onValueChange={setFrom} min={EARLIEST_DAY} max={today} aria-label="Start date" className="w-36" />
      <span className="text-xs text-admin-fg-muted">to</span>
      <AdminDatePicker value={to} onValueChange={setTo} min={EARLIEST_DAY} max={today} aria-label="End date" className="w-36" />
      <AdminButton type="submit" disabled={!ready}>
        Apply
      </AdminButton>
      <p role="alert" className="w-full text-xs font-medium text-admin-danger empty:hidden">
        {reversed && 'The start date is after the end date.'}
      </p>
    </form>
  )
}

/** The period a page's numbers cover, kept in the URL as `range`, `from` and `to`. */
export function AdminRangeSelector({ allTime = false }: { allTime?: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const committed = (searchParams.get('range') as AdminDateRangeKey) || '30d'
  // The page answers a new range slowly; the choice shows at once and settles when it loads.
  const [selected, setSelected] = useOptimistic(committed)
  const [choosingDates, setChoosingDates] = useState(false)
  const showDates = choosingDates || selected === 'custom'

  const applyRange = (range: AdminDateRangeKey, dates?: { from: string; to: string }) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('range', range)
    params.delete('from')
    params.delete('to')
    if (dates) {
      params.set('from', dates.from)
      params.set('to', dates.to)
    }
    setChoosingDates(false)
    startTransition(() => {
      setSelected(range)
      router.push(`${pathname}?${params.toString()}`, { scroll: false })
    })
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:flex-1" aria-busy={isPending}>
      <div
        role="group"
        aria-label="Date range"
        className="flex items-center gap-0.5 rounded-lg border border-admin-border-strong bg-admin-surface p-0.5 max-sm:w-full max-sm:flex-wrap"
      >
        {[...PRESETS, ...(allTime ? [{ key: 'all' as const, label: 'All time' }] : [])].map(({ key, label }) => {
          const isSelected = !choosingDates && selected === key
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isSelected}
              onClick={() => applyRange(key)}
              className={segmentClass(isSelected)}
            >
              {label}
            </button>
          )
        })}
        <button
          type="button"
          aria-pressed={showDates}
          onClick={() => setChoosingDates(true)}
          className={segmentClass(showDates)}
        >
          Custom
        </button>
      </div>

      {showDates && (
        <CustomRange
          initialFrom={searchParams.get('from') ?? ''}
          initialTo={searchParams.get('to') ?? ''}
          onApply={(from, to) => applyRange('custom', { from, to })}
        />
      )}
    </div>
  )
}
