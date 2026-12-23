import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getAllLessonsQualityMetrics,
  getLearnerLessonFeedback,
  getLessonQualityMetrics,
  recordLessonFeedback,
} from '@/lib/feedback/lesson-feedback-service'
import type { Database } from '@/types/database'
import { CappedDb } from './helpers/capped-db-fake'

/** A failed read used to look like "nobody rated this lesson", and a read stopped at 1,000 rows. */
let db: CappedDb
const client = () => db as unknown as SupabaseClient<Database>

const rating = (n: number, value: number, lesson_id = 'les-1') => ({
  id: `${lesson_id}-${String(n).padStart(5, '0')}`,
  user_id: `u${n}`,
  lesson_id,
  type: 'lesson_rating',
  rating: value,
  tags: [],
  content: '',
  created_at: new Date().toISOString(),
})

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  db = new CappedDb({ user_feedback: [] })
})

it('counts every rating of a lesson, also past 1,000', async () => {
  db.tables.user_feedback = Array.from({ length: 1_500 }, (_, index) => rating(index, index < 1_000 ? 5 : 1))

  expect(await getLessonQualityMetrics(client(), 'les-1')).toMatchObject({ totalFeedback: 1_500, averageClarityScore: 3.7 })
  expect((await getAllLessonsQualityMetrics(client())).get('les-1')).toMatchObject({ totalFeedback: 1_500, flaggedIssuesCount: 500 })
})

it('reads only the lessons it is asked for', async () => {
  db.tables.user_feedback = [rating(1, 4), rating(1, 2, 'les-2'), rating(1, 3, 'les-3')]

  const metrics = await getAllLessonsQualityMetrics(client(), ['les-1', 'les-3'])
  expect([...metrics.keys()].sort()).toEqual(['les-1', 'les-3'])
  expect(db.queriesFor('user_feedback')[0].filters).toContainEqual({ op: 'in', column: 'lesson_id', value: ['les-1', 'les-3'] })
})

describe('a failed read is an error, not an empty answer', () => {
  beforeEach(() => void db.failing.set('user_feedback', { message: 'timeout' }))

  it.each([
    ['the metrics of one lesson', () => getLessonQualityMetrics(client(), 'les-1')],
    ['the metrics of all lessons', () => getAllLessonsQualityMetrics(client())],
    ['the rating of a learner', () => getLearnerLessonFeedback(client(), 'u1', 'les-1')],
    ['saving, when an earlier rating cannot be looked up', () => recordLessonFeedback(client(), 'u1', 'les-1', { rating: 2 })],
  ])('%s', async (_label, read) => {
    await expect(read()).rejects.toThrow()
  })
})
