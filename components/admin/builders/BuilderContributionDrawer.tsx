'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { BuilderContributionTimeline } from '@/components/admin/builders/BuilderContributionTimeline'
import { apiPatch, apiPost } from '@/lib/api/client'
import type { AdminBuilderContributionResponse } from '@/lib/api/contracts/admin'
import {
  BUILDER_STATUS_VARIANT,
  builderMailtoHref,
  builderStatusLabel,
  isRenderableLink,
} from '@/lib/admin/builders-display'
import {
  CONTRIBUTION_LIMITS,
  CONTRIBUTION_TRANSITIONS,
  CONTRIBUTION_TYPE_LABELS,
  CREDIT_PREFERENCE_LABELS,
  transitionNeedsOutcome,
  transitionNeedsReason,
  type BuilderContributionEventRow,
  type BuilderContributionRow,
  type ContributionStatus,
} from '@/lib/builders/contribution-schema'

export type BuilderDrawerDetail =
  | { status: 'ok'; contribution: BuilderContributionRow; events: BuilderContributionEventRow[] }
  | { status: 'not_found' }
  | { status: 'failed' }

interface BuilderContributionDrawerProps {
  open: boolean
  detail: BuilderDrawerDetail | null
  onClose: () => void
}

type FormMessage = { variant: 'danger' | 'warning' | 'success'; title: string; description?: string; stale?: boolean }

const fieldClass =
  'w-full rounded-lg border border-admin-border bg-admin-surface px-3 py-2 text-sm text-admin-fg placeholder:text-admin-fg-subtle outline-none focus-visible:border-admin-accent/60 focus-visible:ring-2 focus-visible:ring-admin-accent/30'
const sectionTitle = 'text-[11px] font-bold uppercase tracking-wider text-admin-fg-subtle'

