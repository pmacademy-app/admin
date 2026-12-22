import React from 'react'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { Fact, FactList } from '@/components/admin/users/detail-rows'
import { formatDate } from '@/lib/admin/format'
import type { AdminUserProofSummary } from '@/lib/admin/user-proof-service'

/**
 * How close one learner is to a public portfolio and the Fellow title, and what comes next.
 * Fellow is a title. It is never called a certificate or a credential.
 */

const FELLOW_STATE: Record<AdminUserProofSummary['fellowState'], { label: string; status: string }> = {
  not_eligible: { label: 'Not eligible yet', status: 'neutral' },
  eligible: { label: 'Eligible, not requested', status: 'info' },
  pending: { label: 'Request pending', status: 'pending' },
  approved: { label: 'Fellow', status: 'success' },
  rejected: { label: 'Request declined', status: 'danger' },
}

const REQUEST_STATUS: Record<NonNullable<AdminUserProofSummary['latestRequest']>['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Declined',
}

const REMINDER_NAME: Record<NonNullable<AdminUserProofSummary['lastNudge']>['key'], string> = {
  'nudge.portfolio_ready': 'Publish your portfolio',
  'nudge.fellow_eligible': 'Request the Fellow title',
}

function portfolioState(portfolio: AdminUserProofSummary['portfolio']): { label: string; status: string } {
  if (portfolio.isPublic) return { label: 'Public', status: 'success' }
  if (portfolio.readyButPrivate) return { label: 'Ready but private', status: 'warning' }
  return { label: 'Not ready', status: 'neutral' }
}

const None = () => <span className="font-normal text-admin-fg-muted">None</span>
const Detail = ({ children }: { children: React.ReactNode }) => (
  <span className="block font-normal text-admin-fg-muted">{children}</span>
)

export function UserProofPanel({ proof }: { proof: AdminUserProofSummary | null }) {
  return (
    <AdminSection title="Portfolio and Fellow">
      {proof ? (
        <ProofDetails proof={proof} />
      ) : (
        <AdminLoadWarning message="Portfolio and Fellow details could not be loaded" />
      )}
    </AdminSection>
  )
}

function ProofDetails({ proof }: { proof: AdminUserProofSummary }) {
  const portfolio = portfolioState(proof.portfolio)
  const fellow = FELLOW_STATE[proof.fellowState]
  const { latestRequest, lastNudge } = proof

  return (
    <>
      <div>
        <p className="text-xs text-admin-fg-muted">Next step</p>
        <p className="text-sm font-semibold text-admin-fg" data-testid="proof-next-step">
          {proof.nextStep.text}
        </p>
      </div>
      <FactList>
        <Fact label="Portfolio">
          <AdminStatusBadge status={portfolio.status} label={portfolio.label} />
          <Detail>{proof.portfolio.readinessPercent}% ready</Detail>
        </Fact>
        <Fact label="Fellow">
          <AdminStatusBadge status={fellow.status} label={fellow.label} />
        </Fact>
        <Fact label="Latest request">
          {latestRequest ? (
            <>
              {REQUEST_STATUS[latestRequest.status]}
              <Detail>
                Requested {formatDate(latestRequest.requestedAt)}
                {latestRequest.reviewedAt && `, reviewed ${formatDate(latestRequest.reviewedAt)}`}
              </Detail>
            </>
          ) : (
            <None />
          )}
        </Fact>
        <Fact label="Next capstone">{proof.nextCapstone?.title ?? <None />}</Fact>
        <Fact label="Last reminder">
          {lastNudge ? (
            <>
              {REMINDER_NAME[lastNudge.key]}
              {lastNudge.round === 'reminder' && ' (second time)'}
              <Detail>
                {lastNudge.heldOut ? 'Not sent, in the comparison group' : 'Sent'}, {formatDate(lastNudge.at)}
              </Detail>
            </>
          ) : (
            <None />
          )}
        </Fact>
      </FactList>
    </>
  )
}
