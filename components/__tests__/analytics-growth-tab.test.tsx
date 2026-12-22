/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { all, cleanup, one, render } from './helpers/dom'
import { context } from './helpers/analytics-fixtures'
import type { AdminAnalyticsGrowthData } from '@/lib/admin/types'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}))

import { AnalyticsGrowthTab } from '@/components/admin/analytics/AnalyticsGrowthTab'

afterEach(cleanup)

const growth = (over: Partial<AdminAnalyticsGrowthData> = {}): AdminAnalyticsGrowthData => ({
  celebrations: { created: 40, claimed: 25 },
  referrals: { created: 12, signedUp: 12, activated: 7, rewarded: 3 },
  publicCapstonePages: 9,
  fellowRequests: { total: 6, pending: 2, approved: 3, rejected: 1 },
  ...over,
})

const text = () => document.body.textContent ?? ''
const rows = (label: string) => all(`ol[aria-label="${label}"] li > div:first-child`).map((el) => el.textContent)

describe('AnalyticsGrowthTab', () => {
  it('answers whether learners bring others', async () => {
    await render(<AnalyticsGrowthTab data={growth()} {...context()} />)
    expect(text()).toContain('12 people joined through an invite in the last 30 days. 7 of them have finished a lesson.')
  })

  it('shows invites as signed up, finished a lesson, rewarded, and where Fellow requests stand', async () => {
    await render(<AnalyticsGrowthTab data={growth()} {...context()} />)
    expect(rows('Invites')).toEqual(['Signed up12', 'Finished a lesson7', 'Rewarded3'])
    expect(rows('Fellow requests')).toEqual(['Waiting2', 'Approved3', 'Declined1'])
  })

  it('says which numbers do not follow the period, and that share clicks are not here', async () => {
    await render(<AnalyticsGrowthTab data={growth()} {...context()} />)
    expect(text()).toContain('Public now, whatever the period')
    expect(text()).toContain('Clicks on share buttons are only in Google Analytics.')
  })

  it('does not claim that every finished celebration was shown to the learner', async () => {
    await render(<AnalyticsGrowthTab data={growth()} {...context()} />)
    expect(text()).toMatch(/already read in the bell, or replaced by a newer Fellow title/)
  })

  it('keeps a bar inside its row when a later step is larger than an earlier one', async () => {
    await render(<AnalyticsGrowthTab data={growth({ celebrations: { created: 2, claimed: 10 } })} {...context()} />)
    expect(all('ol[aria-label="Celebrations"] [style]').map((bar) => bar.style.width)).toEqual(['20%', '100%'])
  })

  it('marks a count that failed as unavailable instead of 0', async () => {
    await render(
      <AnalyticsGrowthTab
        data={growth({ referrals: { created: 0, signedUp: 0, activated: 0, rewarded: 3 }, failed: true })}
        {...context({ failed: true })}
      />
    )
    expect(rows('Invites')).toEqual(['Signed upUnavailable', 'Finished a lessonUnavailable', 'Rewarded3'])
    expect(text()).not.toContain('Nobody joined')
  })

  it('shows an error when there are no growth numbers at all', async () => {
    await render(<AnalyticsGrowthTab {...context({ failed: true })} />)
    expect(one('[role="alert"]').textContent).toContain('could not be loaded')
  })
})