function formatDate(iso: string | null): string {
  if (!iso) return 'Not yet'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** A submitted link: an anchor only when it is a safe https URL, plain text otherwise. */
function SubmittedLink({ value }: { value: string }) {
  if (!isRenderableLink(value)) {
    return (
      <span className="break-all text-xs text-admin-fg-muted" data-testid="builder-unsafe-link">
        {value} (not opened: not an https link)
      </span>
    )
  }
  return (
    <a
      href={value}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className="inline-flex items-start gap-1 break-all text-xs font-medium text-admin-accent underline-offset-2 hover:underline"
    >
      <span>{value}</span>
      <ExternalLink className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
    </a>
  )
}

function errorToMessage(error: { status: number; code: string; message: string }): FormMessage {
  if (error.status === 409 || error.code === 'STALE') {
    return {
      variant: 'danger',
      title: 'Someone else changed this contribution',
      description: 'Your change was not saved. Reload to see the latest status, then try again.',
      stale: true,
    }
  }
  return { variant: 'danger', title: 'Could not save', description: error.message }
}

/**
 * The detail drawer for one Builders contribution: every submitted field (text shown as
 * plain text with line breaks kept), the contributor's links (anchors only for https), a
 * mailto button, the status control (only the allowed next statuses, with a required reason
 * or outcome note when the rules ask for one), a note composer and the history.
 */
export function BuilderContributionDrawer({ open, detail, onClose }: BuilderContributionDrawerProps) {
  const contribution = detail?.status === 'ok' ? detail.contribution : null
  const title = contribution ? contribution.reference : 'Contribution'

  return (
    <AdminDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={title}
      description={contribution ? contribution.title : undefined}
      size="lg"
    >
      {!detail || detail.status === 'not_found' ? (
        <AdminAlert variant="warning" title="Contribution not found" description="It may have been removed, or the link is wrong." />
      ) : detail.status === 'failed' ? (
        <AdminAlert variant="danger" title="Unable to load this contribution" description="Try again in a moment." />
      ) : (
        // Keyed by id so the forms reset when another contribution opens, while a refresh
        // after a save keeps the confirmation message on screen.
        <ContributionDetail
          key={detail.contribution.id}
          contribution={detail.contribution}
          events={detail.events}
        />
      )}
    </AdminDrawer>
  )
}

function ContributionDetail({
  contribution,
  events,
}: {
  contribution: BuilderContributionRow
  events: BuilderContributionEventRow[]
}) {
  const links = Array.isArray(contribution.links) ? contribution.links : []

  return (
    <div className="space-y-6 pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <AdminStatusBadge
          status={BUILDER_STATUS_VARIANT[contribution.status] ?? 'info'}
          label={builderStatusLabel(contribution.status)}
        />
        <span className="text-xs text-admin-fg-muted">
          {CONTRIBUTION_TYPE_LABELS[contribution.contribution_type] ?? contribution.contribution_type}
        </span>
      </div>

      <section className="space-y-3">
        <h3 className={sectionTitle}>Contributor</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <AdminDetailItem label="Name" value={<span className="break-words text-sm text-admin-fg">{contribution.name}</span>} />
          <AdminDetailItem label="Email" value={<span className="break-all font-mono text-xs text-admin-fg">{contribution.email}</span>} />
          <AdminDetailItem
            label="LinkedIn"
            value={contribution.linkedin_url ? <SubmittedLink value={contribution.linkedin_url} /> : <span className="text-xs text-admin-fg-muted">Not given</span>}
          />
          <AdminDetailItem
            label="Credit preference"
            value={
              <span className="text-xs text-admin-fg">
                {CREDIT_PREFERENCE_LABELS[contribution.credit_preference] ?? contribution.credit_preference}
              </span>
            }
          />
          <AdminDetailItem
            label="Account"
            value={<span className="text-xs text-admin-fg">{contribution.user_id ? 'Signed in when submitting' : 'Submitted without an account'}</span>}
          />
          <AdminDetailItem
            label="Terms"
            value={
              <span className="text-xs text-admin-fg">
                Version {contribution.terms_version}, accepted {formatDate(contribution.terms_accepted_at)}
              </span>
            }
          />
        </div>
        <a
          href={builderMailtoHref(contribution.email, contribution.reference, contribution.title)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-admin-border px-3 py-1.5 text-xs font-semibold text-admin-fg-muted transition-colors hover:bg-admin-surface-raised hover:text-admin-fg"
        >
          <Mail className="size-3.5" aria-hidden="true" /> Email contributor
        </a>
      </section>

      <section className="space-y-3">
        <h3 className={sectionTitle}>Contribution</h3>
        <AdminDetailItem label="Title" value={<p className="break-words text-sm font-semibold text-admin-fg">{contribution.title}</p>} />
        <AdminDetailItem
          label="Description"
          value={
            <p className="whitespace-pre-wrap break-words text-sm text-admin-fg" data-testid="builder-description">
              {contribution.description}
            </p>
          }
        />
        <AdminDetailItem
          label="Links"
          value={
            links.length === 0 ? (
              <span className="text-xs text-admin-fg-muted">No links</span>
            ) : (
              <ul className="space-y-1.5">
                {links.map((link, i) => (
                  <li key={`${i}:${link}`}>
                    <SubmittedLink value={link} />
                  </li>
                ))}
              </ul>
            )
          }
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <AdminDetailItem label="Submitted" value={<span className="text-xs text-admin-fg">{formatDate(contribution.created_at)}</span>} />
          <AdminDetailItem label="Last updated" value={<span className="text-xs text-admin-fg">{formatDate(contribution.updated_at)}</span>} />
          <AdminDetailItem label="First reviewed" value={<span className="text-xs text-admin-fg">{formatDate(contribution.first_reviewed_at)}</span>} />
          <AdminDetailItem label="Status changed" value={<span className="text-xs text-admin-fg">{formatDate(contribution.status_changed_at)}</span>} />
        </div>
        {contribution.decision_reason && (
          <AdminDetailItem
            label="Latest reason"
            value={<p className="whitespace-pre-wrap break-words text-xs text-admin-fg">{contribution.decision_reason}</p>}
          />
        )}
        {contribution.outcome_note && (
          <AdminDetailItem
            label="Outcome"
            value={<p className="whitespace-pre-wrap break-words text-xs text-admin-fg">{contribution.outcome_note}</p>}
          />
        )}
      </section>

      <StatusControl contribution={contribution} />
      <NoteComposer contributionId={contribution.id} />

      <section className="space-y-3">
        <h3 className={sectionTitle}>History</h3>
        <BuilderContributionTimeline events={events} />
      </section>
    </div>
  )
}

function MessageBanner({ message, onReload }: { message: FormMessage; onReload: () => void }) {
  return (
    <div role={message.variant === 'danger' ? 'alert' : 'status'}>
      <AdminAlert
        variant={message.variant}
        title={message.title}
        description={message.description}
        action={
          message.stale ? (
            <Button type="button" variant="admin" size="sm" onClick={onReload}>
              Reload
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}

function StatusControl({ contribution }: { contribution: BuilderContributionRow }) {
  const router = useRouter()
  const nextStatuses = CONTRIBUTION_TRANSITIONS[contribution.status] ?? []
  const [toStatus, setToStatus] = React.useState<ContributionStatus | ''>('')
  const [reason, setReason] = React.useState('')
  const [outcome, setOutcome] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState<FormMessage | null>(null)

  const needsReason = toStatus !== '' && transitionNeedsReason(contribution.status, toStatus)
  const needsOutcome = toStatus !== '' && transitionNeedsOutcome(toStatus)
  const canSubmit =
    toStatus !== '' && !saving && (!needsReason || reason.trim().length > 0) && (!needsOutcome || outcome.trim().length > 0)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (toStatus === '' || !canSubmit) return
    setSaving(true)
    setMessage(null)
    const result = await apiPatch<AdminBuilderContributionResponse>(
      `/api/admin/builders/contributions/${contribution.id}`,
      {
        expectedStatus: contribution.status,
        toStatus,
        ...(needsReason || reason.trim() ? { reason: reason.trim() } : {}),
        ...(needsOutcome ? { outcomeNote: outcome.trim() } : {}),
      }
    )
    setSaving(false)
    if (!result.ok) {
      setMessage(errorToMessage(result.error))
      return
    }
    setToStatus('')
    setReason('')
    setOutcome('')
    setMessage(
      result.data.auditRecorded
        ? { variant: 'success', title: `Moved to ${builderStatusLabel(toStatus)}` }
        : {
            variant: 'warning',
            title: `Moved to ${builderStatusLabel(toStatus)}`,
            description: 'The change was saved, but the admin audit log could not record it. Tell an engineer.',
          }
    )
    router.refresh()
  }

  return (
    <section className="space-y-3">
      <h3 className={sectionTitle}>Status</h3>
      {nextStatuses.length === 0 ? (
        <p className="text-xs text-admin-fg-muted">
          {builderStatusLabel(contribution.status)} is final. The status cannot change from here.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-3 rounded-xl border border-admin-border bg-admin-surface-raised p-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-admin-fg">Move to</span>
            <select
              value={toStatus}
              onChange={(e) => setToStatus(e.target.value as ContributionStatus | '')}
              className={fieldClass}
              aria-label="Move to status"
            >
              <option value="">Choose a status</option>
              {nextStatuses.map((status) => (
                <option key={status} value={status}>
                  {builderStatusLabel(status)}
                </option>
              ))}
            </select>
          </label>
          {needsReason && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-admin-fg">Reason (required)</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={CONTRIBUTION_LIMITS.reasonMax}
                rows={3}
                required
                className={fieldClass}
                aria-label="Reason"
              />
            </label>
          )}
          {needsOutcome && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-admin-fg">What shipped (required)</span>
              <textarea
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                maxLength={CONTRIBUTION_LIMITS.reasonMax}
                rows={3}
                required
                className={fieldClass}
                aria-label="Outcome note"
              />
            </label>
          )}
          <Button type="submit" variant="admin" size="sm" disabled={!canSubmit} loading={saving}>
            Update status
          </Button>
        </form>
      )}
      {message && <MessageBanner message={message} onReload={() => router.refresh()} />}
    </section>
  )
}

function NoteComposer({ contributionId }: { contributionId: string }) {
  const router = useRouter()
  const [body, setBody] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [message, setMessage] = React.useState<FormMessage | null>(null)
  const length = body.trim().length
  const canSubmit = !saving && length >= 1 && length <= CONTRIBUTION_LIMITS.noteMax

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    setSaving(true)
    setMessage(null)
    const result = await apiPost<AdminBuilderContributionResponse>(
      `/api/admin/builders/contributions/${contributionId}/notes`,
      { body: body.trim() }
    )
    setSaving(false)
    if (!result.ok) {
      setMessage(errorToMessage(result.error))
      return
    }
    setBody('')
    setMessage(
      result.data.auditRecorded
        ? { variant: 'success', title: 'Note added' }
        : {
            variant: 'warning',
            title: 'Note added',
            description: 'The note was saved, but the admin audit log could not record it. Tell an engineer.',
          }
    )
    router.refresh()
  }

  return (
    <section className="space-y-3">
      <h3 className={sectionTitle}>Internal note</h3>
      <form onSubmit={submit} className="space-y-2">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={CONTRIBUTION_LIMITS.noteMax}
          rows={3}
          placeholder="Visible to admins only."
          className={fieldClass}
          aria-label="Note"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[11px] text-admin-fg-subtle">
            {length} / {CONTRIBUTION_LIMITS.noteMax}
          </span>
          <Button type="submit" variant="admin" size="sm" disabled={!canSubmit} loading={saving}>
            Add note
          </Button>
        </div>
      </form>
      {message && <MessageBanner message={message} onReload={() => router.refresh()} />}
    </section>
  )
}
