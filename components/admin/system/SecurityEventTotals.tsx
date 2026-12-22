'use client'

import React from 'react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { changeInWords, countLabel } from '@/components/admin/system/security-labels'
import { formatNumber } from '@/lib/admin/format'
import type { EventTotal } from '@/lib/admin/security-digest/types'

const COLUMNS: Column<EventTotal>[] = [
  { header: 'Event', className: 'font-medium text-admin-fg', cell: ({ type }) => countLabel(type) },
  { header: 'That day', className: 'tabular-nums', cell: ({ count }) => formatNumber(count) },
  { header: 'Usual per day', className: 'tabular-nums', cell: ({ avg7 }) => formatNumber(avg7) },
  { header: 'Change', className: 'whitespace-nowrap tabular-nums', cell: ({ changePct }) => changeInWords(changePct) },
]

export function SecurityEventTotals({ totals }: { totals: EventTotal[] }) {
  return (
    <AdminDataTable
      label="Security events"
      columns={COLUMNS}
      data={totals}
      keyExtractor={({ type }) => type}
    />
  )
}
