import { describe, expect, it } from 'vitest'
import { loadSignupSources } from '@/lib/admin/signup-sources'
import { CommsDb } from './helpers/comms-db-fake'

const user = (id: number, signup_source: string | null, created_at = '2026-12-10T00:00:00Z') => ({
  id: `u${String(id).padStart(3, '0')}`,
  signup_source,
  created_at,
})
const done = (user_id: string, lesson_id: string, status = 'completed') => ({ user_id, lesson_id, status })
const load = (db: CommsDb) => loadSignupSources(db, '2026-12-01T00:00:00Z', '2026-12-25T00:00:00Z')

describe('signup sources', () => {
  it('groups spellings, counts each finisher once and puts missing under Unknown', async () => {
    const db = new CommsDb({
      users: [user(1, 'linkedin'), user(2, 'lnkd.in'), user(3, null), user(4, 'google', '2026-11-01T00:00:00Z')],
      user_lesson_progress: [done('u001', 'a'), done('u001', 'b'), done('u002', 'a', 'in_progress')],
    })
    expect(await load(db)).toEqual([
      { source: 'LinkedIn', signups: 2, finished: 1 },
      { source: 'Unknown', signups: 1, finished: 0 },
    ])
  })

  it('keeps the ten biggest and adds the rest up as Other', async () => {
    const users = Array.from({ length: 12 }, (_, i) => user(i, `site${String(i).padStart(2, '0')}`))
    const rows = await load(new CommsDb({ users }))
    expect(rows).toHaveLength(11)
    expect(rows!.at(-1)).toEqual({ source: 'Other', signups: 2, finished: 0 })
  })

  it('says unreadable instead of zero', async () => {
    const db = new CommsDb({ users: [user(1, 'x')] })
    db.fail('user_lesson_progress')
    expect(await load(db)).toBeNull()
  })
})
