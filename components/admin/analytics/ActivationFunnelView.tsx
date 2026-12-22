import React from 'react'
import { BookOpen, CalendarClock, DoorOpen, FileCheck2, GraduationCap, Hourglass, Layers, ListOrdered, Microscope, Users } from 'lucide-react'
import { AnalyticsLead } from '@/components/admin/analytics/AnalyticsLead'
import { AdminFunnelChart } from '@/components/admin/dashboard/AdminFunnelChart'
import { BarList } from '@/components/admin/dashboard/BarList'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { Fact, FactList } from '@/components/admin/users/detail-rows'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { ActivationFunnelView as ActivationFunnelViewData } from '@/lib/admin/funnel-aggregation'
import type { AdminFunnelStage } from '@/lib/admin/types'

/** What a person did to be counted in each step. */
const STEPS: Record<string, string> = {
  registered: 'Made an account.',
  onboarded: 'Told us their goal and experience on the first screen.',
  opened: 'Opened at least one lesson.',
  theory: 'Read at least one lesson to the end.',
  completed: 'Finished at least one lesson by passing its quiz.',
}

const people = (count: number) => pluralize(count, 'person', 'people')
const learners = (count: number, share: number) => `${pluralize(count, 'learner')}, ${share}%`

/** The step that loses the most people. */
function biggestLoss(stages: AdminFunnelStage[]): string {
  const losses = stages.slice(1).map((stage, index) => ({ from: stages[index], to: stage, lost: stages[index].count - stage.count }))
  const biggest = losses.reduce<(typeof losses)[number] | null>((most, loss) => (loss.lost > (most?.lost ?? 0) ? loss : most), null)
  if (!biggest) return 'Nobody has been lost between signing up and finishing a lesson.'
  return `Between "${biggest.from.label}" and "${biggest.to.label}": ${formatNumber(biggest.lost)} of ${people(biggest.from.count)} did not take that step.`
}

/** From signing up to a first finished lesson, and what people do after it. All since launch. */
export function ActivationFunnelView({ data }: { data: ActivationFunnelViewData }) {
  if (data.failed) return <AdminErrorState title="The funnel could not be loaded" />

  const completed = data.stages.find((stage) => stage.key === 'completed')
  const { returns, onboardingSteps, review, capstone, continued, deepDive } = data

  return (
    <div className="space-y-6">
      <AnalyticsLead
        question="Where do we lose people before their first finished lesson?"
        answer={biggestLoss(data.stages)}
        note="Everyone who signed up since launch is counted, whether or not they accepted cookies."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <AdminKpiCard title="Signed up" value={data.registered} subtitle="Since launch" icon={Users} />
        <AdminKpiCard
          title="Finished a lesson"
          value={completed?.count ?? null}
          subtitle={completed && `${completed.pctOverall}% of everyone who signed up`}
          icon={GraduationCap}
        />
        <AdminKpiCard title="Never opened a lesson" value={data.neverOpenedLesson} subtitle="Signed up and stopped there" icon={DoorOpen} />
        <AdminKpiCard title="Opened, finished none" value={data.openedButNeverCompleted} subtitle="Started a lesson and left" icon={Hourglass} />
      </div>

      <AdminFunnelChart stages={data.stages} explain={STEPS} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <AdminSection
          title="How many lessons people finish"
          description={`Of the ${pluralize(continued.activatedLearners, 'learner')} who finished at least one.`}
          icon={BookOpen}
        >
          {continued.activatedLearners === 0 ? (
            <AdminEmptyState
              icon={BookOpen}
              title="Nobody has finished a lesson yet"
              description="This fills in with the first finished lesson."
              className="py-8"
            />
          ) : (
            <BarList
              label="Learners by finished lessons"
              rows={continued.buckets.map((bucket) => {
                const share = Math.round((bucket.learners / continued.activatedLearners) * 100)
                return {
                  key: bucket.label,
                  label: bucket.label,
                  value: pluralize(bucket.learners, 'learner'),
                  note: `${share}%`,
                  length: share,
                }
              })}
            />
          )}
        </AdminSection>

        <AdminSection
          title="Coming back"
          description="Learners who earned XP again after the day they signed up. Someone who only read is not seen, so the real number is higher."
          icon={CalendarClock}
        >
          {returns.cohortSize === 0 ? (
            <AdminEmptyState
              icon={CalendarClock}
              title="Too early to say"
              description={`Nobody signed up more than ${data.returnCohortWindowDays} days ago.`}
              className="py-8"
            />
          ) : (
            <FactList>
              <Fact label="The next day">{learners(returns.returnedDay1, returns.pctReturnedDay1)}</Fact>
              <Fact label="Within a week">{learners(returns.returnedDay7, returns.pctReturnedDay7)}</Fact>
              <Fact label="Counted">
                {people(returns.cohortSize)} who signed up at least {data.returnCohortWindowDays} days ago
              </Fact>
            </FactList>
          )}
        </AdminSection>

        <AdminSection
          title="Onboarding"
          description="The first screen after signing up. It asks for a goal and experience."
          icon={ListOrdered}
        >
          {onboardingSteps.instrumentedCohort === 0 ? (
            <AdminEmptyState
              icon={ListOrdered}
              title="Nothing measured yet"
              description="This fills in when the next person signs up."
              className="py-8"
            />
          ) : (
            <FactList>
              <Fact label="Saw it">{people(onboardingSteps.instrumentedCohort)}</Fact>
              <Fact label="Finished it">
                {people(onboardingSteps.completed)}, {onboardingSteps.pctCompleted}%
              </Fact>
              {onboardingSteps.excludedPreInstrumentation > 0 && (
                <Fact label="Left out">
                  {people(onboardingSteps.excludedPreInstrumentation)} who signed up before this was measured
                </Fact>
              )}
            </FactList>
          )}
        </AdminSection>

        <AdminSection title="Flashcards" description="The short daily review of cards from a lesson." icon={Layers}>
          <FactList>
            <Fact label="Ever reviewed a card">
              {learners(review.usersEverReviewed, data.reviewPctOfOpeners)} of those who opened a lesson
            </Fact>
            <Fact label="In the last 7 days">{pluralize(review.usersReviewedLast7Days, 'learner')}</Fact>
            <Fact label="Reviews in all">{formatNumber(review.totalReviewEvents)}</Fact>
          </FactList>
        </AdminSection>

        <AdminSection
          title="Capstones"
          description="The project at the end of a module. Normally open after 8 of its 10 lessons."
          icon={FileCheck2}
        >
          <FactList>
            <Fact label="Learners who sent one in">{formatNumber(capstone.distinctLearners)}</Fact>
            <Fact label="Capstones sent in">{formatNumber(capstone.submittedOrReviewed)}</Fact>
            <Fact label="Waiting for a review">{formatNumber(capstone.awaitingReview)}</Fact>
          </FactList>
        </AdminSection>

        <AdminSection title="Deep dives" description="The optional longer part of a lesson." icon={Microscope}>
          <FactList>
            <Fact label="Ever opened one">
              {learners(deepDive.learnersWhoOpenedDeepDive, deepDive.pctOfOpeners)} of those who opened a lesson
            </Fact>
            <Fact label="Deep dives opened">{formatNumber(deepDive.lessonsWithDeepDiveOpened)}</Fact>
          </FactList>
        </AdminSection>
      </div>
    </div>
  )
}
