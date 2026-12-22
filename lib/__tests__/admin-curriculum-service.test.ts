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
})
