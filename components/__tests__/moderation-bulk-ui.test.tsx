/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, render, wait } from './helpers/dom'
import { choose, pageText } from './helpers/comms'
import { feedback, testimonial } from './helpers/moderation-fixtures'

// Many at once, the next one by itself, and which lesson a feedback is about.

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

import { FeedbackListView } from '@/components/admin/moderation/FeedbackListView'
import { FeedbackModerationView } from '@/components/admin/moderation/FeedbackModerationView'

const view = { status: 'new', isLoading: false, refresh }
const answered = (changed: string[], left: string[] = [], failed: string[] = []) => ({
  ok: true,
  status: 200,
  data: { success: true, changed, left, failed, message: 'Done.' },
})
const boxes = () => all<HTMLInputElement>('table input[type=checkbox]')
const list = [feedback('f1'), feedback('f2'), feedback('f3')]

beforeEach(() => {
  vi.resetAllMocks()
  apiPatch.mockResolvedValue({ ok: true, status: 200, data: { success: true } })
})
afterEach(cleanup)

describe('bulk status for feedback', () => {
  it('sends what each row showed, keeps ticked what was not changed, and reads again', async () => {
    apiPost.mockResolvedValue(answered(['f1', 'f2'], ['f3']))
    await render(<FeedbackListView feedback={list} {...view} />)
    await click(button('Select all 3 on this page'))
    await choose(one<HTMLSelectElement>('select[aria-label="Status for the selected"]'), 'resolved')
    await click(button('Apply to 3 selected'))
    expect(apiPost).toHaveBeenCalledWith('/api/admin/feedback/bulk', {
      action: 'update_status',
      status: 'resolved',
      items: list.map(({ id }) => ({ id, expectedStatus: 'new' })),
    })
    expect(boxes().map((box) => box.checked)).toEqual([false, false, true])
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('forgets the ticks on another page', async () => {
    await render(<FeedbackListView feedback={list} {...view} page={1} />)
    await click(boxes()[0])
    expect(pageText()).toContain('selected')
    await render(<FeedbackListView feedback={list} {...view} page={2} />)
    expect(boxes()[0].checked).toBe(false)
  })

  it('does not open the row that is ticked', async () => {
    await render(<FeedbackListView feedback={list} {...view} />)
    await click(boxes()[1])
    expect(all('[role=dialog]')).toHaveLength(0)
  })
})

describe('the next feedback', () => {
  const open = (id: string) => click(one(`[aria-label="Open feedback from Author ${id}"]`))
  const dialogText = () => one('[role=dialog]').textContent

  it('opens the one below, then wraps, and moves the focus to it', async () => {
    await render(<FeedbackListView feedback={list} {...view} />)
    await open('f2')
    await click(button('Resolved'))
    await wait()
    expect(dialogText()).toContain('What Author f3 wrote')
    expect(document.activeElement?.textContent).toBe('What Author f3 wrote')
    // f2 is still listed as new until the list is read again.
    await click(button('Resolved'))
    await wait()
    expect(dialogText()).toContain('What Author f1 wrote')
    await click(button('Resolved'))
    await wait()
    expect(all('[role=dialog]')).toHaveLength(0)
    expect(toast).toHaveBeenLastCalledWith('Marked as resolved. That was the last one.', 'success')
  })

  it('under another filter takes the next of that list', async () => {
    const planned = [feedback('f1', { status: 'planned' }), feedback('f2', { status: 'planned' })]
    await render(<FeedbackListView feedback={planned} {...view} status="planned" />)
    await open('f1')
    await click(button('Resolved'))
    await wait()
    expect(dialogText()).toContain('What Author f2 wrote')
  })
})

describe('a list without work', () => {
  it('keeps a finished one open when it is reopened', async () => {
    const done = [feedback('f1', { status: 'resolved' }), feedback('f2', { status: 'resolved' })]
    await render(<FeedbackListView feedback={done} {...view} status="resolved" />)
    await click(one('[aria-label="Open feedback from Author f1"]'))
    await click(button('Planned'))
    await wait()
    expect(one('[role=dialog]').textContent).toContain('What Author f1 wrote')
    expect(toast).toHaveBeenLastCalledWith('Marked as planned', 'success')
  })

  it('keeps the keyboard when the bulk change empties it', async () => {
    apiPost.mockResolvedValue(answered(['f1']))
    await render(<FeedbackListView feedback={[feedback('f1')]} {...view} />)
    await click(button('Select all 1 on this page'))
    ;(document.activeElement as HTMLElement | null)?.blur()
    await render(<FeedbackListView feedback={[]} {...view} />)
    expect(document.activeElement?.textContent).toBe('Nothing left to select.')
  })
})

describe('the lesson of a feedback', () => {
  const lesson = { id: 'les_1', title: 'What is PM?', moduleName: 'Foundations', path: '/academy/foundations/what-is-pm' }

  it('links the lesson, names the tags and says when there is no comment', async () => {
    const rated = feedback('f1', { content: '', rating: 4, lesson, tags: ['too_long', 'new_tag'] })
    await render(<FeedbackListView feedback={[rated]} {...view} />)
    const link = one<HTMLAnchorElement>('table a[target=_blank]')
    expect(link.getAttribute('href')).toMatch(/^https:\/\/[^/]+\/academy\/foundations\/what-is-pm$/)
    const row = one('table tbody tr').textContent
    expect(row).toContain('Lesson: What is PM?')
    expect(row).toContain('Foundations')
    expect(row).toContain('Too long, New tag')
    expect(row).toContain('Rating only, no comment')
  })

  it('shows the id of a removed lesson, and the page when there is no lesson', async () => {
    const gone = feedback('f1', { lesson: { id: 'les_gone', title: null, moduleName: null, path: null } })
    const paged = feedback('f2', { pagePath: '/reviews' })
    await render(<FeedbackListView feedback={[gone, paged]} {...view} />)
    expect(pageText()).toContain('Lesson: les_gone')
    expect(one('table a[target=_blank]').textContent).toBe('/reviews')
  })
})

describe('testimonials', () => {
  const site = testimonial('t2', { status: 'approved', isPublished: true })

  it('offers only rejecting for many at once, and only for those that wait', async () => {
    apiPost.mockResolvedValue(answered(['t1', 't4']))
    const approved = testimonial('t3', { status: 'approved' })
    const items = [testimonial('t1'), site, approved, testimonial('t4')]
    await render(<FeedbackModerationView testimonials={items} {...view} status="all" />)
    await click(button('Select all 2 waiting on this page'))
    expect(all('button').filter((el) => el.textContent?.includes('selected')).map((el) => el.textContent)).toEqual([
      'Reject 2 selected',
    ])
    await click(button('Reject 2 selected'))
    expect(apiPost).toHaveBeenCalledWith('/api/admin/feedback/bulk', {
      action: 'reject',
      items: [
        { id: 't1', expectedStatus: 'pending', expectedIsPublished: false },
        { id: 't4', expectedStatus: 'pending', expectedIsPublished: false },
      ],
    })
  })

  it('puts the focus on the next row when the decided one leaves', async () => {
    const items = [testimonial('t1'), testimonial('t2')]
    await render(<FeedbackModerationView testimonials={items} {...view} status="pending" />)
    const approve = all<HTMLButtonElement>('[data-row="t1"] button')[1]
    approve.focus()
    await click(approve)
    await wait()
    await render(<FeedbackModerationView testimonials={[items[1]]} {...view} status="pending" />)
    expect(document.activeElement?.closest('[data-row]')?.getAttribute('data-row')).toBe('t2')
  })
})
