import React from 'react'
import Link from 'next/link'
import { AlertTriangle, Database, History, ListChecks, Network, ShieldCheck } from 'lucide-react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { changeInWords, sourceLabel } from '@/components/admin/system/security-labels'
import { SecurityEventTotals } from '@/components/admin/system/SecurityEventTotals'
import { CountList, SecurityFinding } from '@/components/admin/system/SecurityFindings'
import { SecuritySeverityBadge } from '@/components/admin/system/SecuritySeverityBadge'
import { formatDateKey, formatDateTime, formatNumber, pluralize } from '@/lib/admin/format'
import type { DigestListItem, DigestPageData } from '@/lib/admin/security-digest/read'
import {
  SECURITY_EVENTS_MIGRATION,
  type DigestSummary,
  type SecurityDigestRow,
} from '@/lib/admin/security-digest/types'
import { cn } from '@/lib/utils'

function headline({ summary, findings }: SecurityDigestRow): string {
  if (findings.length > 0) return summary.headline
  return summary.dataGaps.length > 0
    ? 'Nothing unusual in the data that could be read.'
    : 'Nothing unusual was found.'
}

/** A count whose source could not be read in full is at least this much. A 0 then says nothing. */
function countOf(value: number, isComplete: boolean): string {
  if (isComplete) return formatNumber(value)
  return value === 0 ? 'Not known' : `At least ${formatNumber(value)}`
}

function DayInNumbers({ summary: { signups, errors, dataGaps } }: { summary: DigestSummary }) {
  const knowsErrors = !dataGaps.includes('system_errors')
  const knowsSignups = !dataGaps.includes('users')
  const items = [
    {
      label: 'New accounts',
      value: countOf(signups.count, knowsSignups),
      note: knowsSignups && changeInWords(signups.changePct),
    },
    {
      label: 'System errors',
      value: countOf(errors.total, knowsErrors),
      note: knowsErrors && `${formatNumber(errors.bySeverity.critical)} critical`,
    },
    {
      label: 'New problems',
      value: countOf(errors.newFingerprints, knowsErrors),
      note: knowsErrors && `${formatNumber(errors.regressions)} came back`,
    },
    {
      label: 'Sign-in errors',
      value: countOf(errors.byCategory.auth, knowsErrors),
      note: knowsErrors && pluralize(errors.byCategory.webhook, 'webhook error'),
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(({ label, value, note }) => (
        <AdminDetailItem
          key={label}
          label={label}
          value={
            <>
              <p className="text-lg font-semibold tabular-nums text-admin-fg">{value}</p>
              {note && <p className="text-xs text-admin-fg-muted">{note}</p>}
            </>
          }
        />
      ))}
    </div>
  )
}

function DigestDetail({ digest }: { digest: SecurityDigestRow }) {
  const { summary, findings } = digest
  const totals = summary.totals.filter(({ count, avg7 }) => count > 0 || avg7 > 0)
  const knowsEvents = !summary.dataGaps.includes('security_event_counts')

  return (
    <div className="space-y-6">
      <AdminSection
        title={`Summary for ${formatDateKey(digest.day)}`}
        icon={ShieldCheck}
        meta={`Generated ${formatDateTime(digest.generated_at)}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <SecuritySeverityBadge severity={digest.severity} />
          <p data-testid="security-digest-headline" className="min-w-0 text-sm font-medium text-admin-fg">
            {headline(digest)}
          </p>
        </div>
        {summary.dataGaps.length > 0 && (
          <AdminAlert
            variant="warning"
            title="This summary is incomplete"
            description={`Not read in full: ${summary.dataGaps.map(sourceLabel).join(', ')}. Generate it again to fill the gaps.`}
          />
        )}
        <DayInNumbers summary={summary} />
      </AdminSection>

      {findings.length > 0 && (
        <AdminSection title="Findings" icon={AlertTriangle} meta={pluralize(findings.length, 'finding')}>
          {findings.map((finding) => (
            <SecurityFinding key={finding.id} finding={finding} />
          ))}
        </AdminSection>
      )}

      {(summary.topIpBuckets.length > 0 || summary.topAccounts.length > 0) && (
        <AdminSection
          title="Most failed attempts"
          icon={Network}
          description="Networks are shortened and accounts are masked, so nobody can be looked up from here."
        >
          <div className="grid gap-6 sm:grid-cols-2">
            {summary.topIpBuckets.length > 0 && <CountList title="Networks" rows={summary.topIpBuckets} />}
            {summary.topAccounts.length > 0 && <CountList title="Accounts" rows={summary.topAccounts} />}
          </div>
        </AdminSection>
      )}

      <AdminSection
        title="All security events"
        icon={ListChecks}
        description="Usual is the average of the 7 days before."
      >
        {totals.length > 0 ? (
          <SecurityEventTotals totals={totals} />
        ) : (
          <p className="text-sm text-admin-fg-muted">
            {knowsEvents
              ? 'None on this day or in the week before.'
              : 'The security events of this day could not be read.'}
          </p>
        )}
      </AdminSection>
    </div>
  )
}

function DigestHistory({ history, selectedDay }: { history: DigestListItem[]; selectedDay: string | null }) {
  return (
    <AdminSection title="Last 30 summaries" icon={History} className="self-start">
      <ul data-testid="security-digest-history" className="-mx-2 space-y-0.5">
        {history.map(({ day, severity }) => (
          <li key={day}>
            <Link
              href={`/admin/security?day=${day}`}
              aria-current={day === selectedDay ? 'page' : undefined}
              className={cn(
                'flex min-h-9 items-center justify-between gap-2 rounded-lg px-2 text-xs tabular-nums transition-colors',
                day === selectedDay
                  ? 'bg-admin-accent-soft font-semibold text-admin-accent'
                  : 'text-admin-fg hover:bg-admin-surface-raised'
              )}
            >
              {formatDateKey(day)}
              <SecuritySeverityBadge severity={severity} />
            </Link>
          </li>
        ))}
      </ul>
    </AdminSection>
  )
}

/** The chosen day next to the last 30, or why there is nothing to show. */
export function SecurityDigestView({ data, requestedDay }: { data: DigestPageData; requestedDay: string | null }) {
  if (data.status === 'not_set_up') {
    return (
      <AdminEmptyState
        icon={Database}
        title="The security check is not set up in this database yet"
        description={`Nothing is being counted, so there is nothing to report. Apply the migration ${SECURITY_EVENTS_MIGRATION} from the web repo. The first summary appears the night after.`}
      />
    )
  }
  if (data.status === 'error') {
    return (
      <AdminErrorState
        title="The security summaries could not be loaded"
        description="The database did not answer. Try again in a minute."
      />
    )
  }

  const { history, selected } = data
  const detail = selected ? (
    <DigestDetail digest={selected} />
  ) : (
    <AdminEmptyState
      icon={ShieldCheck}
      title={requestedDay ? `No summary for ${formatDateKey(requestedDay)}` : 'No summaries yet'}
      description="One is written every night at 1:00 AM India time for the day before. You can also generate one now."
    />
  )
  if (history.length === 0) return detail
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0">{detail}</div>
      <DigestHistory history={history} selectedDay={selected?.day ?? null} />
    </div>
  )
}
