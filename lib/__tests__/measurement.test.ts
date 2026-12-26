import { describe, expect, it } from 'vitest'
import { lessonStops, loadLessonStops, loadPageViews, loadWeeklyTotals, summarizePageViews } from '@/lib/admin/measurement'
import { CommsDb, uuid } from './helpers/comms-db-fake'

const NOW = new Date('2026-12-26T06:00:00Z')
const range = { start: new Date('2026-12-24T00:00:00+05:30'), end: NOW, timeZone: 'Asia/Kolkata' }
const view = (view_date: string, path: string, source: string, views: number, landings: number) =>
  ({ view_date, path, source, views, landings })

describe('measurement reads', () => {
  it('says not collected yet for a missing table and throws on any other failure', async () => {
    const db = new CommsDb()
    for (const [table, code] of [['weekly_totals', '42P01'], ['lesson_study', 'PGRST205'], ['page_views', 'PGRST205']]) {
      db.fail(table, 'select', { code, message: 'no table' })
    }
    expect(await loadWeeklyTotals(db as never, 'learning', NOW)).toBe('missing')
    expect(await loadLessonStops(db as never, new Map(), NOW)).toBe('missing')
    expect(await loadPageViews(db as never, range, NOW)).toBe('missing')
    const broken = new CommsDb()
    broken.fail('page_views')
    await expect(loadPageViews(broken as never, range, NOW)).rejects.toThrow('unavailable')
  })

  it('reads the wanted weekly rows and marks the running week', async () => {
    const db = new CommsDb({
      weekly_totals: [
        { week_start: '2026-12-14', name: 'learning', totals: { active: 3 } },
        { week_start: '2026-12-21', name: 'learning', totals: {} },
        { week_start: '2026-12-21', name: 'email:a', totals: {} },
      ],
    })
    const rows = await loadWeeklyTotals(db as never, 'learning', NOW)
    expect(rows).toMatchObject([{ weekStart: '2026-12-21', unfinished: true }, { weekStart: '2026-12-14', unfinished: false }])
  })

  it('takes the furthest stage per learner and puts the most stops first', () => {
    const row = (user: number, lesson_id: string, stage: number) => ({ user_id: uuid(user), lesson_id, stage })
    const stops = lessonStops(
      [row(1, 'done', 1), row(1, 'done', 4), row(1, 'hard', 0), row(2, 'hard', 3), row(2, 'hard', 2)],
      new Map([['hard', 'Hard lesson']])
    )
    expect(stops).toEqual([
      { lessonId: 'hard', title: 'Hard lesson', learners: 2, stopped: 2, stages: [1, 0, 0, 1, 0, 0] },
      { lessonId: 'done', title: 'done', learners: 1, stopped: 0, stages: [0, 0, 0, 0, 1, 0] },
    ])
  })

  it('adds up views by day, group and source, and fills empty days', () => {
    const views = summarizePageViews(
      [
        view('2026-12-24', '/', 'google', 2, 2),
        view('2026-12-24', '/lessons/a', 'prodily', 3, 0),
        view('2026-12-26', '/blog/b', 'google', 1, 1),
      ],
      '2026-12-24', '2026-12-26', '2026-12-26'
    )
    expect(views.total).toMatchObject({ views: 6, landings: 3 })
    expect(views.daily.map((day) => [day.views, day.inProgress])).toEqual([[5, false], [0, false], [1, true]])
    expect(views.pages.map((page) => page.name)).toEqual(['/lessons/a', '/', '/blog/b'])
    expect(views.groups.map((group) => group.views)).toEqual([1, 3, 0, 0, 2, 0])
    expect(views.sources).toEqual([{ name: 'google', views: 3, landings: 3 }])
  })
})
