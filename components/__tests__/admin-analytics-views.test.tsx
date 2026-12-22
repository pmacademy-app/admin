/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { all, cleanup, one, render } from './helpers/dom'
import { context, workspace } from './helpers/analytics-fixtures'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('recharts', () => {
  const Nothing = () => null
  return Object.fromEntries(
    ['Area', 'Bar', 'CartesianGrid', 'ComposedChart', 'Line', 'Rectangle', 'ResponsiveContainer', 'Tooltip', 'XAxis', 'YAxis'].map(
      (name) => [name, Nothing]
    )
  )
})

import { ActivationFunnelView } from '@/components/admin/analytics/ActivationFunnelView'
import { AnalyticsEngagementTab } from '@/components/admin/analytics/AnalyticsEngagementTab'
import { AnalyticsLearnersTab } from '@/components/admin/analytics/AnalyticsLearnersTab'
import { AnalyticsLearningTab } from '@/components/admin/analytics/AnalyticsLearningTab'
import { AnalyticsOutcomesTab } from '@/components/admin/analytics/AnalyticsOutcomesTab'
import { AnalyticsOverviewTab } from '@/components/admin/analytics/AnalyticsOverviewTab'
import { ExperimentReadoutView } from '@/components/admin/analytics/ExperimentReadoutView'
import { experimentVerdict } from '@/components/admin/analytics/experiment-verdict'
import { keyNumbersCsv } from '@/components/admin/analytics/key-numbers-csv'
import type { ExperimentReadout, ExperimentRunState } from '@/lib/admin/experiment-readout-service'
import type { ActivationFunnelView as FunnelData } from '@/lib/admin/funnel-aggregation'

afterEach(cleanup)
const text = () => document.body.textContent ?? ''

describe('analytics tabs', () => {
  const data = workspace()

  it('overview: compares with the period before and names both', async () => {
    await render(<AnalyticsOverviewTab data={data.overview} {...context()} />)
    expect(text()).toContain('393 people signed up in the last 30 days, 29.7% more than in the period before.')
    expect(text()).toContain('436 learners earned XP, 5% fewer than in the period before.')
    expect(text()).toContain('24 Nov to 23 Dec so far, compared with 25 Oct to 23 Nov')
  })

  it('learners: lists every level and splits new from returning', async () => {
    await render(<AnalyticsLearnersTab data={data.learners} {...context()} />)
    expect(text()).toContain('436 learners earned XP in the last 30 days: 263 for the first time, 173 who had learned before.')
    expect(all('ol[aria-label="People by level"] li')).toHaveLength(2)
    expect(one('ol[aria-label="People by level"] li').textContent).toBe('Level 1 (Associate PM Trainee)1,100 people, 84.6%')
  })

  it('learners: a failed part is an error or unavailable, and a number that loaded stays', async () => {
    const learners = { ...data.learners, levelDistribution: [], dau: 0, newLearners: 0, returningLearners: 0 }
    await render(<AnalyticsLearnersTab data={learners} {...context({ failed: true })} />)
    expect(text()).toContain('The levels could not be loaded')
    expect(text()).toContain('New and returning learners could not be loaded')
    expect(text()).toContain('Last 24 hoursUnavailable')
    expect(text()).toContain('Last 7 days233')
    expect(text()).not.toContain('0 for the first time')
  })

  it('learning: names the module most people leave unfinished', async () => {
    await render(<AnalyticsLearningTab data={data.learning} {...context()} />)
    expect(text()).toContain('Most stop in module 1, Foundations: 537 of the 894 learners who started it have not finished it.')
    expect(all('tbody tr')).toHaveLength(2)
  })

  it('XP: ranks the sources by name, longest bar first', async () => {
    await render(<AnalyticsEngagementTab data={data.engagement} {...context()} />)
    expect(text()).toContain('Quiz answers gave 70% of the XP earned in the last 30 days, followed by lessons read with 30%.')
    expect(all('ol[aria-label="XP by source"] li').map((el) => el.textContent)).toEqual(['Quiz answers700 XP, 70%', 'Lessons read300 XP, 30%'])
    expect(all('ol[aria-label="XP by source"] [style]')[0].style.width).toBe('100%')
    expect(text()).toContain('On a streak152')
  })

  it('outcomes: does not call an empty period 100% reviewed', async () => {
    await render(
      <AnalyticsOutcomesTab data={{ ...data.outcomes, capstonesSubmitted: 0, capstonesReviewed: 0 }} {...context()} />
    )
    expect(text()).toContain('No capstones were sent in during this period')
    expect(text()).not.toContain('100%')
  })

  it('never says that nobody did something when the number could not be read', async () => {
    const none = /\b(Nobody|None yet|No quizzes|No certificates|No capstones|No XP)\b|(^|[^\d,.])0 (people|learners|certificates|capstones|answers)/
    const failed = context({ failed: true })
    const { overview, learners, learning, engagement, outcomes } = data
    const tabs = [
      <AnalyticsOverviewTab key="o" data={{ ...overview, kpis: { ...overview.kpis, newUsers: 0, activeLearners: 0 } }} {...failed} />,
      <AnalyticsLearnersTab key="l" data={{ ...learners, activeLearners: 0, newLearners: 0, returningLearners: 0 }} {...failed} />,
      <AnalyticsLearningTab
        key="g"
        data={{
          ...learning,
          quizStats: { questionsAnswered: 0, correctAnswers: 0, correctPct: null, quizzesTaken: 0, avgScorePct: null, scoreDistribution: [] },
        }}
        {...failed}
      />,
      <AnalyticsEngagementTab key="e" data={{ ...engagement, xpEarned: 0, xpBySource: [], dailyXpSeries: [] }} {...failed} />,
      <AnalyticsOutcomesTab
        key="c"
        data={{ ...outcomes, certificatesIssued: 0, capstonesSubmitted: 0, capstonesReviewed: 0, certificateSeries: [] }}
        {...failed}
      />,
    ]
    for (const tab of tabs) {
      await render(tab)
      expect(text(), `tab ${tab.key}`).not.toMatch(none)
      expect(text(), `tab ${tab.key}`).toContain('could not be loaded')
      await cleanup()
    }
  })

  it('says that nobody did something when that is what was counted', async () => {
    const kpis = { ...data.overview.kpis, newUsers: 0, trends: { ...data.overview.kpis.trends, newUsers: -100 } }
    await render(<AnalyticsOverviewTab data={{ ...data.overview, kpis }} {...context()} />)
    expect(text()).toContain('Nobody signed up in the last 30 days. 436 learners earned XP')
  })

  it('gives each chart the same numbers as a table', async () => {
    await render(<AnalyticsOutcomesTab data={data.outcomes} {...context()} />)
    expect(one('details table').textContent).toContain('1 Dec 20265')
  })
})

