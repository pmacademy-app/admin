import { expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { fetchGrowthData } = await import('@/lib/admin/analytics-service')
const { ModerationService } = await import('@/lib/admin/moderation-service')

const person = (id: string, is_portfolio_public: boolean): FakeRow => ({
  id,
  name: `Person ${id}`,
  username: id,
  email: `${id}@example.test`,
  avatar_url: null,
  bio: null,
  is_fellow: false,
  is_portfolio_public,
  created_at: '2026-11-01T06:00:00Z',
})
const people = [person('ann', true), person('ben', true), person('cat', false)]

const capstone = (id: string, user_id: string, status: string, is_public: boolean): FakeRow => {
  const owner = people.find((candidate) => candidate.id === user_id)!
  return {
    id,
    user_id,
    status,
    is_public,
    // What the database reads through the owner of the capstone.
    'users.is_portfolio_public': owner.is_portfolio_public,
    'users.username': owner.username,
  }
}

it('counts the same public capstones in analytics as on the portfolios page', async () => {
  db = new CappedDb({
    users: people,
    capstone_submissions: [
      capstone('1', 'ann', 'submitted', true),
      capstone('2', 'ann', 'reviewed', true),
      capstone('3', 'ben', 'submitted', true),
      capstone('4', 'ben', 'reviewed', false),
      capstone('5', 'ben', 'draft', true),
      capstone('6', 'cat', 'reviewed', true),
    ],
    in_app_notifications: [],
    referrals: [],
    fellow_requests: [],
  })

  const growth = await fetchGrowthData(db as never, '2026-12-01T00:00:00Z', '2026-12-23T00:00:00Z')
  const portfolios = await ModerationService.getPortfoliosPage({ status: 'all' })

  expect(growth.failed).toBeUndefined()
  expect(portfolios.items.map((row) => [row.userId, row.capstoneCount]).sort()).toEqual([
    ['ann', 2],
    ['ben', 1],
  ])
  expect(growth.publicCapstonePages).toBe(3)
})
