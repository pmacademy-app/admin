/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { all, button, cleanup, click, one, press, render } from './helpers/dom'

const nav = vi.hoisted(() => ({ query: '', push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: nav.refresh }),
  useSearchParams: () => new URLSearchParams(nav.query),
  usePathname: () => '/admin/curriculum',
}))
vi.mock('next/link', () => ({ default: (props: React.ComponentProps<'a'>) => <a {...props} /> }))
vi.mock('@/renderer/block-tree-renderer', () => ({
  BlockTreeRenderer: ({ blocks, previewMode }: { blocks: Array<{ type: string }>; previewMode?: boolean }) => (
    <div data-preview={previewMode}>{blocks.map((block) => block.type).join(' ')}</div>
  ),
}))

import { AdminCurriculumWorkspace } from '@/components/admin/curriculum/AdminCurriculumWorkspace'
import { AdminLessonDetailView } from '@/components/admin/curriculum/AdminLessonDetailView'
import { AdminModuleDetailView } from '@/components/admin/curriculum/AdminModuleDetailView'
import { BRAND } from '@/lib/brand'
import type {
  AdminCurriculumOverview,
  AdminLessonDetail,
  AdminLessonOverview,
  AdminModuleDetail,
  AdminModuleOverview,
} from '@/lib/admin/types'

const text = () => document.body.textContent ?? ''

const moduleRow = (slug: string, over: Partial<AdminModuleOverview> = {}): AdminModuleOverview => ({
  slug,
  number: 1,
  name: `Module ${slug}`,
  description: 'About it',
  icon: 'Brain',
  lessonCount: 10,
  learnersStarted: 40,
  avgCompletionPct: 52.5,
  status: 'published',
  ...over,
})

const lessonRow = (id: string, over: Partial<AdminLessonOverview> = {}): AdminLessonOverview => ({
  id,
  slug: id,
  title: `Lesson ${id}`,
  order: 1,
  difficulty: 2,
  estimatedReadingTime: 5,
  estimatedCompletionTime: 10,
  types: ['theory', 'quiz'],
  completions: 20,
  completionPct: 50,
  status: 'published',
  clarityScore: null,
  clarityPct: null,
  feedbackCount: 0,
  flaggedIssuesCount: 0,
  needsReview: false,
  ...over,
})

beforeEach(() => {
  nav.query = ''
  vi.clearAllMocks()
})
afterEach(cleanup)

describe('curriculum page', () => {
  const overview: AdminCurriculumOverview = {
    kpis: { modules: 2, lessons: 20, quizzes: 80, flashcards: 60, capstones: 2 },
    modules: [moduleRow('foundations'), moduleRow('growth', { learnersStarted: 0, avgCompletionPct: 0 })],
    totalLearners: 893,
    totalLessonsCompleted: 5000,
  }

  it('says once what started and average progress mean', async () => {
    await render(<AdminCurriculumWorkspace overview={overview} loadFailed={false} />)
    expect(text()).toContain('893 learners finished 5,000 lessons so far.')
    expect(text().match(/Started means/g)).toHaveLength(1)
    expect(text()).toContain('40 learners started')
  })

  it('shows no progress at all when it could not be read', async () => {
    nav.query = 'activity=started'
    await render(<AdminCurriculumWorkspace overview={overview} loadFailed />)
    expect(text()).toContain('could not be loaded')
    expect(text().match(/Progress unavailable/g)).toHaveLength(2)
    expect(text()).not.toMatch(/learners started|0%|893/)
  })

  it('filters by the address', async () => {
    nav.query = 'activity=none'
    await render(<AdminCurriculumWorkspace overview={overview} loadFailed={false} />)
    expect(all('main a, ul a').map((el) => el.getAttribute('href'))).toEqual(['/admin/curriculum/growth'])
    await click(button('All'))
    expect(nav.push).toHaveBeenCalledWith('/admin/curriculum', { scroll: false })
  })
})

