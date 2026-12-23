/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { AdminNudgeReadout } from '@/lib/admin/nudge-readout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const apiPost = vi.fn()
vi.mock('@/lib/api/client', () => ({
  apiPost: (...args: unknown[]) => apiPost(...args),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { AdminNudgeReadoutCard, formatLift } from '@/components/admin/dashboard/AdminNudgeReadoutCard'
import { AdminLifecyclePreviewButton } from '@/components/admin/communications/AdminLifecyclePreviewButton'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  apiPost.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const readout = (over: Partial<AdminNudgeReadout>): AdminNudgeReadout => ({
  key: 'nudge.portfolio_ready',
  name: 'Portfolio ready',
  sent: 0,
  heldOut: 0,
  reminded: 0,
  treatedRate: 0,
  holdoutRate: 0,
  lift: 0,
  ready: false,
  ...over,
})

/** The numbers in the table row of one email. */
const cells = (name: string) => {
  const row = Array.from(container.querySelectorAll('tbody tr')).find((tr) => tr.textContent?.startsWith(name))
  return Array.from(row?.querySelectorAll('td') ?? [])
    .slice(1)
    .map((td) => td.textContent)
}

describe('AdminNudgeReadoutCard', () => {
  it('shows who got the email, who did not, and how both groups did', () => {
    act(() =>
      root.render(
        <AdminNudgeReadoutCard
          retireReady={false}
          nudges={[
            readout({ sent: 240, heldOut: 100, reminded: 80, treatedRate: 0.25, holdoutRate: 0.1, lift: 0.15, ready: true }),
            readout({
              key: 'nudge.fellow_eligible',
              name: 'Fellow eligible',
              sent: 50,
              heldOut: 20,
              reminded: 5,
              treatedRate: 0.1,
              holdoutRate: 0.15,
              lift: -0.05,
            }),
          ]}
        />,
      ),
    )

    expect(cells('Portfolio ready')).toEqual(['240', '80', '100', '25.0%', '10.0%', '+15.0 points'])
    expect(cells('Fellow eligible')).toEqual(['50', '5', '20', '10.0%', '15.0%', '−5.0 points'])
    expect(container.textContent).toContain('Counts people whose portfolio is public now.')
    expect(container.textContent).toContain('Counts people who asked for the Fellow title within 14 days.')
  })

  it('never shows 0% for a group with nobody in it', () => {
    act(() =>
      root.render(
        <AdminNudgeReadoutCard
          retireReady={false}
          nudges={[
            readout({ sent: 40, heldOut: 0, treatedRate: 0.25, holdoutRate: 0, lift: 0, liftAvailable: false }),
            readout({
              key: 'nudge.fellow_eligible',
              name: 'Fellow eligible',
              sent: 50,
              heldOut: 20,
              treatedRate: 0.1,
              holdoutRate: 0.1,
              lift: 0,
              liftAvailable: true,
            }),
          ]}
        />,
      ),
    )

    expect(cells('Portfolio ready').slice(-2)).toEqual(['No group yet', 'Nothing to compare yet'])
    // A measured difference of zero is still a number.
    expect(cells('Fellow eligible').slice(-1)).toEqual(['0.0 points'])
  })

  it('says when the campaigns sent by hand can stop, and never that the comparison can', () => {
    act(() => root.render(<AdminNudgeReadoutCard retireReady={false} nudges={[readout({})]} />))
    expect(container.textContent).toContain('Keep sending these campaigns by hand for now.')
    expect(container.textContent).toContain('200 people')

    act(() => root.render(<AdminNudgeReadoutCard retireReady nudges={[readout({ ready: true })]} />))
    expect(container.textContent).toContain('You can stop sending these campaigns by hand.')
    expect(container.textContent).not.toMatch(/holdout|treated|retire/i)
  })

  it('shows a warning instead of a zero table when the numbers could not be read', () => {
    act(() => root.render(<AdminNudgeReadoutCard retireReady={false} failed nudges={[readout({})]} />))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded')
    expect(container.querySelector('table')).toBeNull()
    expect(container.textContent).not.toContain('by hand')
  })

  it('formats a difference in signed percentage points', () => {
    expect(formatLift(0.123)).toBe('+12.3 points')
    expect(formatLift(-0.02)).toBe('−2.0 points')
    expect(formatLift(0)).toBe('0.0 points')
  })
})

describe('AdminLifecyclePreviewButton', () => {
  const clickPreview = async () => {
    const button = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes("Preview today's run (no emails sent)"),
    )
    expect(button).toBeTruthy()
    await act(async () => {
      button!.click()
    })
  }

  it('POSTs a forced dry run and shows the counts', async () => {
    apiPost.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        success: true,
        dryRun: true,
        force: true,
        paused: false,
        lifecycleQueued: 7,
        queuedBySequence: { 'lifecycle.inactive_3d': 4, 'lifecycle.inactive_7d': 3 },
        heldOut: 2,
        skippedTimezone: 0,
        skippedNoSegment: 11,
        nudges: { 'nudge.portfolio_ready': 5, 'nudge.fellow_eligible': 1 },
        nudgesHeldOut: 3,
        nudgePagesSkipped: 0,
      },
    })

    act(() => root.render(<AdminLifecyclePreviewButton names={{ 'nudge.portfolio_ready': 'Portfolio ready' }} />))
    await clickPreview()

    expect(apiPost).toHaveBeenCalledTimes(1)
    expect(apiPost.mock.calls[0][0]).toBe('/api/admin/automations/lifecycle-preview?force=true')

    const result = container.querySelector('[data-testid="lifecycle-preview-result"]')!
    expect(result).toBeTruthy()
    const text = result.textContent ?? ''
    expect(text).toContain('Come-back emails7')
    expect(text).toContain('Come-back emails left out on purpose2')
    expect(text).toContain('Next-step emails left out on purpose3')
    expect(text).toContain('Nothing was sent or saved.')
    expect(text).toContain('lifecycle.inactive_3d4')
    expect(text).toContain('Portfolio ready5')
    expect(text).toContain('nudge.fellow_eligible1')
  })

  it('shows the error when the preview fails', async () => {
    apiPost.mockResolvedValue({ ok: false, error: { kind: 'http', code: 'X', message: 'Nope', status: 500 } })
    act(() => root.render(<AdminLifecyclePreviewButton />))
    await clickPreview()
    const error = container.querySelector('[data-testid="lifecycle-preview-error"]')
    expect(error?.textContent).toBe('Nope')
    // One announcement mechanism: the polite live region, with no nested alert.
    expect(error?.closest('[aria-live="polite"]')).not.toBeNull()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('[data-testid="lifecycle-preview-result"]')).toBeNull()
  })
})
