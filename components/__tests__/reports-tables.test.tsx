/**
 * @vitest-environment jsdom
 */
import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { all, cleanup, render } from './helpers/dom'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/components/admin/communications/AdminLifecyclePreviewButton', () => ({ AdminLifecyclePreviewButton: () => null }))
vi.mock('@/components/admin/dashboard/AdminNudgeReadoutCard', () => ({ AdminNudgeReadoutCard: () => null }))

import { LearnerStates } from '@/components/admin/analytics/LearnerStates'
import { SignupSources } from '@/components/admin/analytics/SignupSources'
import { AutomationResults } from '@/components/admin/communications/AutomationResults'
import { BudgetHistory } from '@/components/admin/communications/BudgetHistory'
import { AdminAttentionCenter } from '@/components/admin/dashboard/AdminAttentionCenter'

afterEach(cleanup)

const text = () => document.body.textContent ?? ''
const cells = () => all('tbody tr').map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))

const week = (weekStart: string, active: number) => ({ weekStart, new: 1, active, returned: 0, atRisk: 2, dormant: 3 })
const budget = {
  days: [{ date: '2026-12-25', regular: 340, important: 47, room: 13, isLow: true }],
  regularPerDay: 350,
  reserve: 50,
  perDay: 400,
  resendThisMonth: 1,
  resendPerMonth: 3000,
}
const counts = { judged14: 0, studiedSecondWeek: 0, signedIn: null, neverSignedIn: null, signedInNoStudy: null, cameBackWithoutClick: null }
const metrics = {
  sequences: [
    { ...counts, key: 'lifecycle.d1_never_started', name: 'd1', delivered: 4, tracked: 4, trackedJudged: 2, failed: 0, clicked: null, unsubscribed: 1, judged: 2, cameBack: 1 },
    { ...counts, key: 'auth.welcome', name: 'w', delivered: 2, tracked: 2, trackedJudged: 0, failed: 0, clicked: 1, unsubscribed: 0, judged: 0, cameBack: 0 },
  ],
  sequencesFailed: false,
  history: 'missing' as const,
  nudges: [],
  nudgesFailed: false,
}

describe('learner states table', () => {
  it('shows weeks newest first and the change', async () => {
    await render(<LearnerStates weeks={[week('2026-12-07', 9), week('2026-12-14', 5)]} />)
    expect(cells()).toEqual([
      ['Week of 14 Dec', '1', '5', '0', '2', '3'],
      ['Week of 7 Dec', '1', '9', '0', '2', '3'],
      ['Change in the newest week', '0', '-4', '0', '0', '0'],
    ])
    expect(text()).toContain('Without XP that week and the 4 weeks before, or never had any.')
  })
  it('handles empty and unreadable', async () => {
    await render(<LearnerStates weeks={[]} />)
    expect(text()).toContain('No weeks to show yet')
    await render(<LearnerStates weeks={null} />)
    expect(text()).toContain('unknown')
    expect(cells()).toEqual([])
  })
})

describe('signup sources table', () => {
  it('shows percent, empty and unreadable', async () => {
    await render(<SignupSources sources={[{ source: 'LinkedIn', signups: 3, finished: 2 }]} dates="in December" />)
    expect(cells()).toEqual([['LinkedIn', '3', '2', '67%']])
    await render(<SignupSources sources={[]} dates="in December" />)
    expect(text()).toContain('No signups in this period')
    await render(<SignupSources sources={null} dates="in December" />)
    expect(text()).toContain('unknown')
  })
})

describe('email allowance history', () => {
  it('marks a low day in words as well', async () => {
    await render(<BudgetHistory budget={budget} />)
    expect(cells()).toEqual([['25 Dec', '340 of 350', '47', '13, running low']])
  })
  it('handles empty and unreadable', async () => {
    await render(<BudgetHistory budget={{ ...budget, days: [] }} />)
    expect(text()).toContain('No days to show yet')
    await render(<BudgetHistory budget={null} />)
    expect(text()).toContain('unknown')
  })
})

describe('email results table', () => {
  it('shows clicks, unsubscribes and who came back', async () => {
    await render(<AutomationResults metrics={metrics} />)
    // The first table is the funnel, the second the groups.
    expect(cells().slice(0, 2).map((row) => row.slice(1))).toEqual([
      ['4', 'Not collected yet', 'Not collected yet', '1 of 2 (50%)', 'Too soon to say', '1', '0'],
      ['2', '1 of 2 (50%)', 'Not collected yet', 'Too soon to say', 'Too soon to say', '0', '0'],
    ])
    expect(text()).toContain('Too few to judge')
    expect(text()).toContain('Weekly history')
  })
  it('handles empty and unreadable', async () => {
    await render(<AutomationResults metrics={{ ...metrics, sequences: [] }} />)
    expect(text()).toContain('No emails in the last 30 days')
    await render(<AutomationResults metrics={{ ...metrics, sequences: [], sequencesFailed: true }} />)
    expect(text()).toContain('unknown')
  })
})

describe('an alert in the attention list', () => {
  it('is listed with no number', async () => {
    await render(
      <AdminAttentionCenter
        items={[{ id: 'alert-noSignups', label: 'No signups in the last 3 days', count: null, severity: 'warning', href: '/admin/analytics?tab=growth', actionLabel: 'View growth' }]}
      />
    )
    expect(text()).toContain('AlertNo signups in the last 3 days')
  })
})
