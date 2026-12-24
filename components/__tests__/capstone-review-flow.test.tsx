/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { all, button, cleanup, click, one, render } from './helpers/dom'
import { capstone, pageOf } from './helpers/moderation-fixtures'

// Reviewing a capstone on the whole moderation page: what a decision does to the public page,
// how long a review that is not sent stays, and the question before it is thrown away.

const nav = vi.hoisted(() => ({ query: '', push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
const toast = vi.fn()
const apiPost = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: nav.refresh }),
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/admin/moderation',
}))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/lib/api/client', () => ({ apiPost: (...args: unknown[]) => apiPost(...args), apiPatch: vi.fn() }))

import { ModerationWorkspace } from '@/components/admin/moderation/ModerationWorkspace'
import { getCapstoneDefinition } from '@/config/capstones'
import type { ModerationCapstoneRow } from '@/lib/admin/moderation-service'

const requirements = getCapstoneDefinition('foundations', 1)!.requirements

/** Sent by someone with a public portfolio: the learner site shows it before anyone reviews it. */
const LIVE = { isPublic: true, portfolioPublic: true, username: 'ada' }
/** Kept private by someone with a public portfolio. */
const KEPT_BACK = { isPublic: false, portfolioPublic: true, username: 'ada' }
const NO_PORTFOLIO = { isPublic: false, portfolioPublic: false, username: 'ada' }

const saved = (over = {}) => ({
  ok: true,
  status: 200,
  data: { success: true, isPublic: true, feedbackStored: true, learnerCachePurged: true, ...over },
})
const refused = (status: number, current?: object) => ({
  ok: false,
  error: { status, message: 'The review could not be saved.', extra: current && { current } },
})

/** The page as the server answers for the address. */
const show = (list: ModerationCapstoneRow[], opened: ModerationCapstoneRow | null) => {
  nav.query = opened ? `tab=capstones&capstone=${opened.id}` : 'tab=capstones'
  return render(
    <ModerationWorkspace
      data={{
        tab: 'capstones',
        list: pageOf(list),
        open: { id: opened?.id ?? null, capstone: opened, failed: false },
      }}
      waiting={{}}
    />
  )
}

const drawer = () => one('[role="dialog"]')
/** What the drawer says about the decision that was just saved. */
const savedText = () => one('[role="dialog"] [role="status"]').textContent
const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const confirmButton = () => all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!
const feedbackBox = () => one<HTMLTextAreaElement>('textarea')
const scoresChosen = () => all<HTMLInputElement>('input[type="radio"]').filter((el) => el.checked).length
const helpOf = (name: string) =>
  button(name)
    .getAttribute('aria-describedby')!
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')
const addressAsked = (method: typeof nav.push) =>
  Object.fromEntries(new URLSearchParams(String(method.mock.calls.at(-1)?.[0]).split('?')[1]))

async function scoreEverything(score = 2) {
  for (const { id } of requirements) await click(one(`input[name="score-${id}"][value="${score}"]`))
}

const writeFeedback = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(feedbackBox(), value)
    feedbackBox().dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(() => {
  vi.resetAllMocks()
  apiPost.mockResolvedValue(saved())
})
afterEach(cleanup)

