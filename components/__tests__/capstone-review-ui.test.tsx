/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render } from './helpers/dom'
import { capstone } from './helpers/moderation-fixtures'

const toast = vi.fn()
const apiPost = vi.fn()
const handlers = { onOpen: vi.fn(), onNext: vi.fn(), onClose: vi.fn(), refresh: vi.fn() }

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/lib/api/client', () => ({ apiPost: (...args: unknown[]) => apiPost(...args) }))

import { capstoneStatus } from '@/components/admin/moderation/moderation-status'
import { CapstonesView } from '@/components/admin/moderation/CapstonesView'
import { useReviewDrafts } from '@/components/admin/moderation/use-review-drafts'
import { getCapstoneDefinition } from '@/config/capstones'
import type { AdminCapstoneRow } from '@/lib/admin/achievements-aggregation'

const requirements = getCapstoneDefinition('foundations', 1)!.requirements
const saved = (over = {}) => ({
  ok: true,
  status: 200,
  data: { success: true, isPublic: true, feedbackStored: true, learnerCachePurged: true, ...over },
})

/** The moderation page keeps the reviews that are not sent yet. */
function View(props: Omit<React.ComponentProps<typeof CapstonesView>, 'drafts'>) {
  const drafts = useReviewDrafts(props.openId, props.open.capstone)
  return <CapstonesView {...props} drafts={drafts} />
}

/** The list with one capstone open, as the server answers for `?capstone=<id>`. */
const show = (list: AdminCapstoneRow[], opened: AdminCapstoneRow | null, over = {}) =>
  render(
    <View
      capstones={list}
      status="submitted"
      openId={opened?.id ?? null}
      open={{ id: opened?.id ?? null, capstone: opened, failed: false }}
      isLoading={false}
      {...handlers}
      {...over}
    />
  )

const drawer = () => one('[role="dialog"]')

async function scoreEverything(score = 2) {
  for (const { id } of requirements) await click(one(`input[name="score-${id}"][value="${score}"]`))
}

