import React from 'react'
import Link from 'next/link'
import { appLabel } from '@/components/admin/system/error-labels'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'

/**
 * What was recorded with one error: where it happened, the stack, and whatever else is in
 * `details`. The logger redacted every value before it was written.
 */

const KNOWN_FIELDS: Record<string, string> = {
  path: 'Page or route',
  source: 'Source',
  runtime: 'Ran on',
  app: 'App',
  release: 'Release',
  requestId: 'Request ID',
  digest: 'Error digest',
}

const SHOWN_ELSEWHERE = new Set(['stack', 'regression', ...Object.keys(KNOWN_FIELDS)])

function asText(value: unknown): string | null {
  if (typeof value === 'string') return value || null
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function CodeBlock({ title, children }: { title: string; children: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-admin-fg-subtle">{title}</p>
      <pre
        tabIndex={0}
        role="region"
        aria-label={title}
        className="max-h-72 overflow-auto rounded-lg border border-admin-border bg-admin-bg p-3 font-mono text-xs leading-relaxed text-admin-fg"
      >
        {children}
      </pre>
    </div>
  )
}

export function AdminIncidentDetails({
  details,
  userId,
}: {
  details: Record<string, unknown> | null | undefined
  userId?: string | null
}) {
  const data = details ?? {}
  const stack = asText(data.stack)
  const fields = Object.entries(KNOWN_FIELDS).flatMap(([key, label]) => {
    const value = asText(data[key])
    return value === null ? [] : [{ key, label, value: key === 'app' ? appLabel(value) : value }]
  })
  const rest = Object.fromEntries(Object.entries(data).filter(([key]) => !SHOWN_ELSEWHERE.has(key)))
  const hasRest = Object.keys(rest).length > 0

  if (!stack && fields.length === 0 && !userId && !hasRest) {
    return <p className="text-xs text-admin-fg-muted">Nothing more was recorded with this error.</p>
  }

  return (
    <div className="space-y-3" data-testid="incident-details">
      {(fields.length > 0 || userId) && (
        <div className="grid grid-cols-1 gap-2 text-xs text-admin-fg sm:grid-cols-2">
          {fields.map((field) => (
            <AdminDetailItem key={field.key} label={field.label} value={field.value} />
          ))}
          {userId && (
            <AdminDetailItem
              label="User"
              value={
                UUID.test(userId) ? (
                  <Link href={`/admin/users/${userId}`} className="font-medium text-admin-accent hover:underline">
                    Open user
                  </Link>
                ) : (
                  userId
                )
              }
            />
          )}
        </div>
      )}
      {stack && <CodeBlock title="Stack trace">{stack}</CodeBlock>}
      {hasRest && <CodeBlock title="Other details">{JSON.stringify(rest, null, 2)}</CodeBlock>}
    </div>
  )
}
