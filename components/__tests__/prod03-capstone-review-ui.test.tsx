/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CapstoneReviewDrawer } from '@/components/admin/moderation/CapstoneReviewDrawer'
import { CapstoneReviewedEmail } from '@/emails/templates/learning/CapstoneReviewed'
import type { AdminCapstoneRow } from '@/lib/admin/achievements-aggregation'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true


vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))

vi.mock('@/components/admin/shell/admin-toast', () => ({
  useAdminToast: () => ({ toast: vi.fn() }),
}))

vi.mock('@/components/admin/ui/AdminDrawer', () => ({
  AdminDrawer: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div data-testid="admin-drawer">{children}</div> : null,
}))

vi.mock('@/components/admin/ui/AdminConfirmDialog', () => ({
  AdminConfirmDialog: () => null,
}))

describe('PROD-03 (AG-27): Capstone Review UI & Notifications', () => {
  let container: HTMLDivElement | null = null
  let root: Root | null = null

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    if (root && container) {
      act(() => {
        root?.unmount()
      })
      container.remove()
    }
    container = null
    root = null
    vi.restoreAllMocks()
  })

  const mockCapstone: AdminCapstoneRow = {
    id: 'sub-123',
    userId: 'user-456',
    learnerName: 'Alex Learner',
    username: 'alex',
    moduleSlug: 'foundations',
    moduleTitle: 'Foundations of Product Management',
    capstoneTitle: 'Product Opportunity Assessment',
    content: 'Comprehensive problem exploration and customer interviews.',
    wordCount: 1200,
    status: 'submitted',
    isPublic: false,
    portfolioPublic: false,
    publicPath: null,
    submittedAt: '2026-11-14T10:00:00.000Z',
    reviewedAt: null,
  }

  it('renders rubric requirements in CapstoneReviewDrawer with score options', () => {
    act(() => {
      root?.render(
        <CapstoneReviewDrawer
          capstoneId="sub-123"
          capstone={mockCapstone}
          isOpen={true}
          onClose={vi.fn()}
        />
      )
    })

    const drawer = container?.querySelector('[data-testid="admin-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.textContent).toContain('Rubric Scoring (0 to 3)')
    expect(drawer?.textContent).toContain('Written Feedback')
    expect(drawer?.textContent).toContain('Approve & Publish')
    expect(drawer?.textContent).toContain('Request Changes')
    expect(drawer?.textContent).toContain('Reject')
  })

  it('renders CapstoneReviewedEmail correctly for approved action with feedback', () => {
    act(() => {
      root?.render(
        <CapstoneReviewedEmail
          userName="Alex"
          moduleName="PM Foundations"
          moduleSlug="foundations"
          action="approve"
          feedback="Excellent customer problem articulation."
        />
      )
    })

    expect(container?.textContent).toContain('Capstone Approved!')
    expect(container?.textContent).toContain('Alex')
    expect(container?.textContent).toContain('Excellent customer problem articulation.')
    expect(container?.textContent).toContain('published to your public portfolio')
    expect(container?.textContent).not.toMatch(/\u2014/)
  })

  it('renders CapstoneReviewedEmail correctly for changes_requested action', () => {
    act(() => {
      root?.render(
        <CapstoneReviewedEmail
          userName="Alex"
          moduleName="PM Foundations"
          moduleSlug="foundations"
          action="request_changes"
          feedback="Please expand on metrics and quantitative evidence."
        />
      )
    })

    expect(container?.textContent).toContain('Capstone Feedback: Changes Requested')
    expect(container?.textContent).toContain('Please expand on metrics and quantitative evidence.')
    expect(container?.textContent).toContain('revise and resubmit your project')
    expect(container?.textContent).not.toMatch(/\u2014/)
  })

})