describe('key numbers export', () => {
  it('writes each number with its period', () => {
    const { name, content } = keyNumbersCsv(workspace())
    expect(name).toBe('prodily-key-numbers-2026-11-24-to-2026-12-23.csv')
    expect(content.split('\r\n')).toContain('"New sign-ups","393","2026-11-24 to 2026-12-23"')
    expect(content.split('\r\n')).toContain('"All users","1301","Since launch"')
  })

  it('does not export a number that could not be read as 0', () => {
    const { overview } = workspace()
    const failed = workspace({ failed: true, overview: { ...overview, kpis: { ...overview.kpis, totalUsers: 0 } } })
    expect(keyNumbersCsv(failed).content).toContain('"All users","Unavailable"')
  })
})

describe('ActivationFunnelView', () => {
  const stage = (key: string, label: string, count: number) => ({ key, label, count, pctOverall: count / 10 })
  const funnel: FunnelData = {
    generatedAt: '2026-12-23T06:00:00Z',
    registered: 1000,
    stages: [
      stage('registered', 'Signed up', 1000),
      stage('onboarded', 'Finished onboarding', 900),
      stage('opened', 'Opened a lesson', 600),
      stage('theory', 'Read a lesson', 580),
      stage('completed', 'Completed a lesson', 500),
    ],
    neverOpenedLesson: 400,
    openedButNeverCompleted: 100,
    onboardingSteps: {
      instrumentedCohort: 950,
      excludedPreInstrumentation: 50,
      steps: [{ step: 1, label: 'Reached onboarding', reached: 950, pctOfCohort: 100 }],
      completed: 900,
      pctCompleted: 94.7,
    },
    returns: { cohortSize: 0, returnedDay1: 0, returnedDay7: 0, pctReturnedDay1: 0, pctReturnedDay7: 0, medianActiveDays: null },
    returnCohortWindowDays: 7,
    review: { usersEverReviewed: 300, usersReviewedLast30Days: 90, usersReviewedLast7Days: 40, totalReviewEvents: 2000, pctOfActiveLearners: 60 },
    reviewPctOfOpeners: 50,
    capstone: { totalRows: 40, distinctLearners: 30, byStatus: {}, submittedOrReviewed: 35, awaitingReview: 5 },
    continued: { activatedLearners: 500, buckets: [{ label: '1 lesson', learners: 125 }] },
    deepDive: { learnersWhoOpenedLesson: 600, learnersWhoOpenedDeepDive: 60, pctOfOpeners: 10, lessonsWithDeepDiveOpened: 70 },
  }

  it('names the step that loses the most people', async () => {
    await render(<ActivationFunnelView data={funnel} />)
    expect(text()).toContain('Between "Finished onboarding" and "Opened a lesson": 300 of 900 people did not take that step.')
  })

  it('explains every step in a sentence', async () => {
    await render(<ActivationFunnelView data={funnel} />)
    const steps = all('ol[aria-label="Steps"] li')
    expect(steps).toHaveLength(5)
    for (const step of steps) expect(step.querySelector('p')?.textContent).toMatch(/^[A-Z].+\.$/)
  })

  it('has no internal words, long dashes or symbols for the reader to decode', async () => {
    await render(<ActivationFunnelView data={funnel} />)
    expect(text()).not.toMatch(/\u2014|≥|Phase \d|IMPLEMENTATION|instrument|cohort|north-star|denominator|\bD[17]\b/i)
  })

  it('shows an error instead of a funnel of zeros', async () => {
    await render(<ActivationFunnelView data={{ ...funnel, registered: 0, stages: [], failed: true }} />)
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
    expect(text()).not.toContain('Signed up')
  })
})

