'use client'

import React from 'react'
import { Globe, PartyPopper, Sparkles, UserPlus } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { PageViewsSection } from '@/components/admin/analytics/Measurement'
import { SignupSources } from '@/components/admin/analytics/SignupSources'
import type { TabContext } from '@/components/admin/analytics/tab-data'
import { BarList, toLargest, type BarRow } from '@/components/admin/dashboard/BarList'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminAnalyticsGrowthData } from '@/lib/admin/types'

type Step = { label: string; count: number; hint: string }

export function AnalyticsGrowthTab({ data, range, read }: { data?: AdminAnalyticsGrowthData } & TabContext) {
  if (!data) return <AdminErrorState title="The growth numbers could not be loaded" />

  const { celebrations, referrals, publicCapstonePages, fellowRequests } = data

  /** The largest count fills the row. A later step can be larger, because each has its own date. */
  const bars = (steps: Step[]): BarRow[] => {
    const length = toLargest(steps.map((step) => step.count))
    return steps.map(({ label, count, hint }) => {
      const known = read(count)
      return {
        key: label,
        label,
        hint,
        value: known === null ? 'Unavailable' : formatNumber(known),
        length: length(count),
      }
    })
  }

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="Do learners bring others?"
        answer={
          read(referrals.signedUp) === null
            ? null
            : referrals.signedUp === 0
              ? `Nobody joined through an invite ${range.during}.`
              : `${pluralize(referrals.signedUp, 'person', 'people')} joined through an invite ${range.during}. ${formatNumber(referrals.activated)} of them have finished a lesson.`
        }
        note={`Counted: ${range.dates}. Clicks on share buttons are only in Google Analytics.`}
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard title="Joined through an invite" value={read(referrals.signedUp)} subtitle={`Signed up, ${range.window}`} icon={UserPlus} />
        <AdminKpiCard title="Fellow requests" value={read(fellowRequests.total)} subtitle={`Sent in, ${range.window}`} icon={Sparkles} />
        <AdminKpiCard title="Celebrations" value={read(celebrations.created)} subtitle={`Prepared for learners, ${range.window}`} icon={PartyPopper} />
        <AdminKpiCard title="Public capstone pages" value={read(publicCapstonePages)} subtitle="Public now, whatever the period" icon={Globe} />
      </div>

      <SignupSources sources={data.signupSources ?? null} dates={range.dates} />

      <PageViewsSection views={data.pageViews ?? null} dates={range.dates} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <AdminSection title="Invites" description="People who signed up with a learner's invite link." icon={UserPlus}>
          <BarList
            label="Invites"
            rows={bars([
              { label: 'Signed up', count: referrals.signedUp, hint: 'Made an account in this period.' },
              { label: 'Finished a lesson', count: referrals.activated, hint: 'Of those, how many have finished a first lesson by now.' },
              { label: 'Rewarded', count: referrals.rewarded, hint: 'Rewards paid in this period, also for people who signed up earlier.' },
            ])}
          />
        </AdminSection>

        <AdminSection title="Fellow requests" description="Sent in during this period, by where they stand now." icon={Sparkles}>
          <BarList
            label="Fellow requests"
            rows={bars([
              { label: 'Waiting', count: fellowRequests.pending, hint: 'Nobody has decided yet.' },
              { label: 'Approved', count: fellowRequests.approved, hint: 'The learner got the Fellow title.' },
              { label: 'Declined', count: fellowRequests.rejected, hint: 'The learner did not get the title.' },
            ])}
          />
        </AdminSection>

        <AdminSection
          title="Celebrations"
          description="The full-screen congratulation for a certificate, a capstone, a module or the Fellow title."
          icon={PartyPopper}
        >
          <BarList
            label="Celebrations"
            rows={bars([
              { label: 'Prepared', count: celebrations.created, hint: 'The learner reached something worth celebrating.' },
              {
                label: 'Done',
                count: celebrations.claimed,
                hint: 'Shown to the learner, already read in the bell, or replaced by a newer Fellow title.',
              },
            ])}
          />
        </AdminSection>
      </div>
    </div>
  )
}
