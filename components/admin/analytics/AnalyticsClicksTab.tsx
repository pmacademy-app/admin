'use client'

import React, { useState } from 'react'
import { Download } from 'lucide-react'
import { downloadCsv } from '@/components/admin/analytics/key-numbers-csv'
import { GroupSwitch, PagedTable, nameColumn, numberColumn, share, useGroup } from '@/components/admin/analytics/TrafficParts'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSelect } from '@/components/admin/ui/AdminControls'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { TimeSeriesChartLazy } from '@/components/admin/ui/charts-lazy'
import { MeasuredBody } from '@/components/admin/ui/measured'
import { formatDateKey, formatNumber, pluralize } from '@/lib/admin/format'
import {
  CLICKS_FROM,
  changeFrom,
  periodStart,
  periodsBetween,
  totalsBy,
  type AdminTrafficData,
  type ClickRow,
  type Counted,
} from '@/lib/admin/traffic'

const clicks = (row: ClickRow) => row.clicks
const sum = (rows: readonly ClickRow[]) => rows.reduce((total, row) => total + row.clicks, 0)

function ClicksBody({ counted, traffic }: { counted: Counted<ClickRow>; traffic: AdminTrafficData }) {
  const { to, today } = traffic
  const from = counted.firstDay && counted.firstDay > traffic.from ? counted.firstDay : traffic.from
  const [group, setGroup] = useGroup(from, to)
  const [picked, setPage] = useState('')
  const [search, setSearch] = useState('')

  if (!counted.firstDay) return <p className="text-sm text-admin-fg">No clicks were recorded in this period.</p>
  if (to < counted.firstDay) return <p className="text-sm text-admin-fg">Not collected before {formatDateKey(counted.firstDay)}.</p>
  if (counted.tooMany) {
    return (
      <p className="text-sm text-admin-fg" role="status">
        This range holds too many click rows to add up. Choose a shorter range.
      </p>
    )
  }

  const pageNames = totalsBy(counted.rows, (row) => row.path, clicks).map((t) => t.name)
  // A page picked under another range may have no rows in this one.
  const page = pageNames.includes(picked) ? picked : ''
  const query = search.trim().toLowerCase()
  const rows = counted.rows.filter(
    (row) => (!page || row.path === page) && `${row.path} ${row.target}`.toLowerCase().includes(query)
  )
  const total = sum(rows)

  const periods = periodsBetween(from, to, today, group)
  const byPeriod = new Map(totalsBy(rows, (row) => periodStart(row.click_date, group), clicks).map((t) => [t.name, t.count]))
  const counts = periods.map((period) => byPeriod.get(period.start) ?? 0)
  const periodRows = periods
    .map((period, index) => ({ ...period, clicks: counts[index], change: changeFrom(periods, counts, index, CLICKS_FROM) }))
    .reverse()

  const top = totalsBy(rows, (row) => JSON.stringify([row.path, row.target, row.kind]), clicks)
  // Where the links on this page lead, whatever is typed in the search box.
  const next = page
    ? totalsBy(
        counted.rows.filter((row) => row.path === page && row.kind === 'link' && row.target.startsWith('to /')),
        // The website cuts a target at 80 characters.
        (row) => row.target.slice(3) + (row.target.length === 80 ? '…' : ''),
        clicks
      )
    : []
  const nextTotal = next.reduce((all, row) => all + row.count, 0)
  type Total = (typeof top)[number]
  const filters = JSON.stringify([from, to, page, query])

  const download = () =>
    downloadCsv(`prodily-clicks-${from}-to-${to}.csv`, [
      ['Day', 'Page', 'What was clicked', 'Kind', 'Clicks'],
      ...rows.map((row) => [row.click_date, row.path, row.target, row.kind, row.clicks]),
    ])

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <GroupSwitch value={group} onChange={setGroup} />
        <AdminSelect aria-label="Page" value={page} onChange={(event) => setPage(event.target.value)} className="w-56 max-sm:w-full">
          <option value="">All pages</option>
          {pageNames.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </AdminSelect>
        <AdminSearchInput value={search} onValueChange={setSearch} placeholder="Search pages and clicks" className="w-60 max-sm:w-full" />
        <AdminButton icon={Download} onClick={download} disabled={rows.length === 0}>
          Download CSV
        </AdminButton>
      </div>

      <p className="text-sm text-admin-fg" role="status">
        {pluralize(total, 'click')}.
      </p>
      {traffic.from < counted.firstDay && (
        <p className="text-xs text-admin-fg-muted">Clicks were not recorded before {formatDateKey(counted.firstDay)}.</p>
      )}

      <TimeSeriesChartLazy
        points={periods.map((period, index) => ({
          ...(group === 'day' ? { date: period.start } : {}),
          label: period.label,
          clicks: counts[index],
          inProgress: period.running,
        }))}
        series={[{ key: 'clicks', label: 'Clicks', color: 'var(--admin-accent)' }]}
        kind="line"
        unit={`Clicks per ${group}`}
        periodName={group}
      />

      <PagedTable
        key={group}
        resetKey={filters}
        label={`Clicks by ${group}`}
        columns={[
          nameColumn<(typeof periodRows)[number]>('Period', (row) => row.label),
          numberColumn<(typeof periodRows)[number]>('Clicks', (row) => formatNumber(row.clicks)),
          numberColumn<(typeof periodRows)[number]>('Change from the period before', (row) => row.change ?? '-'),
        ]}
        data={periodRows}
        keyExtractor={(row) => row.start}
      />
      {page && (
        <>
          <h3 className="text-sm font-semibold text-admin-fg">Where people go next from this page</h3>
          <PagedTable
            resetKey={filters}
            label="Where people go next from this page"
            columns={[
              nameColumn<Total>('Next page', (row) => row.name),
              numberColumn<Total>('Clicks', (row) => formatNumber(row.count)),
              numberColumn<Total>('Share of these links', (row) => share(row.count, nextTotal)),
            ]}
            data={next}
            keyExtractor={(row) => row.name}
            emptyTitle="No links to other pages were clicked here"
          />
        </>
      )}
      <h3 className="text-sm font-semibold text-admin-fg">Most clicked</h3>
      <PagedTable
        resetKey={filters}
        label="Most clicked"
        columns={[
          nameColumn<Total>('What was clicked', (row) => row.row.target),
          nameColumn<Total>('Page', (row) => row.row.path),
          nameColumn<Total>('Kind', (row) => (row.row.kind === 'link' ? 'Link' : 'Button')),
          numberColumn<Total>('Clicks', (row) => formatNumber(row.count)),
          numberColumn<Total>('Share of clicks', (row) => share(row.count, total)),
        ]}
        data={top}
        keyExtractor={(row) => row.name}
        emptyTitle="No clicks match"
      />
    </>
  )
}

export function AnalyticsClicksTab({ traffic }: { traffic?: AdminTrafficData }) {
  if (!traffic?.clicks) return <AdminErrorState title="The clicks could not be loaded" />
  return (
    <AdminSection title="Clicks on links and buttons" description="Daily totals per page, with nothing about who clicked. Days are in India time.">
      <MeasuredBody value={traffic.clicks}>{(counted) => <ClicksBody counted={counted} traffic={traffic} />}</MeasuredBody>
    </AdminSection>
  )
}