describe('what a decision does to the public page', () => {
  it('says that a capstone is public already, and what each decision does to it', async () => {
    await show([capstone('a', LIVE)], capstone('a', LIVE))
    expect(drawer().textContent).toContain('It is public now. Anyone can open it on their portfolio.')
    expect(helpOf('Approve')).toContain('keeps it public')
    expect(helpOf('Ask for changes')).toContain('takes it down')
    expect(helpOf('Reject')).toContain('takes it down')
    expect(drawer().textContent).not.toContain('stays private')
  })

  it.each(['Reject', 'Ask for changes'])('%s asks before it takes a public capstone down', async (decision) => {
    await show([capstone('a', LIVE)], capstone('a', LIVE))
    await scoreEverything()
    await writeFeedback('Needs evidence.')
    await click(button(decision))
    expect(question()?.textContent).toContain('takes it off their portfolio')
    expect(question()?.textContent).not.toContain('stays private')
    expect(apiPost).not.toHaveBeenCalled()

    apiPost.mockResolvedValue(saved({ isPublic: false }))
    await click(confirmButton())
    expect(savedText()).toContain('It is no longer public.')
  })

  it.each(['Reject', 'Ask for changes'])('%s says that a private capstone stays private', async (decision) => {
    await show([capstone('a', NO_PORTFOLIO)], capstone('a', NO_PORTFOLIO))
    await scoreEverything()
    await writeFeedback('Needs evidence.')
    await click(button(decision))
    expect(question()?.textContent).toContain('It stays private.')
    await click(confirmButton())
    expect(savedText()).toContain('It stays private.')
  })

  it.each([
    ['with a public portfolio', KEPT_BACK],
    ['without one', NO_PORTFOLIO],
  ])('approving keeps private what the learner kept private (%s)', async (_, reach) => {
    await show([capstone('a', reach)], capstone('a', reach))
    expect(drawer().textContent).toContain('It is private. Only the learner can see it.')
    expect(helpOf('Approve')).toContain('keeps it private')
    expect(drawer().textContent).not.toContain('publish')
    await scoreEverything()
    apiPost.mockResolvedValue(saved({ isPublic: false }))
    await click(button('Approve'))
    expect(question()).toBeNull()
    expect(apiPost.mock.calls[0][1]).toMatchObject({ action: 'approve' })
    expect(savedText()).toBe('Approved Learner a’s capstone. It stays private.')
  })

  it('does not say anyone can see an approved capstone when there is no public portfolio', async () => {
    const waiting = { isPublic: true, portfolioPublic: false, username: 'ada' }
    await show([capstone('a', waiting)], capstone('a', waiting))
    expect(drawer().textContent).toContain('They have no public portfolio.')
    expect(helpOf('Approve')).toContain('once they have one')
    await scoreEverything()
    await click(button('Approve'))
    expect(savedText()).toBe('Approved Learner a’s capstone')
  })

  it('says when it does not know whether the capstone is public', async () => {
    const unread = { isPublic: true, portfolioPublic: false, username: null, learnerLookupFailed: true }
    await show([capstone('a', unread)], capstone('a', unread))
    expect(drawer().textContent).toContain('It may be public now.')
    expect(drawer().textContent).toContain('could not be loaded')
    await scoreEverything()
    await writeFeedback('Needs evidence.')
    await click(button('Reject'))
    expect(question()?.textContent).toContain('It may be public now.')
    expect(question()?.textContent).not.toContain('stays private')
  })

  it('does not say it is down while the learner site can still show it', async () => {
    apiPost.mockResolvedValue(saved({ isPublic: false, learnerCachePurged: false, feedbackStored: false }))
    await show([capstone('a', LIVE)], capstone('a', LIVE))
    await scoreEverything()
    await writeFeedback('Needs evidence.')
    await click(button('Reject'))
    await click(confirmButton())
    expect(drawer().textContent).not.toContain('no longer public')
    const notice = one('[role="dialog"] [role="alert"]').textContent
    expect(notice).toContain('up to an hour')
    // Two things went wrong, and both are said.
    expect(notice).toContain('could not be stored')
  })

  it('says nothing about a public page that does not exist', async () => {
    apiPost.mockResolvedValue(saved({ learnerCachePurged: false }))
    await show([capstone('a', NO_PORTFOLIO)], capstone('a', NO_PORTFOLIO))
    await scoreEverything()
    await click(button('Approve'))
    expect(drawer().textContent).not.toContain('an hour')
  })

  it('shows in the list which waiting capstones are public', async () => {
    await show([capstone('a', LIVE), capstone('b', NO_PORTFOLIO)], null)
    const rows = all('tbody tr').map((el) => el.textContent)
    expect(rows[0]).toContain('Public now')
    expect(rows[1]).not.toContain('Public now')
  })
})

describe('the email about a review', () => {
  const emailBox = () => one<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')

  it('is sent unless it is switched off, for that review only', async () => {
    const list = [capstone('a'), capstone('b')]
    await show(list, list[0])
    expect(emailBox().closest('label')?.textContent).toContain('Email the learner')
    expect(emailBox().checked).toBe(true)
    await scoreEverything()
    await click(emailBox())
    await click(button('Approve'))
    expect(apiPost.mock.calls[0][1]).toMatchObject({ action: 'approve', emailLearner: false })

    await show([list[1]], list[1])
    expect(emailBox().checked).toBe(true)
    await scoreEverything()
    await click(button('Approve'))
    expect(apiPost.mock.calls[1][1]).toMatchObject({ emailLearner: true })
  })
})

