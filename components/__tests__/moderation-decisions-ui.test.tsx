/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, deferred, one, render, wait } from './helpers/dom'
import { capstone, feedback, fellowRequest, portfolio, testimonial } from './helpers/moderation-fixtures'

// Every decision says what happened, reads the list again after a success, and also when the
// server answers that the row is gone (404) or was decided by someone else (409).

const toast = vi.fn()
const apiPatch = vi.fn()
const apiPost = vi.fn()
const refresh = vi.fn()

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/lib/api/client', () => ({
  apiPatch: (...args: unknown[]) => apiPatch(...args),
  apiPost: (...args: unknown[]) => apiPost(...args),
}))

import { CapstonesView } from '@/components/admin/moderation/CapstonesView'
import { FeedbackListView } from '@/components/admin/moderation/FeedbackListView'
import { FeedbackModerationView } from '@/components/admin/moderation/FeedbackModerationView'
import { PortfoliosView } from '@/components/admin/moderation/PortfoliosView'
import { useReviewDrafts } from '@/components/admin/moderation/use-review-drafts'
import { FellowRequestsView } from '@/components/admin/users/FellowRequestsView'

const saved = { ok: true, status: 200, data: { success: true } }
const refused = (status: number, message: string) => ({ ok: false, error: { status, message } })
/** Another admin changed it first. The server says how it stands now. */
const changed = (current: object) => ({
  ok: false,
  error: { status: 409, message: 'Someone else changed this, so nothing was saved.', extra: { current } },
})
const view = { status: 'pending', isLoading: false, refresh }
const dialog = () => one('[role="dialog"], [role="alertdialog"]')

