import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { installDataCacheFake } from './helpers/data-cache-fake'

const lessons = ['l1', 'l2'].map((id, i) => ({
  id,
  slug: `slug-${id}`,
  title: `Lesson ${id}`,
  module: 'foundations',
  order: i + 1,
  difficulty: 1,
  estimatedReadingTime: 5,
  estimatedCompletionTime: 10,
  prerequisites: [],
}))
vi.mock('@/lib/lesson-loader', () => ({
  fetchCurriculumData: async () => ({ lessons }),
  fetchCompiledLesson: async (id: string) => ({ id, title: `Lesson ${id}`, blocks: [{ type: 'markdown' }] }),
}))

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { CurriculumService } = await import('@/lib/admin/curriculum-service')
const { ADMIN_CACHE_TAGS, REVALIDATABLE_ADMIN_TAGS } = await import('@/lib/admin/cache-tags')

const completed = (user_id: string, lesson_id: string): FakeRow => ({ user_id, lesson_id, status: 'completed' })
const people = Array.from({ length: 1_500 }, (_, i) => `u${String(i).padStart(4, '0')}`)
let nextId = 0
const answer = (is_correct: boolean): FakeRow => ({ id: `q${String(nextId++).padStart(5, '0')}`, lesson_id: 'l1', is_correct })

beforeEach(() => {
  db = new CappedDb({
    users: people.map((id) => ({ id })),
    user_lesson_progress: people.map((id) => completed(id, 'l1')),
    quiz_attempts: Array.from({ length: 1_600 }, (_, i) => answer(i % 4 !== 0)),
    user_feedback: [],
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('curriculum numbers', () => {
  it('counts each learner once when completions span several reads', async () => {
    const { overview, failed } = await CurriculumService.getCurriculumOverview()
    expect(failed).toBe(false)
    expect(overview.totalLearners).toBe(1_500)
    expect(overview.totalLessonsCompleted).toBe(1_500)
    expect(overview.modules[0]).toMatchObject({ slug: 'foundations', learnersStarted: 1_500, avgCompletionPct: 50 })

    const { module } = await CurriculumService.getModuleDetail('foundations')
    expect(module?.lessons.map((lesson) => lesson.completions)).toEqual([1_500, 0])
  })

  it('counts quiz answers as questions answered, across several reads', async () => {
    const { lesson, failed } = await CurriculumService.getLessonDetail('l1')
    expect(failed).toBe(false)
    expect(lesson?.questionsAnswered).toBe(1_600)
    expect(lesson?.quizAvgScore).toBe(75)
  })

  it('does not keep a failed read, and can be refreshed by an admin', async () => {
    const { entries } = await installDataCacheFake()
    db.failing.set('user_lesson_progress', { message: 'timeout' })
    const broken = await CurriculumService.getCurriculumOverview()
    expect(broken.failed).toBe(true)
    // The static content still renders.
    expect(broken.overview.kpis.lessons).toBe(2)
    expect(entries.size).toBe(0)

    db.failing.clear()
    const healthy = await CurriculumService.getCurriculumOverview()
    expect(healthy.failed).toBe(false)
    expect(healthy.overview.totalLearners).toBe(1_500)
    expect([...entries.values()][0].tags).toEqual([ADMIN_CACHE_TAGS.curriculum])
    expect(REVALIDATABLE_ADMIN_TAGS).toContain(ADMIN_CACHE_TAGS.curriculum)
  })

  it.each(['quiz_attempts', 'user_feedback'])('says a lesson page is incomplete when %s cannot be read', async (table) => {
    db.failing.set(table, { message: 'timeout' })
    expect((await CurriculumService.getLessonDetail('l1')).failed).toBe(true)
  })

  describe('ratings', () => {
    const rating = (n: number, value: number, lesson_id = 'l1'): FakeRow => ({
      id: `r${lesson_id}${String(n).padStart(5, '0')}`,
      lesson_id,
      type: 'lesson_rating',
      rating: value,
      tags: [],
      content: null,
      created_at: '2026-12-01T00:00:00Z',
    })

    it('counts every rating of the module, and reads no other module', async () => {
      db.tables.user_feedback = [
        ...Array.from({ length: 1_500 }, (_, i) => rating(i, i < 1_000 ? 5 : 1)),
        rating(1, 1, 'another-module-1'),
      ]
      const { module, ratingsFailed } = await CurriculumService.getModuleDetail('foundations')
      expect(ratingsFailed).toBe(false)
      expect(module?.lessons[0]).toMatchObject({ clarityScore: 3.7, feedbackCount: 1_500 })
      for (const query of db.queriesFor('user_feedback')) {
        expect(query.filters).toContainEqual({ op: 'in', column: 'lesson_id', value: ['l1', 'l2'] })
      }
    })

    it('says so when they cannot be read, and keeps the numbers that can', async () => {
      db.failing.set('user_feedback', { message: 'timeout' })
      const page = await CurriculumService.getModuleDetail('foundations')
      expect(page).toMatchObject({ failed: false, ratingsFailed: true, module: { learnersStarted: 1_500 } })
      expect(page.module?.lessons[0].clarityScore).toBeNull()

      const lesson = await CurriculumService.getLessonDetail('l1')
      expect(lesson).toMatchObject({ failed: true, ratingsFailed: true, lesson: { clarityScore: null, completions: 1_500 } })
      // Not "0 ratings": the number is not known.
      expect(lesson.lesson?.feedbackCount).toBeUndefined()
    })
  })
})