describe('after a decision', () => {
  const list = [capstone('a'), capstone('b')]
  const approve = async () => {
    await scoreEverything()
    await click(button('Approve'))
  }

  it('says so above the next capstone, not in a message that covers its buttons', async () => {
    await show(list, list[0])
    await approve()
    await show([list[1]], list[1])
    expect(drawer().textContent).toContain('Work b')
    expect(savedText()).toContain('Approved Learner a’s capstone')
    expect(toast).not.toHaveBeenCalled()
  })

  it('no longer says so once the drawer was closed', async () => {
    await show(list, list[0])
    await approve()
    await show([list[1]], list[1])
    await show([list[1]], null)
    await show([list[1]], list[1])
    expect(drawer().textContent).not.toContain('Approved Learner a')
  })

  it('shows a decision that failed, and moves it into view', async () => {
    const shown = vi.fn()
    Element.prototype.scrollIntoView = function () {
      shown(this.textContent)
    }
    onTestFinished(() => void Reflect.deleteProperty(Element.prototype, 'scrollIntoView'))
    apiPost.mockResolvedValue(refused(500))
    await show(list, list[0])
    await approve()
    expect(one('[role="dialog"] [role="alert"]').textContent).toContain('The review was not saved')
    expect(shown).toHaveBeenLastCalledWith(expect.stringContaining('The review was not saved'))
    expect(toast).not.toHaveBeenCalled()
  })

  it('puts the keyboard on the work of the next capstone', async () => {
    await show(list, list[0])
    await scoreEverything()
    button('Approve').focus()
    await click(button('Approve'))
    // The address changes before the server has read the next one.
    nav.query = 'tab=capstones&capstone=b'
    await render(
      <ModerationWorkspace
        data={{ tab: 'capstones', list: pageOf(list), open: { id: 'a', capstone: list[0], failed: false } }}
        waiting={{}}
      />
    )
    await show([list[1]], list[1])
    expect(document.activeElement?.getAttribute('aria-label')).toBe('What Learner b sent')
  })

  it('does the same when the next capstone is there before the question has faded out', async () => {
    let fadedOut = () => {}
    const finished = new Promise<void>((resolve) => (fadedOut = resolve))
    const getAnimations = vi.fn(() => [{ finished, pending: false, playState: 'running' }])
    Object.defineProperty(HTMLElement.prototype, 'getAnimations', { configurable: true, value: getAnimations })
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations'))

    await show(list, list[0])
    await scoreEverything()
    await writeFeedback('Add evidence.')
    await click(button('Ask for changes'))
    confirmButton().focus()
    await click(confirmButton())
    await show([list[1]], list[1])
    expect(question()).not.toBeNull()

    getAnimations.mockReturnValue([])
    await act(async () => fadedOut())
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(question()).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('What Learner b sent')
  })
})

describe('a review that is not sent yet', () => {
  it('is gone once it was sent, so a new version opens blank', async () => {
    const first = capstone('a')
    await show([first], first)
    await scoreEverything()
    await writeFeedback('Add evidence.')
    await click(button('Ask for changes'))
    await click(confirmButton())
    expect(apiPost).toHaveBeenCalledTimes(1)

    await show([], capstone('a', { status: 'reviewed', reviewedAt: '2026-01-02T00:00:00Z' }))
    await show([], null)
    const second = capstone('a', { submittedAt: '2026-01-09T00:00:00Z', content: 'Second version' })
    await show([second], second)
    expect(drawer().textContent).toContain('Second version')
    expect(feedbackBox().value).toBe('')
    expect(scoresChosen()).toBe(0)
  })

  it('does not bring scores for an older version to a new one', async () => {
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await show([capstone('a')], null)
    const second = capstone('a', { submittedAt: '2026-01-09T00:00:00Z' })
    await show([second], second)
    expect(scoresChosen()).toBe(0)
  })

  it('stays when the learner sent a newer version while it was being sent', async () => {
    apiPost.mockResolvedValue(
      refused(409, { status: 'submitted', isPublic: false, submittedAt: '2026-01-05T00:00:00Z', reviewedAt: null })
    )
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await click(button('Approve'))
    // The old version is on screen until the page is read again.
    expect(scoresChosen()).toBe(requirements.length)
    const newer = capstone('a', { submittedAt: '2026-01-05T00:00:00Z' })
    await show([newer], newer)
    expect(scoresChosen()).toBe(requirements.length)
    expect(one('[role="dialog"] [role="alert"]').textContent).toContain('The learner sent a newer version')
  })

  it('stays when it could not be saved, and when the list is read again', async () => {
    apiPost.mockResolvedValue(refused(500))
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await writeFeedback('Good start.')
    await click(button('Approve'))
    await show([capstone('b'), capstone('a')], capstone('a'))
    expect(feedbackBox().value).toBe('Good start.')
    expect(scoresChosen()).toBe(requirements.length)
  })

  it('stays with a warning when a newer version appears under it', async () => {
    await show([capstone('a')], capstone('a'))
    await writeFeedback('Good start.')
    const newer = capstone('a', { submittedAt: '2026-01-05T00:00:00Z' })
    await show([newer], newer)
    expect(feedbackBox().value).toBe('Good start.')
    expect(one('[role="dialog"] [role="alert"]').textContent).toContain('The learner sent a newer version')
  })

  it('can still be read when another admin decided first', async () => {
    apiPost.mockResolvedValue(
      refused(409, {
        status: 'reviewed',
        isPublic: false,
        submittedAt: '2026-01-01T00:00:00Z',
        reviewedAt: '2026-01-03T00:00:00Z',
      })
    )
    await show([capstone('a')], capstone('a'))
    await scoreEverything()
    await writeFeedback('Good start.')
    await click(button('Approve'))
    await show([capstone('b')], capstone('a', { status: 'reviewed', reviewedAt: '2026-01-03T00:00:00Z' }))
    expect(drawer().textContent).toContain('Your feedback, not sent')
    expect(drawer().textContent).toContain('Good start.')
  })
})

