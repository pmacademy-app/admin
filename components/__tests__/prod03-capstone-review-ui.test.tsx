/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CapstoneReviewedEmail } from '@/emails/templates/learning/CapstoneReviewed'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('capstone reviewed email', () => {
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

    expect(container?.textContent).toContain('Your capstone is approved')
    expect(container?.textContent).toContain('Alex')
    expect(container?.textContent).toContain('Excellent customer problem articulation.')
    // A public one gets the "published" email instead.
    expect(container?.textContent).toContain('Your capstone is private, so only you can see it.')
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

    expect(container?.textContent).toContain('Your capstone needs some changes')
    expect(container?.textContent).toContain('Please expand on metrics and quantitative evidence.')
    expect(container?.textContent).toContain('update your work and send it back')
    expect(container?.textContent).not.toMatch(/\u2014/)
  })

})
