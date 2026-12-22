import React from 'react'
import { ExternalLink, Mail } from 'lucide-react'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { builderMailtoHref, isRenderableLink } from '@/lib/admin/builders-display'
import { formatDateTime } from '@/lib/admin/format'
import {
  CONTRIBUTION_TYPE_LABELS,
  CREDIT_PREFERENCE_LABELS,
  type BuilderContributionRow,
} from '@/lib/builders/contribution-schema'

const orNotYet = (iso: string | null) => (iso ? formatDateTime(iso) : 'Not yet')

export function BuilderDrawerSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-admin-fg">{title}</h3>
      {children}
    </section>
  )
}

/** A submitted link opens only when it is a safe https address. Anything else is shown as text. */
function SubmittedLink({ value }: { value: string }) {
  if (!isRenderableLink(value)) {
    return (
      <span data-testid="builder-unsafe-link" className="break-all text-admin-fg-muted">
        {value} (not a link, because it is not https)
      </span>
    )
  }
  return (
    <a
      href={value}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className="inline-flex items-start gap-1 break-all font-medium text-admin-accent underline underline-offset-2"
    >
      {value}
      <ExternalLink aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}

/** Text somebody typed: shown as it is, with its line breaks, never as markup. */
const SubmittedText = ({ children, ...props }: React.ComponentProps<'p'>) => (
  <p {...props} className="whitespace-pre-wrap">
    {children}
  </p>
)

/** Everything the contributor sent, and who they are. */
export function BuilderContributionDetails({ contribution }: { contribution: BuilderContributionRow }) {
  const links = Array.isArray(contribution.links) ? contribution.links : []
  const { decision_reason: reason, outcome_note: outcome } = contribution

  return (
    <>
      <BuilderDrawerSection title="Contribution">
        <div className="text-sm text-admin-fg">
          <AdminDetailItem
            label="Description"
            value={<SubmittedText data-testid="builder-description">{contribution.description}</SubmittedText>}
          />
        </div>
        <div className="grid gap-2 text-sm text-admin-fg sm:grid-cols-2">
          <AdminDetailItem
            label="Type"
            value={CONTRIBUTION_TYPE_LABELS[contribution.contribution_type] ?? contribution.contribution_type}
          />
          <AdminDetailItem
            label="Links"
            value={
              links.length === 0 ? (
                'None'
              ) : (
                <ul className="space-y-1.5">
                  {links.map((link, index) => (
                    <li key={index}>
                      <SubmittedLink value={link} />
                    </li>
                  ))}
                </ul>
              )
            }
          />
          <AdminDetailItem label="Submitted" value={formatDateTime(contribution.created_at)} />
          <AdminDetailItem label="First reviewed" value={orNotYet(contribution.first_reviewed_at)} />
          {reason && <AdminDetailItem label="Latest reason" value={<SubmittedText>{reason}</SubmittedText>} />}
          {outcome && <AdminDetailItem label="What shipped" value={<SubmittedText>{outcome}</SubmittedText>} />}
        </div>
      </BuilderDrawerSection>

      <BuilderDrawerSection title="Contributor">
        <div className="grid gap-2 text-sm text-admin-fg sm:grid-cols-2">
          <AdminDetailItem label="Name" value={contribution.name} />
          <AdminDetailItem label="Email" value={contribution.email} />
          <AdminDetailItem
            label="LinkedIn"
            value={contribution.linkedin_url ? <SubmittedLink value={contribution.linkedin_url} /> : 'Not given'}
          />
          <AdminDetailItem
            label="Credit"
            value={CREDIT_PREFERENCE_LABELS[contribution.credit_preference] ?? contribution.credit_preference}
          />
          <AdminDetailItem
            label="Account"
            value={contribution.user_id ? 'Was signed in' : 'Sent without an account'}
          />
          <AdminDetailItem
            label="Terms"
            value={`Version ${contribution.terms_version}, accepted ${formatDateTime(contribution.terms_accepted_at)}`}
          />
        </div>
        <a
          href={builderMailtoHref(contribution.email, contribution.reference, contribution.title)}
          className={adminButtonClass()}
        >
          <Mail aria-hidden="true" className="size-4 shrink-0" />
          Email contributor
        </a>
      </BuilderDrawerSection>
    </>
  )
}
