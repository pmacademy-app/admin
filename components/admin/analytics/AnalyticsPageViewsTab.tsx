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
import type { PageViewRow } from '@/lib/admin/measurement'
import {
  PAGE_GROUPS,
  VISITS_FROM,
  changeFrom,
  groupOf,
  periodStart,
  periodsBetween,
  totalsBy,
  visitsText,
  type AdminTrafficData,
  type Counted,
} from '@/lib/admin/traffic'

const views = (row: PageViewRow) => row.views
const landings = (row: PageViewRow) => row.landings
const sum = (rows: readonly PageViewRow[], value: (row: PageViewRow) => number) => rows.reduce((total, row) => total + value(row), 0)

// Rows say who counted them; VISITS_FROM decides for one that does not.
const fromGoogle = (row: PageViewRow) => (row.source ? row.source === 'google_analytics' : row.view_date < VISITS_FROM)
const countedBy = (from: string, to: string) =>
  to < VISITS_FROM ? 'Google Analytics' : from < VISITS_FROM ? 'Google Analytics and Prodily' : 'Prodily'

function PageViewsBody({ counted, traffic }: { counted: Counted<PageViewRow>; traffic: AdminTrafficData }) {
  const { to, today } = traffic
  const from = counted.firstDay && counted.firstDay > traffic.from ? counted.firstDay : traffic.from
  const [group, setGroup] = useGroup(from, to)
  const [section, setSection] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState('')

  if (!counted.firstDay) return <p className="text-sm text-admin-fg">No page views were recorded in this period.</p>
  if (to < counted.firstDay) return <p className="text-sm text-admin-fg">Not collected before {formatDateKey(counted.firstDay)}.</p>

  const query = search.trim().toLowerCase()
  const rows = counted.rows.filter(
    (row) =>
      (!section || groupOf(row.path) === section) &&
      (page ? row.path === page : row.path.toLowerCase().includes(query))
  )
  const allViews = sum(rows, views)
  const visits = (count: number) => visitsText(count, from, to)

  const periods = periodsBetween(from, to, today, group)
  const byPeriod = new Map(totalsBy(rows, (row) => periodStart(row.view_date, group), views, landings).map((t) => [t.name, t]))
  const counts = periods.map((period) => byPeriod.get(period.start)?.count ?? 0)
  const periodRows = periods
    .map((period, index) => ({
      ...period,
      views: counts[index],
      visits: visitsText(byPeriod.get(period.start)?.second ?? 0, period.from, period.to),
      // Google counted only visitors who accepted cookies, so growth across the switch is not real.
      change:
        index > 0 && periods[index - 1].start < VISITS_FROM && period.to >= VISITS_FROM
          ? null
          : changeFrom(periods, counts, index, VISITS_FROM),
    }))
    .reverse()

  const pages = totalsBy(rows, (row) => row.path, views, landings)
  const sections = totalsBy(rows, (row) => groupOf(row.path), views, landings)
  const sources = totalsBy(rows.filter((row) => row.landings > 0), (row) => row.source, landings)
  type Total = (typeof pages)[number]
  const filters = JSON.stringify([from, to, section, page, query])

  const download = () =>
    downloadCsv(`prodily-page-views-${from}-to-${to}.csv`, [
      ['Day', 'Page', 'Source', 'Views', 'Visits started', 'Counted by'],
      ...rows.map((row) => {
        const known = row.view_date >= VISITS_FROM
        const by = fromGoogle(row) ? 'Google Analytics, only visitors who accepted cookies' : 'Prodily'
        return [row.view_date, row.path, known ? row.source : 'Not recorded', row.views, known ? row.landings : 'Not recorded', by]
      }),
    ])

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <GroupSwitch value={group} onChange={setGroup} />
        <AdminSelect aria-label="Page group" value={section} onChange={(event) => setSection(event.target.value)} className="w-56 max-sm:w-full">
          <option value="">All page groups</option>
          {PAGE_GROUPS.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </AdminSelect>
        <AdminSearchInput
          value={search}
          onValueChange={(value) => {
            setSearch(value)
            setPage('')
          }}
          placeholder="Search page addresses"
          className="w-60 max-sm:w-full"
        />
        <AdminButton icon={Download} onClick={download} disabled={rows.length === 0}>
          Download CSV
        </AdminButton>
      </div>
      {page && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-admin-fg">
          Showing only <span className="break-all font-semibold">{page}</span>
          <AdminButton onClick={() => setPage('')}>Show all pages</AdminButton>
        </p>
      )}

      <p className="text-sm text-admin-fg" role="status">
        {pluralize(allViews, 'view')}. Visits started: {visits(sum(rows, landings))}.
      </p>
      {traffic.from < counted.firstDay && (
        <p className="text-xs text-admin-fg-muted">Page views were not collected before {formatDateKey(counted.firstDay)}.</p>
      )}
      {from < VISITS_FROM && (
        <p className="text-xs text-admin-fg-muted">
          Days before {formatDateKey(VISITS_FROM)} come from Google Analytics: they count only visitors who accepted cookies, and
          visits and sources were not recorded.
        </p>
      )}

      <TimeSeriesChartLazy
        points={periods.map((period, index) => ({
          ...(group === 'day' ? { date: period.start } : {}),
          label: period.label,
          views: counts[index],
          inProgress: period.running,
        }))}
        series={[{ key: 'views', label: 'Views', color: 'var(--admin-accent)' }]}
        kind="line"
        unit={`Views per ${group}`}
        periodName={group}
      />

      <h3 className="text-sm font-semibold text-admin-fg">Views by {group}</h3>
      <PagedTable
        key={group}
        resetKey={filters}
        label={`Views by ${group}`}
        columns={[
          nameColumn<(typeof periodRows)[number]>('Period', (row) => row.label),
          numberColumn<(typeof periodRows)[number]>('Views', (row) => formatNumber(row.views)),
          numberColumn<(typeof periodRows)[number]>('Change from the period before', (row) => row.change ?? '-'),
          numberColumn<(typeof periodRows)[number]>('Visits started', (row) => row.visits),
          ...(from < VISITS_FROM
            ? [nameColumn<(typeof periodRows)[number]>('Counted by', (row) => countedBy(row.from, row.to))]
            : []),
        ]}
        data={periodRows}
        keyExtractor={(row) => row.start}
      />
      <h3 className="text-sm font-semibold text-admin-fg">Views by page</h3>
      <PagedTable
        resetKey={filters}
        label="Views by page"
        columns={[
          nameColumn<Total>('Page', (row) => row.name),
          numberColumn<Total>('Views', (row) => formatNumber(row.count)),
          numberColumn<Total>('Share of views', (row) => share(row.count, allViews)),
          numberColumn<Total>('Visits started', (row) => visits(row.second)),
        ]}
        data={pages}
        keyExtractor={(row) => row.name}
        onRowClick={(row) => setPage(row.name)}
        rowAriaLabel={(row) => `Show only ${row.name}`}
        emptyTitle="No views match"
      />
      <h3 className="text-sm font-semibold text-admin-fg">Views by group</h3>
      <PagedTable
        resetKey={filters}
        label="Views by group"
        columns={[
          nameColumn<Total>('Group', (row) => row.name),
          numberColumn<Total>('Views', (row) => formatNumber(row.count)),
          numberColumn<Total>('Share of views', (row) => share(row.count, allViews)),
          numberColumn<Total>('Visits started', (row) => visits(row.second)),
        ]}
        data={sections}
        keyExtractor={(row) => row.name}
        emptyTitle="No views match"
      />
      <h3 className="text-sm font-semibold text-admin-fg">Where visitors came from</h3>
      {to < VISITS_FROM ? (
        <p className="text-sm text-admin-fg">Not recorded.</p>
      ) : (
        <PagedTable
          resetKey={filters}
          label="Where visitors came from"
          columns={[
            nameColumn<Total>('Came from', (row) => row.name.replaceAll('_', ' ')),
            numberColumn<Total>('Visits started', (row) => visits(row.count)),
          ]}
          data={sources}
          keyExtractor={(row) => row.name}
          emptyTitle="No visits started"
        />
      )}
    </>
  )
}

export function AnalyticsPageViewsTab({ traffic }: { traffic?: AdminTrafficData }) {
  if (!traffic?.pageViews) return <AdminErrorState title="The page views could not be loaded" />
  return (
    <AdminSection
      title="Public page views"
      description="Views, not unique people, and not every bot is filtered out. Days are in India time."
    >
      <MeasuredBody value={traffic.pageViews}>{(counted) => <PageViewsBody counted={counted} traffic={traffic} />}</MeasuredBody>
    </AdminSection>
  )
}
