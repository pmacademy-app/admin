'use client'

import React from 'react'
import Link from 'next/link'
import { readAuditDetails } from '@/components/admin/system/audit-changes'
import { auditTargetLabel } from '@/components/admin/system/audit-target'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import type { AdminAuditEntry } from '@/lib/admin/types'
import { EMPTY_VALUE, formatDateTime } from '@/lib/admin/format'

function Target({ entry }: { entry: AdminAuditEntry }) {
  if (!entry.targetId) return <>{EMPTY_VALUE}</>
  if (entry.targetResource !== 'user') return <span className="font-mono">{entry.targetId}</span>
  return (
    <Link href={`/admin/users/${entry.targetId}`} className="font-medium text-admin-accent hover:underline">
      Open user
    </Link>
  )
}

function Changes({ entry }: { entry: AdminAuditEntry }) {
  const { changes, facts } = readAuditDetails(entry.details)

  return (
    <>
      {changes.length > 0 && (
        <section aria-labelledby="audit-changes" className="space-y-2">
          <h3 id="audit-changes" className="text-sm font-semibold text-admin-fg">
            What changed
          </h3>
          <ul className="space-y-2">
            {changes.map(({ field, before, after }) => (
              <li
                key={field}
                className="space-y-1.5 rounded-lg border border-admin-border p-3 text-xs [overflow-wrap:anywhere]"
              >
                <p className="font-semibold text-admin-fg">{field}</p>
                <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1">
                  <dt className="text-admin-fg-subtle">Before</dt>
                  <dd className="text-admin-fg-muted">{before}</dd>
                  <dt className="text-admin-fg-subtle">After</dt>
                  <dd className="font-medium text-admin-fg">{after}</dd>
                </dl>
              </li>
            ))}
          </ul>
        </section>
      )}

      {facts.length > 0 && (
        <section aria-labelledby="audit-facts" className="space-y-2">
          <h3 id="audit-facts" className="text-sm font-semibold text-admin-fg">
            Recorded with it
          </h3>
          <dl className="divide-y divide-admin-border rounded-lg border border-admin-border text-xs [overflow-wrap:anywhere]">
            {facts.map(({ label, value }) => (
              <div key={label} className="grid grid-cols-[8rem_1fr] gap-3 px-3 py-2">
                <dt className="text-admin-fg-subtle">{label}</dt>
                <dd className="text-admin-fg">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {changes.length === 0 && facts.length === 0 && (
        <p className="text-xs text-admin-fg-muted">Nothing more was recorded with this action.</p>
      )}
    </>
  )
}

/** One action an admin took: who, when, on what, and what it changed. */
export function AdminAuditEntryDrawer({ entry, onClose }: { entry: AdminAuditEntry | null; onClose: () => void }) {
  return (
    <AdminDrawer
      open={entry !== null}
      onOpenChange={(open) => !open && onClose()}
      title={entry?.label ?? 'Audit entry'}
      description={entry && `${entry.adminEmail}, ${formatDateTime(entry.createdAt)}`}
    >
      {entry && (
        <>
          <div className="grid grid-cols-2 gap-3 text-xs text-admin-fg">
            <AdminDetailItem label="Target" value={auditTargetLabel(entry.targetResource)} />
            <AdminDetailItem label="Target ID" value={<Target entry={entry} />} />
          </div>
          <Changes entry={entry} />
          <p className="font-mono text-xs text-admin-fg-subtle [overflow-wrap:anywhere]">
            <span className="font-sans">Action key </span>
            {entry.action}
          </p>
        </>
      )}
    </AdminDrawer>
  )
}
