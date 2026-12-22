import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { getLessonIdsForModule } from '@/lib/curriculum-registry'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { buildLearnerFunnel, loadLearnerMilestones, startedLearnersIn } = await import('@/lib/admin/learner-funnel')

const FOUNDATIONS = getLessonIdsForModule('foundations')
const GROWTH = getLessonIdsForModule('growth')

const user = (id: string): FakeRow => ({ id })
const lesson = (user_id: string, lesson_id: string, completed_at: string | null = '2026-12-01T06:00:00Z', status = 'completed'): FakeRow => ({
  user_id,
  lesson_id,
  completed_at,
  status,
})
const capstone = (id: string, user_id: string | null, status: string): FakeRow => ({ id, user_id, status })
const certificate = (id: string, user_id: string, type = 'full_curriculum', certificate_code = `PRD-${id}`): FakeRow => ({
  id,
  user_id,
  type,
  certificate_code,
})

const seed = (tables: Partial<Record<string, FakeRow[]>>) => {
  db = new CappedDb({
    users: tables.users ?? [],
    user_lesson_progress: tables.user_lesson_progress ?? [],
    capstone_submissions: tables.capstone_submissions ?? [],
    certificates: tables.certificates ?? [],
  })
}

const counts = async () => buildLearnerFunnel(await loadLearnerMilestones()).map((stage) => stage.count)

beforeEach(() => seed({}))

describe('the learner funnel', () => {
  it('has five steps, each a share of the people who signed up', async () => {
    seed({
      users: ['a', 'b', 'c', 'd'].map(user),
      user_lesson_progress: [...FOUNDATIONS.map((id) => lesson('a', id)), lesson('b', FOUNDATIONS[0])],
      capstone_submissions: [capstone('1', 'a', 'submitted')],
      certificates: [certificate('1', 'a')],
    })

    expect(buildLearnerFunnel(await loadLearnerMilestones())).toEqual([
      { key: 'signed_up', label: 'Signed up', count: 4, pctOverall: 100 },
      { key: 'completed_lesson', label: 'Completed a lesson', count: 2, pctOverall: 50 },
      { key: 'finished_module', label: 'Finished a module', count: 1, pctOverall: 25 },
      { key: 'submitted_capstone', label: 'Submitted a capstone', count: 1, pctOverall: 25 },
      { key: 'full_certificate', label: 'Earned the full certificate', count: 1, pctOverall: 25 },
    ])
  })

  it('counts a module other than the first, but only when every lesson in it is done', async () => {
    seed({
      users: [user('a'), user('b')],
      user_lesson_progress: [
        ...GROWTH.map((id) => lesson('a', id)),
        // Ten lessons from two modules do not finish either of them.
        ...FOUNDATIONS.slice(0, 5).map((id) => lesson('b', id)),
        ...GROWTH.slice(0, 5).map((id) => lesson('b', id)),
      ],
    })
    expect((await counts())[2]).toBe(1)
  })

  it('counts people, not rows, and reads past the 1,000-row page', async () => {
    const people = Array.from({ length: 1300 }, (_, i) => `user-${i}`)
    seed({
      users: people.map(user),
      user_lesson_progress: people.flatMap((id) => [lesson(id, FOUNDATIONS[0]), lesson(id, FOUNDATIONS[1])]),
      capstone_submissions: people.slice(0, 1100).flatMap((id, i) => [capstone(`${i}-1`, id, 'reviewed'), capstone(`${i}-2`, id, 'submitted')]),
      certificates: people.slice(0, 3).flatMap((id, i) => [certificate(`${i}-1`, id), certificate(`${i}-2`, id)]),
    })
    expect(await counts()).toEqual([1300, 1300, 0, 1100, 3])
  })

  it('leaves out drafts, rows without a person, module certificates and test certificates', async () => {
    seed({
      users: ['a', 'b', 'c'].map(user),
      user_lesson_progress: [lesson('a', FOUNDATIONS[0], null, 'in_progress')],
      capstone_submissions: [capstone('1', 'a', 'draft'), capstone('2', null, 'submitted'), capstone('3', 'b', 'reviewed')],
      certificates: [certificate('1', 'a', 'module_completion'), certificate('2', 'b', 'full_curriculum', 'TEST-0001'), certificate('3', 'c')],
    })
    expect(await counts()).toEqual([3, 0, 0, 1, 1])
  })

  it('throws when a step could not be read, so nobody sees a made-up zero', async () => {
    for (const table of ['users', 'user_lesson_progress', 'capstone_submissions', 'certificates']) {
      seed({ users: [user('a')] })
      db.failing.set(table, { message: `${table} unavailable` })
      await expect(loadLearnerMilestones()).rejects.toThrow(`${table} unavailable`)
    }
  })

  it('counts who finished every lesson of the course', async () => {
    const everyLesson = ['foundations', 'discovery', 'design', 'execution', 'growth', 'leadership', 'technical', 'strategy', 'capstone'].flatMap(getLessonIdsForModule)
    seed({
      users: [user('a'), user('b')],
      user_lesson_progress: [
        ...everyLesson.map((id) => lesson('a', id)),
        ...everyLesson.slice(1).map((id) => lesson('b', id)),
        // A lesson that is no longer in the course does not stand in for the missing one.
        lesson('b', 'les_retired'),
      ],
    })
    expect((await loadLearnerMilestones()).finishedCourse).toBe(1)
  })
})

describe('started learners', () => {
  it('counts everyone with a completed lesson and compares with the count before the range', async () => {
    seed({
      users: ['a', 'b', 'c'].map(user),
      user_lesson_progress: [
        lesson('a', FOUNDATIONS[0], '2026-11-01T06:00:00Z'),
        // Started before the range, still active in it: not a new starter.
        lesson('a', FOUNDATIONS[1], '2026-12-20T06:00:00Z'),
        lesson('b', FOUNDATIONS[0], '2026-11-02T06:00:00.123456+00:00'),
        lesson('c', FOUNDATIONS[0], '2026-12-20T06:00:00Z'),
      ],
    })
    const range = { start: new Date('2026-12-15T00:00:00Z'), end: new Date('2026-12-21T00:00:00Z') }
    expect(startedLearnersIn(await loadLearnerMilestones(), range)).toEqual({ startedLearners: 3, startedLearnersTrend: 50 })
  })

  it('treats a completed lesson without a date as an earlier start', async () => {
    seed({
      users: [user('a'), user('b')],
      user_lesson_progress: [
        lesson('a', FOUNDATIONS[0], null),
        lesson('a', FOUNDATIONS[1], '2026-12-20T06:00:00Z'),
        lesson('b', FOUNDATIONS[0], '2026-12-20T06:00:00Z'),
      ],
    })
    const range = { start: new Date('2026-12-15T00:00:00Z'), end: new Date('2026-12-21T00:00:00Z') }
    expect(startedLearnersIn(await loadLearnerMilestones(), range)).toEqual({ startedLearners: 2, startedLearnersTrend: 100 })
  })
})
