'use client'

import React from 'react'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { AdminDataTable, Column } from '@/components/admin/ui/AdminDataTable'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { CapstoneReviewDrawer } from '@/components/admin/moderation/CapstoneReviewDrawer'
import { computeReviewAge, type ReviewAgeTier } from '@/lib/admin/capstone-review-aging'
import type { AdminCapstoneListRow, AdminCapstoneRow } from '@/lib/admin/achievements-aggregation'
import type { ModerationParamsPatch } from '@/components/admin/moderation/ModerationWorkspace'
import { formatDate, formatNumber } from '@/lib/admin/format'

interface CapstonesViewProps {
  /** One server page, already filtered and in review-aging order (getCapstonesPage). */
  capstones: AdminCapstoneListRow[]
  /** Raw `status` URL param; unknown or absent means 'all'. */
  status: string | null
  onParamsChange: (patch: ModerationParamsPatch) => void
  selectedCapstoneId: string | null
  selectedCapstoneDetail: AdminCapstoneRow | null
}

const STATUS_FILTERS = ['all', 'submitted', 'reviewed', 'draft']

/**
 * Maps a capstone row onto the badge variant: pending while awaiting review,
 * published when reviewed + public, neutral when reviewed + kept private.
 *
 * Schema notes (spec §5.7 moderation statuses):
 * - "In Review" (G1): the schema has no in-review state — a submission is
 *   either `submitted` (awaiting review) or `reviewed`. No "In Review" filter
 *   or badge is offered because the data model cannot represent it.
 * - "Rejected" (G3): the schema has no `rejected` status. A rejected capstone
 *   is stored as `reviewed` + `is_public: false`, which renders as the neutral
 *   "archived" badge with "Private" visibility — the accurate representation.
 */
function capstoneStatusVariant(c: AdminCapstoneListRow): string {
  if (c.status === 'submitted') return 'pending'
  if (c.status === 'reviewed') return c.isPublic ? 'published' : 'archived'
  return 'draft'
}

/** Tailwind classes per aging tier. Descriptive emphasis only — not an SLA/deadline. */
const AGE_TIER_CLASS: Record<ReviewAgeTier, string> = {
  fresh: 'text-admin-fg-muted',
  waiting: 'text-admin-warning',
  aging: 'text-admin-danger font-bold',
  reviewed: 'text-admin-success',
}

export function CapstonesView({
  capstones,
  status,
  onParamsChange,
  selectedCapstoneId,
  selectedCapstoneDetail,
}: CapstonesViewProps) {
  const statusFilter = status && STATUS_FILTERS.includes(status) ? status : 'all'
  const pushParams = onParamsChange

  const handleSelect = (id: string) => pushParams({ capstone: id })

  const handleClose = () => pushParams({ capstone: undefined })

  const columns: Column<AdminCapstoneListRow>[] = [
    {
      header: 'Learner',
      cell: (c) => (
        <div>
          <p className="font-bold text-admin-fg text-xs">{c.learnerName}</p>
          <p className="text-xs text-admin-fg-muted font-mono">{c.moduleSlug}</p>
        </div>
      ),
    },
    {
      header: 'Capstone',
      cell: (c) => (
        <div className="max-w-xs">
          <p className="text-xs font-semibold text-admin-fg truncate">{c.capstoneTitle}</p>
          <p className="text-xs text-admin-fg-muted truncate">{c.moduleTitle}</p>
        </div>
      ),
    },
    {
      header: 'Status',
      cell: (c) => (
        <AdminStatusBadge status={capstoneStatusVariant(c)} label={c.status.toUpperCase()} />
      ),
    },
    {
      header: 'Visibility',
      cell: (c) => (
        <AdminStatusBadge
          status={c.isPublic ? 'published' : 'archived'}
          label={c.isPublic ? 'Public' : 'Private'}
        />
      ),
    },
    {
      header: 'Public page',
      cell: (c) =>
        c.publicPath ? (
          <a
            href={c.publicPath}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-admin-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/50 rounded"
          >
            View public page
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : (
          <span className="text-xs text-admin-fg-muted" title="Shown once the capstone is reviewed and public and the learner's portfolio is public.">
            —
          </span>
        ),
    },
    {
      header: 'Words',
      cell: (c) => <span className="text-admin-fg-muted tabular-nums text-xs">{formatNumber(c.wordCount)}</span>,
    },
    {
      header: 'Submitted',
      cell: (c) => (
        <span className="text-admin-fg-muted tabular-nums text-xs">
          {formatDate(c.submittedAt)}
        </span>
      ),
    },
    {
      header: 'Review age',
      cell: (c) => {
        const age = computeReviewAge(c.submittedAt, c.reviewedAt)
        return (
          <span className={`tabular-nums text-xs ${AGE_TIER_CLASS[age.tier]}`} title={
            age.awaitingReview
              ? 'Elapsed time since submission (not a review deadline).'
              : 'Time from submission to first review.'
          }>
            {age.label}
          </span>
        )
      },
    },
  ]

  return (
    <div className="space-y-4">
      {/* Status filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => pushParams({ status: f === 'all' ? undefined : f })}
            aria-pressed={statusFilter === f}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-colors ${
              statusFilter === f
                ? 'bg-admin-accent-soft text-admin-accent border border-admin-accent/25'
                : 'bg-admin-surface text-admin-fg-muted hover:text-admin-fg border border-admin-border'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <p className="text-xs text-admin-fg-muted">
        Publishing refreshes the share card for the learner&apos;s public capstone page.
      </p>

      {capstones.length === 0 ? (
        <AdminEmptyState
          icon={AlertTriangle}
          title="No capstone submissions found"
          description="Capstone projects submitted by learners will appear here for review."
        />
      ) : (
        <AdminDataTable
          columns={columns}
          data={capstones}
          keyExtractor={(c) => c.id}
          onRowClick={(c) => handleSelect(c.id)}
          rowAriaLabel={(c) => `Open review for ${c.learnerName}'s capstone`}
          emptyTitle="No capstone submissions found"
          emptyDescription="Capstone projects submitted by learners will appear here for review."
        />
      )}

      <CapstoneReviewDrawer
        capstoneId={selectedCapstoneId}
        capstone={selectedCapstoneDetail}
        isOpen={Boolean(selectedCapstoneId)}
        onClose={handleClose}
      />
    </div>
  )
}