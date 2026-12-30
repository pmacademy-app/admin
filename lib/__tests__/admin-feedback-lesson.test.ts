import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

/** Each feedback says which lesson it is about. `page_url` is what a browser sent, so it is not trusted. */

const { state, fetchCurriculumData } = vi.hoisted(() => ({
  state: { db: null as unknown as CappedDb },
  fetchCurriculumData: vi.fn(async () => ({
    lessons: [{ id: 'les_abc', title: 'What is PM?', module: 'foundations' }],
  })),
}))

vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => state.db }))
vi.mock('@/lib/lesson-loader', () => ({ fetchCurriculumData }))
vi.mock('@/lib/admin/guard', () => ({ logAdminAction: vi.fn() }))

import { FeedbackAdminService } from '@/lib/admin/feedback-service'

const row = (id: string, over: FakeRow): FakeRow => ({
  id,
  user_id: null,
  category: 'general',
  source_event: 'lesson_feedback',
  content: '',
  rating: 4,
  status: 'new',
  created_at: `2026-12-0${id}T00:00:00Z`,
  lesson_id: null,
  tags: null,
  page_url: null,
  ...over,
})

const read = async (...rows: FakeRow[]) => {
  state.db = new CappedDb({ user_feedback: rows })
  const { items } = await FeedbackAdminService.getPrivateFeedbackPage()
  return Object.fromEntries(items.map((item) => [item.id, item]))
}

beforeEach(() => fetchCurriculumData.mockClear())

describe('the lesson of private feedback', () => {
  it('comes from the lesson id, or else from the lesson page it was sent from, with one read', async () => {
    const items = await read(
      row('1', { lesson_id: 'les_abc', tags: ['too_long'] }),
      row('2', { page_url: '/academy/foundations/les_abc?x=1' }),
      row('3', { lesson_id: 'les_gone' })
    )
    const known = { id: 'les_abc', title: 'What is PM?', moduleName: expect.any(String) }
    expect(items['1']).toMatchObject({ lesson: known, tags: ['too_long'] })
    expect(items['1'].lesson?.path).toMatch(/^\/academy\/foundations\//)
    expect(items['2'].lesson).toMatchObject(known)
    expect(items['3'].lesson).toEqual({ id: 'les_gone', title: null, moduleName: null, path: null })
    expect(fetchCurriculumData).toHaveBeenCalledTimes(1)
  })

  it.each(['https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
    'does not use %s',
    async (url) => {
      const items = await read(row('1', { page_url: url }))
      expect(items['1']).toMatchObject({ lesson: null, pagePath: null })
    }
  )
})