const writeFeedback = (value: string) =>
  act(async () => {
    const area = one<HTMLTextAreaElement>('textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(() => {
  vi.resetAllMocks()
  apiPost.mockResolvedValue(saved())
})
afterEach(cleanup)

describe('capstone review', () => {
  it('shows the work beside labelled scores', async () => {
    await show([capstone('a')], capstone('a'))
    expect(drawer().textContent).toContain('Work a')
    const group = one('fieldset')
    expect(group.querySelector('legend')?.textContent).toBe(requirements[0].label)
    expect(Array.from(group.querySelectorAll('label')).map((el) => el.textContent)).toEqual([
      '0Missing',
      '1Developing',
      '2Proficient',
      '3Exemplary',
    ])
  })

  it('shows the work formatted, not with its marks', async () => {
    const written = capstone('a', { content: '## 1. Problem Statement\n\n- **Core Job:** plan a week' })
    await show([written], written)
    const work = one('article')
    expect(work.querySelector('h3')?.textContent).toBe('1. Problem Statement')
    expect(work.querySelector('li')?.textContent).toBe('Core Job: plan a week')
    expect(work.textContent).not.toMatch(/##|\*\*/)
  })

  it('says what is missing instead of sending a half review', async () => {
    await show([capstone('a')], capstone('a'))
    await click(button('Approve'))
    expect(apiPost).not.toHaveBeenCalled()
    expect(all('fieldset').every((el) => el.textContent?.includes('Choose a score.'))).toBe(true)
    expect((document.activeElement as HTMLInputElement).name).toBe(`score-${requirements[0].id}`)

    await scoreEverything()
    await click(button('Ask for changes'))
    expect(drawer().textContent).toContain('Say what to change')
    expect(document.activeElement).toBe(one('textarea'))
    expect(apiPost).not.toHaveBeenCalled()
  })

  it('does not approve below 2, and names the parts', async () => {
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await click(one(`input[name="score-${requirements[0].id}"][value="1"]`))
    await click(button('Approve'))
    expect(apiPost).not.toHaveBeenCalled()
    expect(drawer().textContent).toContain(`Below that now: ${requirements[0].label}.`)
  })

  it('shows the parts and the facts of the edition the work was written against', async () => {
    const current = capstone('a', { briefVersion: 2 })
    await show([current], current)
    const parts = getCapstoneDefinition('foundations', 2)!.requirements.map(({ label }) => label)
    expect(all('fieldset legend').map((el) => el.textContent)).toEqual(parts)
    expect(one('article details table')).toBeTruthy()
  })

  it('sends the version that was read, then opens the next one that waits', async () => {
    const list = [capstone('a'), capstone('done', { status: 'reviewed' }), capstone('b')]
    await show(list, list[0])
    await scoreEverything(3)
    await click(button('Approve'))

    expect(apiPost).toHaveBeenCalledWith('/api/admin/capstones/a/review', {
      action: 'approve',
      emailLearner: true,
      scores: Object.fromEntries(requirements.map(({ id }) => [id, 3])),
      feedback: undefined,
      expectedSubmittedAt: '2026-01-01T00:00:00Z',
      expectedStatus: 'submitted',
      expectedIsPublic: false,
    })
    expect(one('[role="dialog"] [role="status"]').textContent).toContain('Approved Learner a’s capstone')
    expect(toast).not.toHaveBeenCalled()
    expect(handlers.onNext).toHaveBeenCalledWith('b')

    // The next one starts without the scores of the last.
    await show(list, list[2])
    expect(drawer().textContent).toContain('Work b')
    expect(all<HTMLInputElement>('input[type="radio"]').some((el) => el.checked)).toBe(false)
  })

  it('stays on the last one and shows the outcome, with nothing left to review', async () => {
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await click(button('Approve'))
    expect(handlers.onNext).not.toHaveBeenCalled()
    expect(handlers.refresh).toHaveBeenCalledTimes(1)

    const reviewed = capstone('a', { status: 'reviewed', isPublic: true, reviewedAt: '2026-02-01T00:00:00Z' })
    await show([], reviewed)
    expect(drawer().textContent).toContain('Reviewed on 1 Feb 2026')
    // Approved, but no public page: the learner's portfolio is private.
    expect(drawer().textContent).toContain('their portfolio is private')
    expect(all('button').map((el) => el.textContent)).not.toContain('Approve')
  })

  it('says when the scores and feedback were not stored, without calling it a failure', async () => {
    apiPost.mockResolvedValue(saved({ feedbackStored: false }))
    const list = [capstone('a'), capstone('b')]
    await show(list, list[0])
    await scoreEverything()
    await click(button('Approve'))
    await show([list[1]], list[1])

    // Still readable while the next capstone is on screen.
    expect(one('[role="status"]').textContent).toContain('Approved Learner a’s capstone')
    expect(one('[role="status"]').textContent).toContain('could not be stored')
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('asks before it rejects, and sends the feedback', async () => {
    await show([capstone('a')], capstone('a'))
    await scoreEverything(0)
    await writeFeedback('Needs evidence.')
    await click(button('Reject'))
    expect(apiPost).not.toHaveBeenCalled()
    await click(all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!)
    expect(apiPost.mock.calls[0][1]).toMatchObject({ action: 'reject', feedback: 'Needs evidence.' })
  })

  it('shows the newer version after a stale review, keeping what was written', async () => {
    apiPost.mockResolvedValue({
      ok: false,
      error: {
        status: 409,
        message: 'conflict',
        extra: {
          current: { status: 'submitted', isPublic: false, submittedAt: '2026-01-05T00:00:00Z', reviewedAt: null },
        },
      },
    })
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await writeFeedback('Good start.')
    await click(button('Approve'))
    expect(toast).not.toHaveBeenCalled()
    expect(handlers.refresh).toHaveBeenCalledTimes(1)

    await show([capstone('a')], capstone('a', { submittedAt: '2026-01-05T00:00:00Z', content: 'Second version' }))
    expect(one('[role="alert"]').textContent).toContain('The learner sent a newer version')
    expect(drawer().textContent).toContain('Second version')
    expect(one<HTMLTextAreaElement>('textarea').value).toBe('Good start.')

    apiPost.mockResolvedValue(saved())
    await click(button('Approve'))
    expect(apiPost.mock.calls[1][1].expectedSubmittedAt).toBe('2026-01-05T00:00:00Z')
  })

  it('says it was already reviewed, and how it stands', async () => {
    apiPost.mockResolvedValue({
      ok: false,
      error: {
        status: 409,
        message: 'conflict',
        extra: {
          current: {
            status: 'reviewed',
            isPublic: false,
            submittedAt: '2026-01-01T00:00:00Z',
            reviewedAt: '2026-01-03T00:00:00Z',
          },
        },
      },
    })
    await show([capstone('a'), capstone('b')], capstone('a'))
    await scoreEverything()
    await click(button('Approve'))
    expect(one('[role="alert"]').textContent).toContain('This was already reviewed on 3 Jan 2026')
    expect(one('[role="alert"]').textContent).toContain('It is private now')

    await show([capstone('b')], capstone('a', { status: 'reviewed', reviewedAt: '2026-01-03T00:00:00Z' }))
    await click(button('Next: Learner b'))
    expect(handlers.onNext).toHaveBeenCalledWith('b')
  })

  it('tells loading, failed and gone apart', async () => {
    const none = { id: null, capstone: null, failed: false }
    await show([], null, { openId: 'a', open: none })
    expect(one('[role="dialog"] [role="status"]').getAttribute('aria-label')).toBe('Loading the capstone')
    await show([], null, { openId: 'a', open: { ...none, id: 'a', failed: true } })
    expect(drawer().textContent).toContain('This capstone could not be loaded')
    await show([], null, { openId: 'a', open: { ...none, id: 'a' } })
    expect(drawer().textContent).toContain('This capstone no longer exists')
  })
})

describe('capstone list', () => {
  it('links to the public page on the learner site only when there is one', async () => {
    const published = capstone('a', { status: 'reviewed', isPublic: true, publicPath: '/p/ada/capstone/foundations' })
    await show([published, capstone('b')], null)
    const links = all<HTMLAnchorElement>('table a')
    expect(links).toHaveLength(1)
    expect(links[0].href).toMatch(/^https?:\/\/[^/]+\/p\/ada\/capstone\/foundations$/)
    expect(links[0].getAttribute('href')).toMatch(/^http/)
    expect(links[0].rel).toBe('noopener noreferrer')

    // The link is not a click on the row.
    await click(links[0])
    expect(handlers.onOpen).not.toHaveBeenCalled()
    await click(one('tbody tr'))
    expect(handlers.onOpen).toHaveBeenCalledWith('a')
  })

  it('says how long someone has waited, and only for work that was sent', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-08T12:00:00Z'), toFake: ['Date'] })
    await show([capstone('a'), capstone('d', { status: 'draft' })], null)
    const rows = all('tbody tr').map((el) => el.textContent)
    expect(rows[0]).toContain('Waiting 7 days')
    expect(rows[1]).toContain('Not sent yet')
    vi.useRealTimers()
  })
})

describe('capstoneStatus', () => {
  it('calls a capstone published only when there is a page to open', () => {
    const label = (over: object) => capstoneStatus(capstone('a', { status: 'reviewed', ...over })).label
    expect(label({ isPublic: true, publicPath: '/p/asha/capstone/discovery' })).toBe('Published')
    expect(label({ isPublic: true, publicPath: null })).toBe('Approved')
    expect(label({ isPublic: false, publicPath: null })).toBe('Kept private')
  })
})
