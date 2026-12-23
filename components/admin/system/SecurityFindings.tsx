import React from 'react'
import Link from 'next/link'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { countLabel, findingItem, NEXT_STEPS } from '@/components/admin/system/security-labels'
import { SecuritySeverityBadge } from '@/components/admin/system/SecuritySeverityBadge'
import { formatNumber } from '@/lib/admin/format'
import type { CountEntry, Finding } from '@/lib/admin/security-digest/types'

/** Names and how often each was seen. Masked accounts can share a name, so rows go by position. */
export function CountList({ title, rows }: { title: string; rows: CountEntry[] }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <h4 className="text-xs font-semibold text-admin-fg">{title}</h4>
      <dl className="divide-y divide-admin-border text-xs">
        {rows.map((row, index) => (
          <div key={index} className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="min-w-0 text-admin-fg-muted [overflow-wrap:anywhere]">{row.label}</dt>
            <dd className="font-semibold tabular-nums text-admin-fg">{formatNumber(row.count)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** What was found, what to do about it, and the numbers behind it. */
export function SecurityFinding({ finding }: { finding: Finding }) {
  const { counts, topIpBuckets, maskedSubjects, items = [] } = finding.evidence
  const nextStep = NEXT_STEPS[finding.id]
  // This finding lists its counts a second time as items.
  const listed = finding.id === 'rate_limit_trips' ? [] : items

  return (
    <article
      data-finding={finding.id}
      className="space-y-4 rounded-lg border border-admin-border p-4"
    >
      <div className="space-y-1.5">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-admin-fg">{finding.title}</h3>
          <SecuritySeverityBadge severity={finding.severity} />
        </header>
        <p className="max-w-[75ch] text-sm leading-relaxed text-admin-fg-muted">{finding.detail}</p>
      </div>
      {nextStep && (
        <p className="max-w-[75ch] text-sm leading-relaxed text-admin-fg">
          <span className="font-semibold">Next: </span>
          {nextStep.text}{' '}
          {nextStep.link && (
            <Link href={nextStep.link.href} className="font-semibold text-admin-accent underline underline-offset-2">
              {nextStep.link.label}
            </Link>
          )}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {Object.entries(counts).map(([key, value]) => (
          <AdminDetailItem
            key={key}
            label={countLabel(key)}
            value={<span className="text-sm font-semibold tabular-nums text-admin-fg">{formatNumber(value)}</span>}
          />
        ))}
      </div>
      {(topIpBuckets.length > 0 || maskedSubjects.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {topIpBuckets.length > 0 && <CountList title="Networks" rows={topIpBuckets} />}
          {maskedSubjects.length > 0 && <CountList title="Accounts" rows={maskedSubjects} />}
        </div>
      )}
      {listed.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-admin-fg-muted">
          {listed.map((item, index) => (
            <li key={index} className="[overflow-wrap:anywhere]">
              {findingItem(item)}
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
