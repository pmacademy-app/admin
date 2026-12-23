import React from 'react'
import Link from 'next/link'
import { Lock } from 'lucide-react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminDetailItem } from '@/components/admin/ui/AdminDetailItem'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import type { AdminAuthHealthTelemetry } from '@/lib/admin/types'
import { formatNumber, humanizeKey } from '@/lib/admin/format'

/** `AUTH_NETWORK_ERROR` to "Network error". */
const reasonLabel = (code: string) => humanizeKey(code.toLowerCase().replace(/^auth_/, ''))

/** How often signing in failed for learners. Zeros from a failed read are never shown. */
export function SignInProblems({ auth }: { auth: AdminAuthHealthTelemetry }) {
  if (auth.status === 'unknown') {
    return (
      <AdminSection title="Sign-in problems" icon={Lock}>
        <AdminLoadWarning message="Sign-in failures could not be counted, so problems may be hidden." />
      </AdminSection>
    )
  }

  const counts = [
    { label: 'Failed, last 24 hours', value: auth.failures24h },
    { label: 'Failed, last 7 days', value: auth.failures7d },
    { label: 'Sign-in service down, 24 hours', value: auth.providerFailures24h },
    { label: 'Connection errors, 24 hours', value: auth.networkFailures24h },
  ]

  return (
    <AdminSection
      title="Sign-in problems"
      icon={Lock}
      description="Failed sign-ins and sign-ups that learners ran into."
      actions={
        <Link
          href="/admin/system?tab=errors&category=auth"
          className="text-xs font-semibold text-admin-accent hover:underline"
        >
          See them in Errors
        </Link>
      }
    >
      {auth.isSpikeDetected && (
        <AdminAlert
          variant="danger"
          title="Many sign-ins are failing right now"
          description="At least 5 failed in the last 15 minutes. Try to sign in on the learner site, then check the Supabase status page."
        />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {counts.map(({ label, value }) => (
          <AdminDetailItem
            key={label}
            label={label}
            value={<span className="text-lg font-semibold tabular-nums text-admin-fg">{formatNumber(value)}</span>}
          />
        ))}
      </div>

      {auth.topCategories.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-admin-fg">Most common reasons, last 24 hours</h3>
          <dl className="divide-y divide-admin-border rounded-lg border border-admin-border text-xs">
            {auth.topCategories.slice(0, 6).map(({ category, count }) => (
              <div key={category} className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="min-w-0 text-admin-fg-muted [overflow-wrap:anywhere]">{reasonLabel(category)}</dt>
                <dd className="font-semibold tabular-nums text-admin-fg">{formatNumber(count)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </AdminSection>
  )
}
