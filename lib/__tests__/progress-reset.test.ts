/**
 * Resetting a learner's progress. It deletes from six tables without a transaction, so when it
 * stops partway it has to say what is gone and what is not, and running it again must finish it.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getLessonIdsForModule } from '@/lib/curriculum-registry'
import { resetProgress } from '@/lib/settings/settings-service'
import type { Database } from '@/lib/supabase'
import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

const LEARNER = 'learner-1'
const GROWTH = getLessonIdsForModule('growth')
const STRATEGY = getLessonIdsForModule('strategy')

let db: CappedDb
const reset = (moduleSlug?: string) => resetProgress(db as unknown as SupabaseClient<Database>, LEARNER, moduleSlug)

const lessonRow = (lesson_id: string): FakeRow => ({
  user_id: LEARNER,
  lesson_id,
  status: 'completed',
  quiz_score: 100,
  quiz_attempts: 1,
})
const badges = () => db.tables.user_badges.map((row) => row.badge_id)

/** Makes one kind of query on one table fail, and leaves the rest working. */
function failOn(table: string, method: 'select' | 'delete') {
  const from = db.from.bind(db)
  return vi.spyOn(db, 'from').mockImplementation((name: string) => {
    const query = from(name)
    if (name !== table) return query
    const original = query[method].bind(query) as (...args: unknown[]) => typeof query
    const failed = { data: null, error: { message: `${table} timed out` }, count: null }
    Object.assign(query, {
      [method]: (...args: unknown[]) => {
        original(...args)
        return Object.assign(query, { then: (resolve: (value: unknown) => unknown) => Promise.resolve(failed).then(resolve) })
      },
    })
    return query
  })
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const keys = ['first_lesson', 'module_complete', 'curriculum_explorer', 'first_capstone', 'capstones_all', 'streak_7']
  db = new CappedDb({
    user_lesson_progress: [...GROWTH, ...STRATEGY].map(lessonRow),
    quiz_attempts: [],
    user_flashcard_srs: [],
    reflections: ['metrics', 'strategy'].map((slug) => ({ user_id: LEARNER, lesson_id: `capstone-${slug}` })),
    capstone_submissions: ['metrics', 'strategy'].map((module_slug) => ({
      id: `cap-${module_slug}`,
      user_id: LEARNER,
      module_slug,
      status: 'submitted',
    })),
    badges: keys.map((key) => ({ id: `b-${key}`, key })),
    user_badges: keys
      .filter((key) => key !== 'curriculum_explorer' && key !== 'capstones_all')
      .map((key) => ({ user_id: LEARNER, badge_id: `b-${key}` })),
  })
})

// Growth's capstone is stored under the slug `metrics`.
it.each([
  ['growth', 'strategy'],
  ['strategy', 'metrics'],
])('resetting %s removes its own capstone and keeps the one stored as %s', async (moduleSlug, kept) => {
  await reset(moduleSlug)
  expect(db.tables.capstone_submissions.map((row) => row.module_slug)).toEqual([kept])
  expect(db.tables.reflections.map((row) => row.lesson_id)).toEqual([`capstone-${kept}`])
})

it('takes back only the badges that are no longer earned', async () => {
  await reset('growth')
  // Strategy is still complete, with its capstone.
  expect(badges()).toEqual(['b-first_lesson', 'b-module_complete', 'b-first_capstone', 'b-streak_7'])
  await reset('strategy')
  expect(badges()).toEqual(['b-streak_7'])
})

describe('when a step fails', () => {
  const EVERYTHING_ELSE = ['lesson progress', 'quiz attempts', 'flashcards', 'reflections', 'capstones']

  // A failed read used to count as no lessons and no capstones, which took every badge.
  it.each([
    ['user_lesson_progress', 'select'],
    ['capstone_submissions', 'select'],
    ['badges', 'select'],
    ['user_badges', 'delete'],
  ] as const)('keeps every badge and says so when %s %s fails', async (table, method) => {
    const before = badges()
    failOn(table, method)

    await expect(reset('growth')).rejects.toMatchObject({ cleared: EVERYTHING_ELSE, notCleared: ['badges'] })
    expect(badges()).toEqual(before)
  })

  it('does the same for a full reset', async () => {
    failOn('badges', 'select')
    const failure = await reset().catch((error: unknown) => error)
    expect(failure).toMatchObject({ notCleared: ['badges'] })
    expect((failure as { cleared: string[] }).cleared.sort()).toEqual([...EVERYTHING_ELSE].sort())
    expect(badges()).toContain('b-first_lesson')
  })

  it('stops there, lists what is left, and explains it in words', async () => {
    failOn('user_flashcard_srs', 'delete')
    const failure = await reset('growth').catch((error: unknown) => error)
    expect(failure).toMatchObject({
      message: expect.stringContaining('user_flashcard_srs timed out'),
      cleared: ['lesson progress', 'quiz attempts'],
      notCleared: ['flashcards', 'reflections', 'capstones', 'badges'],
    })
    const { explanation } = failure as { explanation: string }
    expect(explanation).toContain('Cleared: lesson progress, quiz attempts.')
    expect(explanation).toContain('Not cleared: flashcards, reflections, capstones, badges.')
    expect(explanation).toContain('safe')
    // Copy for people: nothing from the database in it.
    expect(explanation).not.toContain('timed out')
    expect(db.tables.capstone_submissions).toHaveLength(2)
  })

  it('finishes when it is run again', async () => {
    const broken = failOn('user_badges', 'delete')
    await expect(reset('all')).rejects.toThrow()
    broken.mockRestore()
    await reset('all')
    expect(badges()).toEqual(['b-streak_7'])
  })
})