describe('leaving a review that is not sent', () => {
  const list = [capstone('a'), capstone('b')]

  it('opens the account of the learner in a new tab, without a question', async () => {
    await show(list, list[0])
    await writeFeedback('Good start.')
    const account = one<HTMLAnchorElement>('[role="dialog"] a[href^="/admin/users"]')
    expect(account.target).toBe('_blank')
    expect(account.rel).toContain('noopener')
    account.addEventListener('click', (event) => event.preventDefault())
    await click(account)
    expect(question()).toBeNull()
  })

  it('asks before the drawer closes, and keeps the text when the answer is no', async () => {
    await show(list, list[0])
    await writeFeedback('Good start.')
    await click(button('Close'))
    expect(question()?.textContent).toContain('Learner a')
    await click(button('Keep writing'))
    expect(nav.push).not.toHaveBeenCalled()
    expect(feedbackBox().value).toBe('Good start.')

    await click(button('Close'))
    await click(button('Discard review'))
    expect(addressAsked(nav.push)).toEqual({ tab: 'capstones' })
    await show(list, null)
    await show(list, list[0])
    expect(feedbackBox().value).toBe('')
  })

  it.each([
    ['nothing was typed', async () => {}],
    ['only spaces were typed', () => writeFeedback('   ')],
    ['only scores were chosen', () => scoreEverything()],
  ])('does not ask when %s', async (_, prepare) => {
    await show(list, list[0])
    await prepare()
    await click(button('Close'))
    expect(question()).toBeNull()
    expect(addressAsked(nav.push)).toEqual({ tab: 'capstones' })
  })

  it('goes on to the next capstone after a review with feedback, without a question', async () => {
    await show(list, list[0])
    await scoreEverything()
    await writeFeedback('Well done.')
    await click(button('Approve'))
    expect(question()).toBeNull()
    expect(addressAsked(nav.replace)).toEqual({ tab: 'capstones', capstone: 'b' })
  })

  describe('after Back closed the drawer', () => {
    beforeEach(async () => {
      await show(list, list[0])
      await writeFeedback('Good start.')
      await show(list, null)
    })

    it('still has the text when the same capstone is opened again', async () => {
      await click(one('[aria-label="Open Learner a’s capstone"]'))
      expect(question()).toBeNull()
      await show(list, list[0])
      expect(feedbackBox().value).toBe('Good start.')
    })

    it('asks before another capstone is opened', async () => {
      await click(one('[aria-label="Open Learner b’s capstone"]'))
      expect(question()?.textContent).toContain('Learner a')
      expect(nav.push).not.toHaveBeenCalled()
      await click(button('Discard review'))
      expect(addressAsked(nav.push)).toEqual({ tab: 'capstones', capstone: 'b' })
    })

    it('asks before the tab changes', async () => {
      const portfolios = all('[role="tab"]').find((el) => el.textContent?.includes('Portfolios'))!
      await click(portfolios)
      expect(question()).not.toBeNull()
      expect(nav.push).not.toHaveBeenCalled()
      await click(button('Discard review'))
      expect(addressAsked(nav.push)).toEqual({ tab: 'portfolios' })
    })

    it('asks before a link or the browser leaves the page', async () => {
      const away = document.body.appendChild(document.createElement('a'))
      away.href = '/admin/users'
      try {
        await click(away)
        expect(question()).not.toBeNull()
        await click(button('Discard review'))
        expect(nav.push).toHaveBeenCalledWith('/admin/users')
      } finally {
        away.remove()
      }
    })

    it('still has the text after Back went to another tab, or to another capstone', async () => {
      nav.query = 'tab=testimonials'
      await render(<ModerationWorkspace data={{ tab: 'testimonials', list: pageOf([]) }} waiting={{}} />)
      await show(list, list[1])
      expect(feedbackBox().value).toBe('')
      await show(list, list[0])
      expect(feedbackBox().value).toBe('Good start.')
    })

    it('makes the browser ask before the page is closed or loaded again', async () => {
      const leave = () => {
        const event = new Event('beforeunload', { cancelable: true })
        window.dispatchEvent(event)
        return event.defaultPrevented
      }
      expect(leave()).toBe(true)
      await click(one('[aria-label="Open Learner b’s capstone"]'))
      await click(button('Discard review'))
      expect(leave()).toBe(false)
    })
  })
})
