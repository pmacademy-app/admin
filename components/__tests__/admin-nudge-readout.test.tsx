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

import { AdminNudgeReadoutCard } from '@/components/admin/dashboard/AdminNudgeReadoutCard'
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
  reminded: 0,
  treatedRate: 0,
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
  it('shows who got each email and how many did what it asks', () => {
    act(() =>
      root.render(
        <AdminNudgeReadoutCard
          nudges={[
            readout({ sent: 240, reminded: 80, treatedRate: 0.25 }),
            readout({ key: 'nudge.fellow_eligible', name: 'Fellow eligible' }),
          ]}
        />,
      ),
    )

    expect(cells('Portfolio ready')).toEqual(['240', '80', '25.0%'])
    // Nobody got it: 0% would claim that nobody did it.
    expect(cells('Fellow eligible')).toEqual(['0', '0', 'Nobody got it yet'])
    expect(container.textContent).toContain('Counts people whose portfolio is public now.')
    expect(container.textContent).toContain('Counts people who asked for the Fellow title within 14 days.')
    expect(container.textContent).not.toMatch(/on purpose|holdout|difference|by hand/i)
  })

  it('shows a warning instead of a zero table when the numbers could not be read', () => {
    act(() => root.render(<AdminNudgeReadoutCard failed nudges={[readout({})]} />))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded')
    expect(container.querySelector('table')).toBeNull()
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

  const answer = (over: Record<string, unknown> = {}) =>
    apiPost.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        success: true,
        dryRun: true,
        force: true,
        queuedBySequence: { 'lifecycle.d1_never_started': 4, 'lifecycle.streak_at_risk': 9 },
        nudges: { 'nudge.portfolio_ready': 5 },
        switchedOff: ['lifecycle.streak_at_risk'],
        complete: true,
        skippedFrequencyCapped: 0,
        pagesSkipped: 0,
        ...over,
      },
    })

  const resultText = async () => {
    act(() => root.render(<AdminLifecyclePreviewButton />))
    await clickPreview()
    return container.querySelector('[data-testid="lifecycle-preview-result"]')!.textContent ?? ''
  }

  it('POSTs a forced dry run and shows the count per email in plain words', async () => {
    answer()
    const text = await resultText()

    expect(apiPost.mock.calls[0][0]).toBe('/api/admin/automations/lifecycle-preview?force=true')
    expect(text).toContain('Nothing was sent or saved.')
    expect(text).toContain('Not started after 1 day4')
    expect(text).toContain('Streak at riskoff now, would reach 9')
    expect(text).toContain('Portfolio ready5')
    expect(text).not.toContain('not complete')
    expect(text).not.toContain('email limit')
  })

  it('says when the count is not complete and who was left out by the email limit', async () => {
    answer({ complete: false, skippedFrequencyCapped: 2 })
    const text = await resultText()

    expect(text).toContain('This count is not complete')
    expect(text).toContain('Left out because of the email limit: 2 learners.')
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