describe('module page', () => {
  const detail: AdminModuleDetail = {
    ...moduleRow('foundations'),
    lessons: [lessonRow('les_1'), lessonRow('les_2', { clarityScore: 3.1, clarityPct: 40, needsReview: true })],
  }

  it('opens the module on the learner site, not on the admin host', async () => {
    await render(<AdminModuleDetailView module={detail} />)
    const link = all<HTMLAnchorElement>('a').find((el) => el.textContent?.includes('learner site'))
    expect(link?.getAttribute('href')).toBe(`${BRAND.siteUrl}/academy#foundations`)
  })

  it('filters to the lessons that are rated low', async () => {
    await render(<AdminModuleDetailView module={detail} />)
    expect(all('tbody tr')).toHaveLength(2)
    expect(all('tbody tr')[1].textContent).toContain('3.1 of 5Rated low')
    await click(button('Rated low (1)'))
    expect(nav.push).toHaveBeenCalledWith('/admin/curriculum?rating=low', { scroll: false })

    nav.query = 'rating=low'
    await render(<AdminModuleDetailView module={detail} />)
    expect(all('tbody tr').map((row) => row.textContent)).toEqual([expect.stringContaining('Lesson les_2')])
  })

  it('does not say a lesson has no ratings when they could not be read', async () => {
    const unread = { ...detail, lessons: detail.lessons.map((l) => ({ ...l, clarityScore: null, needsReview: false })) }
    await render(<AdminModuleDetailView module={unread} ratingsFailed />)
    expect(document.body.textContent).toContain('The ratings could not be loaded')
    expect(document.body.textContent).not.toContain('No ratings')
  })

  it('links each lesson, so it can be opened in a new tab', async () => {
    await render(<AdminModuleDetailView module={detail} />)
    const [first] = detail.lessons
    const link = document.querySelector(`a[href="/admin/curriculum/${detail.slug}/${first.id}"]`)
    expect(link?.textContent).toBe(first.title)
  })

  it('leaves out the learner numbers when they could not be read', async () => {
    await render(<AdminModuleDetailView module={detail} loadFailed />)
    expect(text().match(/Unavailable/g)).toHaveLength(2)
    expect(all('thead th').map((el) => el.textContent)).toEqual(['Lesson', 'Contents', 'Rating'])
  })
})

describe('lesson page', () => {
  const lesson: AdminLessonDetail = {
    id: 'les_1',
    slug: 'les_1',
    title: 'What is it',
    module: 'foundations',
    moduleName: 'Foundations',
    moduleNumber: 1,
    order: 1,
    globalOrder: 1,
    difficulty: 2,
    estimatedReadingTime: 5,
    estimatedCompletionTime: 10,
    prerequisites: [],
    types: ['theory', 'quiz'],
    completions: 0,
    completionPct: 0,
    questionsAnswered: 0,
    quizAvgScore: null,
    status: 'published',
    blocks: [{ type: 'paragraph' }, { type: 'quiz' }, { type: 'callout' }],
    clarityScore: 4.2,
    feedbackCount: 3,
    recentFeedback: [
      { id: 'f1', rating: 2, tags: ['length_would_churn', 'too_technical'], comment: 'Long', createdAt: '2026-12-01T00:00:00Z' },
    ],
  }
  const show = (over: Partial<React.ComponentProps<typeof AdminLessonDetailView>> = {}) =>
    render(<AdminLessonDetailView lesson={lesson} prevLessonUrl={null} nextLessonUrl="/next" totalLessons={90} {...over} />)

  it('does not say there are no ratings when they could not be read', async () => {
    await show({ ratingsFailed: true, lesson: { ...lesson, clarityScore: null } })
    expect(document.body.textContent).toContain('Unavailable')
    expect(document.body.textContent).not.toContain('No ratings yet')
  })

  it('does not call an unread number zero', async () => {
    await show({ loadFailed: true })
    expect(text().match(/Unavailable/g)).toHaveLength(3)
    expect(text()).not.toContain('0 learners')
  })

  it('turns what learners ticked into words', async () => {
    await show()
    expect(text()).toContain('The length would make them stop, Too technical')
    expect(text()).not.toContain('churn')
  })

  it('previews each part of the lesson that exists, without saving answers', async () => {
    await show()
    const tabs = all('[role="tab"]')
    expect(tabs.map((el) => el.textContent)).toEqual(['Theory', 'Quiz'])
    expect(one('[role="tabpanel"]').textContent).toBe('paragraph callout')
    expect(one('[data-preview]').dataset.preview).toBe('true')

    tabs[0].focus()
    await press(tabs[0], 'ArrowRight')
    expect(tabs[1].getAttribute('aria-selected')).toBe('true')
    expect(one('[role="tabpanel"]').textContent).toBe('quiz')
  })
})
