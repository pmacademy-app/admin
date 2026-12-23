import React from 'react'

/** Label and value lines, for facts about one person. */
export function FactList({ children }: { children: React.ReactNode }) {
  return <dl className="divide-y divide-admin-border">{children}</dl>
}

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-xs first:pt-0 last:pb-0">
      <dt className="shrink-0 text-admin-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-admin-fg [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** A short list inside a section: what it is on the left, state and date on the right. */
export function RecordList({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-admin-border">{children}</ul>
}

export function RecordRow({
  title,
  detail,
  children,
}: {
  title: React.ReactNode
  detail?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-xs first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
        <p className="font-medium text-admin-fg">{title}</p>
        {detail && <p className="text-admin-fg-muted">{detail}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2 tabular-nums text-admin-fg-muted">{children}</div>
    </li>
  )
}

/** One thing an admin can change about a person: how it stands, what it does, and the buttons. */
export function AccountControl({
  title,
  state,
  children,
  actions,
}: {
  title: string
  state: React.ReactNode
  /** What it does, in a sentence or two. */
  children: React.ReactNode
  actions: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold text-admin-fg">{title}</h3>
          {state}
        </div>
        <p className="max-w-prose text-xs leading-relaxed text-admin-fg-muted">{children}</p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
    </div>
  )
}