/** The kit's `type` is for inputs; this one is for a textarea. */
const write = (value: string) =>
  act(async () => {
    const area = one<HTMLTextAreaElement>('textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(() => {
  vi.resetAllMocks()
  apiPatch.mockResolvedValue(saved)
  apiPost.mockResolvedValue(saved)
})
afterEach(cleanup)

describe('testimonials', () => {
  it('saves a decision, says so and reads the list again', async () => {
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    await click(button('Approve'))
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/feedback/t1', {
      action: 'approve',
      expectedStatus: 'pending',
      expectedIsPublished: false,
    })
    expect(toast).toHaveBeenCalledWith('Author t1’s testimonial is approved, not published', 'success')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['one that waits', testimonial('t1'), ['Publish', 'Approve', 'Reject']],
    ['an approved one', testimonial('t1', { status: 'approved' }), ['Publish', 'Reject']],
    ['one on the website', testimonial('t1', { status: 'approved', isPublished: true }), ['Take down', 'Reject']],
    ['a rejected one', testimonial('t1', { status: 'rejected' }), ['Publish', 'Approve']],
  ])('offers only what makes sense for %s', async (_, item, expected) => {
    await render(<FeedbackModerationView testimonials={[item]} {...view} />)
    const names = all('table button').map((el) => el.textContent)
    expect(names.filter(Boolean)).toEqual(expected)
  })

  it('reads the list again when the testimonial is gone, and not when saving failed', async () => {
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    apiPatch.mockResolvedValueOnce(refused(500, 'The change could not be saved.'))
    await click(button('Reject'))
    expect(toast).toHaveBeenLastCalledWith('The change could not be saved.', 'error')
    expect(refresh).not.toHaveBeenCalled()

    apiPatch.mockResolvedValueOnce(refused(404, 'That item no longer exists. Refresh the list.'))
    await click(button('Reject'))
    expect(toast).toHaveBeenLastCalledWith('That item no longer exists. Refresh the list.', 'error')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('does not take a second decision while the first is being saved', async () => {
    const answer = deferred<unknown>()
    apiPatch.mockReturnValue(answer.promise)
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    await click(button('Approve'))
    await click(button('Reject'))
    expect(apiPatch).toHaveBeenCalledTimes(1)
    await act(async () => answer.resolve(saved))
  })

  it('edits the text in a dialog that stays open when saving fails', async () => {
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    await click(button('Edit testimonial from Author t1'))
    const label = one<HTMLLabelElement>(`label[for="${one('textarea').id}"]`)
    expect(label.textContent).toContain('Text')

    await write('   ')
    await click(button('Save'))
    expect(dialog().textContent).toContain('Write the testimonial text.')
    expect(apiPatch).not.toHaveBeenCalled()

    apiPatch.mockResolvedValueOnce(refused(500, 'The change could not be saved.'))
    await write('Fixed text')
    await click(button('Save'))
    expect(apiPatch.mock.calls[0][1]).toMatchObject({ action: 'edit', updatedContent: 'Fixed text' })
    expect(dialog().textContent).toContain('The change could not be saved.')

    await click(button('Save'))
    expect(toast).toHaveBeenLastCalledWith('Testimonial saved', 'success')
  })

  it('keeps an edit when another admin published the testimonial first, and can save it after that', async () => {
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    await click(button('Edit testimonial from Author t1'))
    await write('Fixed text')
    apiPatch.mockResolvedValueOnce(changed({ status: 'approved', isPublished: true }))
    await click(button('Save'))

    expect(dialog().textContent).toContain('Someone else changed this, so nothing was saved.')
    expect(dialog().textContent).toContain('It is on the website, so the change shows there too.')
    expect(one<HTMLTextAreaElement>('textarea').value).toBe('Fixed text')

    await click(button('Save'))
    expect(apiPatch.mock.calls[1][1]).toEqual({
      action: 'edit',
      updatedContent: 'Fixed text',
      expectedStatus: 'approved',
      expectedIsPublished: true,
    })
  })
})

describe('the website after a testimonial decision', () => {
  const onSite = testimonial('t1', { status: 'approved', isPublished: true })
  const answer = (learnerCachePurged: boolean) => ({ ...saved, data: { success: true, learnerCachePurged } })
  const lastToast = () => String(toast.mock.lastCall?.[0])

  it('says at once that it is off when the website was told', async () => {
    apiPatch.mockResolvedValue(answer(true))
    await render(<FeedbackModerationView testimonials={[onSite]} {...view} status="approved" />)
    await click(button('Take down'))
    expect(lastToast()).toBe('Author t1’s testimonial is off the website')
    await click(button('Reject'))
    expect(lastToast()).toBe('Author t1’s testimonial is rejected and off the website')
  })

  it.each(['Take down', 'Reject'])('%s does not say it is off while the website can still show it', async (name) => {
    apiPatch.mockResolvedValue(answer(false))
    await render(<FeedbackModerationView testimonials={[onSite]} {...view} status="approved" />)
    await click(button(name))
    expect(lastToast()).not.toContain('off the website')
    expect(lastToast()).toContain('The website can still show it for up to an hour.')
  })

  it('says that a new one, or a new text, can take up to an hour', async () => {
    apiPatch.mockResolvedValue(answer(false))
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    await click(button('Publish'))
    expect(lastToast()).not.toContain('is on the website')
    expect(lastToast()).toContain('up to an hour')

    await render(<FeedbackModerationView testimonials={[onSite]} {...view} />)
    await click(button('Edit testimonial from Author t1'))
    await write('Fixed text')
    await click(button('Save'))
    expect(lastToast()).toContain('The website can show the old text for up to an hour.')
  })

  it('says nothing about the website when the decision has nothing to do with it', async () => {
    apiPatch.mockResolvedValue(answer(false))
    await render(<FeedbackModerationView testimonials={[testimonial('t1')]} {...view} />)
    for (const name of ['Approve', 'Reject']) {
      await click(button(name))
      expect(lastToast()).not.toContain('hour')
    }
  })
})

describe('what could not be read', () => {
  it('does not say that a sender has no email or no account', async () => {
    const unread = feedback('f1', { authorName: 'Learner', authorEmail: null, userExists: false, authorLookupFailed: true })
    await render(<FeedbackListView feedback={[unread]} {...view} status="new" />)
    const text = () => document.body.textContent
    expect(text()).toContain('Name could not be loaded')
    expect(text()).toContain('Email could not be loaded')
    await click(one('tbody tr'))
    expect(dialog().textContent).toContain('could not be loaded')
    expect(text()).not.toContain('No email')
    expect(text()).not.toContain('Deleted account')
    // The account can still be there, so it can be opened.
    expect(one<HTMLAnchorElement>('[role="dialog"] a').href).toContain('userId=u-f1')
  })

  it('still says that someone has no email, or deleted the account', async () => {
    const list = [feedback('f1', { authorEmail: null }), feedback('f2', { authorEmail: null, userExists: false })]
    await render(<FeedbackListView feedback={list} {...view} status="new" />)
    const rows = all('tbody tr').map((el) => el.textContent)
    expect(rows[0]).toContain('No email')
    expect(rows[1]).toContain('Deleted account')
  })

  it('does not give the stand-in name of a testimonial as a name', async () => {
    const unread = testimonial('t1', { authorName: 'Learner', authorLookupFailed: true })
    await render(<FeedbackModerationView testimonials={[unread]} {...view} />)
    expect(one('tbody tr').textContent).toContain('Name could not be loaded')
  })

  it('does not give the stand-in name of a capstone learner as a name', async () => {
    const unread = capstone('c1', { learnerName: 'Learner', learnerLookupFailed: true })
    const Capstones = () => (
      <CapstonesView
        capstones={[unread]}
        openId="c1"
        open={{ id: 'c1', capstone: unread, failed: false }}
        drafts={useReviewDrafts('c1', unread)}
        onOpen={vi.fn()}
        onNext={vi.fn()}
        onClose={vi.fn()}
        {...view}
      />
    )
    await render(<Capstones />)
    expect(one('tbody tr').textContent).toContain('Name could not be loaded')
    expect(dialog().textContent).toContain('Name could not be loaded')
  })

  it('does not count zero capstones when they could not be counted', async () => {
    const list = [portfolio('1', { capstoneCount: 0, capstoneCountFailed: true }), portfolio('2', { capstoneCount: 0 })]
    await render(<PortfoliosView portfolios={list} isSearching={false} {...view} />)
    const cells = all('tbody tr').map((row) => row.querySelectorAll('td')[2].textContent)
    expect(cells[0]).toBe('-Could not be counted')
    expect(cells[1]).toBe('0')
  })
})

describe('feedback', () => {
  const open = () => click(one('[aria-label="Open feedback from Author f1"]'))

  it('shows words, not keys', async () => {
    await render(<FeedbackListView feedback={[feedback('f1', { category: 'curriculum' })]} {...view} status="new" />)
    expect(one('table').textContent).toContain('CurriculumAfter an hour of learning')
    expect(one('table').textContent).toContain('New')
    expect(document.body.textContent).not.toContain('usage_1hr')
  })

  it('sets a status and shows it in the open drawer', async () => {
    await render(<FeedbackListView feedback={[feedback('f1')]} {...view} status="new" />)
    await open()
    await click(button('Resolved'))
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/feedback/f1', {
      action: 'update_status',
      status: 'resolved',
      expectedStatus: 'new',
    })
    expect(toast).toHaveBeenCalledWith('Marked as resolved', 'success')
    expect(refresh).toHaveBeenCalledTimes(1)
    // It is resolved now, so that is not offered any more.
    expect(all('[role="dialog"] button').map((el) => el.textContent)).not.toContain('Resolved')
  })

  it('shows the status another admin gave it, and decides from there', async () => {
    apiPatch.mockResolvedValueOnce(changed({ status: 'planned' }))
    await render(<FeedbackListView feedback={[feedback('f1')]} {...view} status="new" />)
    await open()
    await click(button('Resolved'))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(all('[role="dialog"] button').map((el) => el.textContent)).not.toContain('Planned')

    await click(button('Resolved'))
    expect(apiPatch.mock.calls[1][1]).toEqual({ action: 'update_status', status: 'resolved', expectedStatus: 'planned' })
  })

  it('keeps the old status when saving failed', async () => {
    apiPatch.mockResolvedValue(refused(500, 'The change could not be saved.'))
    await render(<FeedbackListView feedback={[feedback('f1')]} {...view} status="new" />)
    await open()
    await click(button('Resolved'))
    expect(button('Resolved')).toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('says who sent it when there is no account to open', async () => {
    await render(
      <FeedbackListView feedback={[feedback('f1', { userId: null, authorEmail: null })]} {...view} status="new" />
    )
    expect(one('table').textContent).toContain('Not signed in')
  })
})

describe('Fellow requests', () => {
  const confirm = () => click(all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!)

  it('says what an approval does before it does it, then reads the list again', async () => {
    await render(<FellowRequestsView requests={[fellowRequest('r1')]} {...view} />)
    await click(button('Approve'))
    expect(apiPatch).not.toHaveBeenCalled()
    expect(dialog().textContent).toContain('Make Learner r1 a Fellow?')
    expect(dialog().textContent).toContain('“Product Management Fellow at Prodily”')
    expect(dialog().textContent).toContain('anyone can see it')
    expect(dialog().textContent).toContain('email')
    expect(dialog().textContent).not.toContain('requirements')

    await confirm()
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(apiPost).not.toHaveBeenCalled()
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/fellow-requests/r1', { decision: 'approved' })
    expect(toast).toHaveBeenCalledWith('Learner r1 is now a Fellow', 'success')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  describe('the keyboard', () => {
    const focused = () => document.activeElement
    const decide = async (name: 'Approve' | 'Decline') => {
      await render(<FellowRequestsView requests={[fellowRequest('r1'), fellowRequest('r2')]} {...view} />)
      button(name).focus()
      await click(button(name))
    }

    it.each(['Approve', 'Decline'] as const)('stays with the list after “%s”, also when it is read again', async (name) => {
      await decide(name)
      await confirm()
      await wait()
      await render(<FellowRequestsView requests={[fellowRequest('r1'), fellowRequest('r2')]} {...view} isLoading />)
      await render(<FellowRequestsView requests={[fellowRequest('r2')]} {...view} />)
      expect(focused()?.matches('h2')).toBe(true)
      expect(focused()?.textContent).toBe('Fellow requests')
      await render(<FellowRequestsView requests={[]} {...view} />)
      expect(focused()?.matches('h2')).toBe(true)
    })

    it('goes back to the button when nothing was decided', async () => {
      await decide('Approve')
      await click(button('Cancel'))
      await wait()
      expect(focused()).toBe(button('Approve'))
    })
  })

  it('says how many requirements are missing before an approval', async () => {
    const early = fellowRequest('r1', { isEligible: false, readinessCompletedCount: 2 })
    await render(<FellowRequestsView requests={[early]} {...view} />)
    await click(button('Approve'))
    expect(dialog().textContent).toContain('Only 2 of 4 requirements are met')
  })

  it('shows who is a Fellow already, and only offers to close the request', async () => {
    // The server approves a Fellow without a public portfolio too: nothing changes for them.
    const fellow = fellowRequest('r1', { isFellow: true, isPortfolioPublic: false })
    await render(<FellowRequestsView requests={[fellow, fellowRequest('r2')]} {...view} />)
    const rows = all('tbody tr')
    expect(rows[0].textContent).toContain('Already a Fellow')
    expect(rows[0].textContent).not.toContain('Decline')
    expect(rows[1].textContent).not.toContain('Already a Fellow')
    expect(rows[1].textContent).toContain('Decline')

    await click(button('Approve'))
    expect(dialog().textContent).toContain('no email')
    expect(dialog().textContent).not.toContain('from now on')
    await confirm()
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/fellow-requests/r1', { decision: 'approved' })
    expect(toast).toHaveBeenCalledWith('The request is closed. Learner r1 was a Fellow already.', 'success')
  })

  it('shows why a Fellow cannot be declined, and reads the list again', async () => {
    const message = 'This person is already a PM Fellow, so the request cannot be declined.'
    apiPatch.mockResolvedValue({ ok: false, error: { status: 409, code: 'ALREADY_FELLOW', message } })
    await render(<FellowRequestsView requests={[fellowRequest('r1')]} {...view} />)
    await click(button('Decline'))
    await confirm()
    expect(toast).toHaveBeenCalledWith(message, 'error')
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it('does not take unknown for no, and leaves the decision to the server', async () => {
    const unread = fellowRequest('r1', {
      userName: 'Learner',
      username: null,
      email: null,
      isPortfolioPublic: null,
      isEligible: null,
      isFellow: null,
      readinessCompletedCount: null,
      lookupFailed: true,
    })
    await render(<FellowRequestsView requests={[unread]} {...view} />)
    const row = one('tbody tr').textContent
    expect(row).toContain('Name could not be loaded')
    expect(row).toContain('Requirements, portfolio and Fellow title could not be checked')
    expect(row).not.toContain('private')
    expect(row).not.toContain('No longer')
    expect(row).not.toContain('of 4')
    expect(button('Decline').disabled).toBe(false)

    expect(button('Approve').disabled).toBe(false)
    await click(button('Approve'))
    expect(dialog().textContent).toContain('could not be checked')
  })

  it('names only what could not be checked', async () => {
    const unread = fellowRequest('r1', { isEligible: null, readinessCompletedCount: null, lookupFailed: true })
    await render(<FellowRequestsView requests={[unread]} {...view} />)
    expect(one('tbody tr').textContent).toContain('Learner r1')
    expect(one('tbody tr').textContent).toContain('Requirements could not be checked')
  })

  it('cannot approve without a public portfolio, and says why', async () => {
    await render(<FellowRequestsView requests={[fellowRequest('r1', { isPortfolioPublic: false })]} {...view} />)
    expect(button('Approve').disabled).toBe(true)
    expect(one('table').textContent).toContain('Portfolio is private')
    expect(button('Decline').disabled).toBe(false)
  })

  it('asks before declining and sends the reason', async () => {
    await render(<FellowRequestsView requests={[fellowRequest('r1')]} {...view} />)
    await click(button('Decline'))
    expect(apiPatch).not.toHaveBeenCalled()
    expect(dialog().textContent).toContain('Decline Learner r1’s request?')

    await write(' Portfolio is thin ')
    await click(all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!)
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/fellow-requests/r1', {
      decision: 'rejected',
      rejectionReason: 'Portfolio is thin',
    })
  })

  it('shows how it stands now when someone else decided first', async () => {
    apiPatch.mockResolvedValue(refused(409, 'This request was already approved. Refresh the list.'))
    await render(<FellowRequestsView requests={[fellowRequest('r1')]} {...view} />)
    await click(button('Approve'))
    await confirm()
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
    expect(toast).toHaveBeenCalledWith('This request was already approved. Refresh the list.', 'error')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('calls a rejected request declined and shows the reason', async () => {
    const declined = fellowRequest('r1', { status: 'rejected', rejectionReason: 'Portfolio is thin' })
    await render(<FellowRequestsView requests={[declined]} {...view} status="rejected" />)
    expect(one('table').textContent).toContain('Declined')
    expect(one('table').textContent).toContain('Reason: Portfolio is thin')
    expect(one('table').textContent?.toLowerCase()).not.toContain('rejected')
  })
})

describe('portfolios', () => {
  it('asks before it gives the Fellow title', async () => {
    await render(<PortfoliosView portfolios={[portfolio('1')]} isSearching={false} {...view} />)
    await click(button('Make Fellow'))
    expect(apiPost).not.toHaveBeenCalled()
    expect(dialog().textContent).toContain('Make Person 1 a Fellow?')
    expect(dialog().textContent).toContain('email')

    await click(all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!)
    expect(apiPost).toHaveBeenCalledWith('/api/admin/users/1/fellow-status', { isFellow: true })
    expect(toast).toHaveBeenCalledWith('Person 1 is now a Fellow', 'success')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('offers to remove the title from a Fellow', async () => {
    await render(<PortfoliosView portfolios={[portfolio('1', { isFellow: true })]} isSearching={false} {...view} />)
    await click(button('Remove title'))
    await click(all<HTMLButtonElement>('[role="alertdialog"] button').at(-1)!)
    expect(apiPost).toHaveBeenCalledWith('/api/admin/users/1/fellow-status', { isFellow: false })
  })
})
