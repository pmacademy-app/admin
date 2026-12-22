'use client'

import React from 'react'
import { BuilderContributionDetails, BuilderDrawerSection } from '@/components/admin/builders/BuilderContributionDetails'
import { BuilderContributionTimeline } from '@/components/admin/builders/BuilderContributionTimeline'
import { BuilderNoteForm } from '@/components/admin/builders/BuilderNoteForm'
import { BuilderStatusForm } from '@/components/admin/builders/BuilderStatusForm'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { BUILDER_STATUS_VARIANT, builderStatusLabel } from '@/lib/admin/builders-display'
import type { BuilderContributionEventRow, BuilderContributionRow } from '@/lib/builders/contribution-schema'

export type BuilderDrawerDetail =
  | { status: 'ok'; contribution: BuilderContributionRow; events: BuilderContributionEventRow[] }
  | { status: 'not_found' }
  | { status: 'failed' }

type LoadedDetail = Extract<BuilderDrawerDetail, { status: 'ok' }>

function LoadedContribution({ contribution, events }: LoadedDetail) {
  return (
    <div className="space-y-6">
      <BuilderDrawerSection title="Status">
        <AdminStatusBadge
          status={BUILDER_STATUS_VARIANT[contribution.status] ?? 'info'}
          label={builderStatusLabel(contribution.status)}
        />
        <BuilderStatusForm contribution={contribution} />
      </BuilderDrawerSection>
      <BuilderContributionDetails contribution={contribution} />
      <BuilderDrawerSection title="History">
        <BuilderContributionTimeline events={events} />
        <BuilderNoteForm contributionId={contribution.id} />
      </BuilderDrawerSection>
    </div>
  )
}

/** One contribution: where it stands and what can happen next, what was sent, and its history. */
export function BuilderContributionDrawer({
  open,
  detail,
  onClose,
}: {
  open: boolean
  detail: BuilderDrawerDetail | null
  onClose: () => void
}) {
  const contribution = detail?.status === 'ok' ? detail.contribution : null

  return (
    <AdminDrawer
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={contribution?.title ?? 'Contribution'}
      description={contribution?.reference}
      size="lg"
    >
      {detail?.status === 'ok' ? (
        // The forms start empty for another contribution. A refresh after a save keeps what they say.
        <LoadedContribution key={detail.contribution.id} {...detail} />
      ) : detail?.status === 'failed' ? (
        <AdminErrorState
          title="This contribution could not be loaded"
          description="The database did not answer. Try again in a minute."
        />
      ) : (
        <AdminEmptyState title="Contribution not found" description="It may have been removed, or the link is wrong." />
      )}
    </AdminDrawer>
  )
}