describe('ExperimentReadoutView', () => {
  const arm = (n: number, lessons: number) => ({
    n,
    meanLessonsCompletedD30: lessons,
    meanLessonsCompleted: lessons + 1,
    firstLessonCompletionRate: 0.5,
    deepDiveOpenRate: 0.25,
  })
  const readout = (state: ExperimentRunState, over: Partial<ExperimentReadout> = {}): ExperimentReadout => {
    const status = { running: state === 'running', state }
    return {
      generatedAt: '2026-12-23T06:00:00Z',
      populationSize: null,
      status: { recut: status, moduleEntry: { running: false, state: 'off' }, capstoneThreshold: { running: false, state: 'off' }, anyRunning: status.running },
      recut: null,
      moduleEntry: null,
      capstoneThreshold: null,
      ...over,
    }
  }

  it.each([
    ['rolled_out', 'On for everyone'],
    ['off', 'Off'],
    ['unknown', 'Not known here'],
  ] as const)('%s: says so and shows no results', async (state, label) => {
    await render(<ExperimentReadoutView data={readout(state)} />)
    expect(one('li').textContent).toContain(label)
    expect(all('table')).toHaveLength(0)
  })

  it('running: shows the verdict, then both groups', async () => {
    const recut = { control: arm(400, 2), treatment: arm(420, 3) } as ExperimentReadout['recut']
    await render(<ExperimentReadoutView data={readout('running', { recut, populationSize: 820 })} />)
    expect(text()).toContain('Shorter lessons. The results are below.')
    expect(text()).toContain('The change is ahead so far: 3.00 lessons per learner with the change, 2.00 without it.')
    expect(all('tbody tr')[0].textContent).toBe('Learners in the group400420')
  })

  it('warns when a group is small', async () => {
    const recut = { control: arm(400, 2), treatment: arm(12, 9) } as ExperimentReadout['recut']
    await render(<ExperimentReadoutView data={readout('running', { recut })} />)
    expect(text()).toContain('Too early to tell. The smaller group has 12 learners')
    expect(text()).not.toContain('ahead')
  })

  it('shows an error when the settings could not be read', async () => {
    await render(<ExperimentReadoutView data={readout('unknown', { failed: true })} />)
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
    expect(text()).not.toContain('Not known here')
  })
})

describe('experimentVerdict', () => {
  const verdict = (without: [number, number], withChange: [number, number]) =>
    experimentVerdict({
      without: { n: without[0], value: without[1] },
      withChange: { n: withChange[0], value: withChange[1] },
      measure: 'lessons',
      format: String,
    })

  it('says ahead, behind, no clear difference, or nothing to compare', () => {
    expect(verdict([200, 2], [200, 3])).toMatch(/^The change is ahead/)
    expect(verdict([200, 3], [200, 2])).toMatch(/^The change is behind/)
    expect(verdict([200, 2], [200, 2.05])).toMatch(/^No clear difference/)
    expect(verdict([200, 0], [200, 0])).toMatch(/^No clear difference/)
    expect(verdict([200, 2], [0, 0])).toMatch(/^Nothing to compare yet/)
  })
})
