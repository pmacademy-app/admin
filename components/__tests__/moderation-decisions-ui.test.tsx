/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, deferred, one, render } from './helpers/dom'
import { feedback, fellowRequest, portfolio, testimonial } from './helpers/moderation-fixtures'

// Every decision says what happened, reads the list again after a success, and also when the
// server answers that the row is gone (404) or was decided by someone else (409).

const toast = vi.fn()
const apiPatch = vi.fn()
const apiPost = vi.fn()
const refresh = vi.fn()

vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/components/admin/shell/admin-toast', () => ({ useAdminToast: () => ({ toast }) }))
vi.mock('@/lib/api/client', () => ({
  apiPatch: (...args: unknown[]) => apiPatch(...args),
  apiPost: (...args: unknown[]) => apiPost(...args),
}))

import { FeedbackListView } from '@/components/admin/moderation/FeedbackListView'
import { FeedbackModerationView } from '@/components/admin/moderation/FeedbackModerationView'
import { PortfoliosView } from '@/components/admin/moderation/PortfoliosView'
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
  it('approves and reads the list again', async () => {
    await render(<FellowRequestsView requests={[fellowRequest('r1')]} {...view} />)
    await click(button('Approve'))
    expect(apiPatch).toHaveBeenCalledWith('/api/admin/fellow-requests/r1', { decision: 'approved' })
    expect(toast).toHaveBeenCalledWith('Learner r1 is now a Fellow', 'success')
    expect(refresh).toHaveBeenCalledTimes(1)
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
