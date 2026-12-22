/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Track mocks
const mockRevalidateTag = vi.fn()
let mockUsersTable: any[] = []
let mockAuthUsersMap: Record<string, any> = {}
let mockAuthAdminError: Error | null = null
let mockClientThrow = false

const createChain = (table: string) => {
  const chain: any = {
    _userIds: null as any[] | null,
    select: vi.fn((_cols?: string, opts?: any) => {
      if (opts?.count === 'exact' && opts?.head) {
        // count head query
      }
      return chain
    }),
    eq: vi.fn((field: string, val: any) => {
      chain._eqField = field
      chain._eqVal = val
      return chain
    }),
    in: vi.fn((field: string, vals: any[]) => {
      if (field === 'id' || field === 'user_id') {
        chain._userIds = vals
      }
      return chain
    }),
    or: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    lte: vi.fn(() => chain),
    lt: vi.fn(() => chain),
    like: vi.fn(() => chain),
    not: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    range: vi.fn((start: number, end: number) => {
      if (table === 'users') {
        const page = mockUsersTable.slice(start, end + 1)
        return Promise.resolve({
          data: page,
          error: null,
          count: mockUsersTable.length,
        })
      }
      return Promise.resolve({
        data: [],
        error: null,
        count: 0,
      })
    }),
    insert: vi.fn(() => chain),
    update: vi.fn((payload: any) => {
      chain._updatePayload = payload
      return chain
    }),
    single: vi.fn(() => Promise.resolve({ data: null, error: null })),
    maybeSingle: vi.fn(() => {
      if (table === 'users') {
        const u = mockUsersTable.find((row) => row.id === chain._eqVal)
        return Promise.resolve({ data: u || null, error: null })
      }
      return Promise.resolve({ data: null, error: null })
    }),
    then: (resolve: any) => {
      if (table === 'users') {
        let res = mockUsersTable
        if (chain._userIds) {
          res = mockUsersTable.filter((u) => chain._userIds.includes(u.id))
        }
        resolve({ data: res, error: null, count: res.length })
      } else if (table === 'email_queue') {
        resolve({ data: [], error: null, count: 0 })
      } else if (table === 'system_errors') {
        resolve({ data: [], error: null, count: 0 })
      } else if (table === 'user_lesson_progress') {
        resolve({ data: [], error: null, count: 0 })
      } else if (table === 'xp_events') {
        resolve({ data: [], error: null, count: 0 })
      } else if (table === 'capstone_submissions') {
        resolve({ data: [], error: null, count: 0 })
      } else if (table === 'certificates') {
        resolve({ data: [], error: null, count: 0 })
      } else if (table === 'testimonials') {
        resolve({ data: [{ status: 'approved', is_published: true }], error: null })
      } else if (table === 'badges' || table === 'user_badges') {
        resolve({ data: [], error: null, count: 0 })
      } else {
        resolve({ data: [], error: null, count: 0 })
      }
    },
  }
  return chain
}

vi.mock('@/lib/supabase', () => ({
  createServiceRoleClient: vi.fn(() => {
    if (mockClientThrow) {
      throw new Error('Supabase service role client unavailable')
    }
    return {
      from: vi.fn((table: string) => createChain(table)),
      rpc: vi.fn(async () => ({ data: null, error: null })),
      auth: {
        admin: {
          getUserById: vi.fn(async (userId: string) => {
            if (mockAuthAdminError) throw mockAuthAdminError
            const authUser = mockAuthUsersMap[userId]
            if (authUser) {
              return { data: { user: authUser }, error: null }
            }
            return { data: { user: null }, error: { message: 'User not found in Auth' } }
          }),
          listUsers: vi.fn(async () => {
            if (mockAuthAdminError) throw mockAuthAdminError
            return {
              data: { users: Object.values(mockAuthUsersMap) },
              error: null,
            }
          }),
        },
      },
    }
  }),
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(() => ({
    get: vi.fn(),
    set: vi.fn(),
  })),
}))

vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn: any) => fn),
  revalidateTag: (...args: any[]) => mockRevalidateTag(...args),
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/admin/guard', () => ({
  requireAdminUser: vi.fn(async () => ({
    authorized: true,
    userId: 'admin-1',
    email: 'admin@prodily.app',
  })),
  logAdminAction: vi.fn(async () => {}),
}))

describe('Phase 3 — Cache Invalidation, Verification State & Admin Correctness', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUsersTable = []
    mockAuthUsersMap = {}
    mockAuthAdminError = null
    mockClientThrow = false
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://mock.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key'
  })

  describe('Testimonial Cache Invalidation', () => {
    it('calls revalidateTag with single argument "testimonials" on publish', async () => {
      const { FeedbackAdminService } = await import('@/lib/admin/feedback-service')

      const outcome = await FeedbackAdminService.moderateTestimonial(
        'admin-1',
        'admin@prodily.app',
        'test-item-1',
        'publish'
      )

      expect(outcome.status).toBe('ok')
      expect(mockRevalidateTag).toHaveBeenCalledTimes(1)
      expect(mockRevalidateTag).toHaveBeenCalledWith('testimonials')
    })

    it('calls revalidateTag with single argument "testimonials" on unpublish', async () => {
      const { FeedbackAdminService } = await import('@/lib/admin/feedback-service')

      const outcome = await FeedbackAdminService.moderateTestimonial(
        'admin-1',
        'admin@prodily.app',
        'test-item-2',
        'unpublish'
      )

      expect(outcome.status).toBe('ok')
      expect(mockRevalidateTag).toHaveBeenCalledWith('testimonials')
    })

    it('calls revalidateTag with single argument "testimonials" on edit and approve', async () => {
      const { FeedbackAdminService } = await import('@/lib/admin/feedback-service')

      const outcome = await FeedbackAdminService.moderateTestimonial(
        'admin-1',
        'admin@prodily.app',
        'test-item-3',
        'edit',
        'Updated great content!'
      )

      expect(outcome.status).toBe('ok')
      expect(mockRevalidateTag).toHaveBeenCalledWith('testimonials')
    })
  })

  describe('User Email Verification State Resolution', () => {
    it('reports an unconfirmed address in getUserDetailData without a created_at fallback', async () => {
      mockUsersTable = [
        {
          id: 'usr-detail-unconfirmed',
          email: 'unconfirmed@example.com',
          name: 'Unconfirmed Detail User',
          created_at: '2026-08-10T12:00:00Z',
        },
      ]
      mockAuthUsersMap = {
        'usr-detail-unconfirmed': {
          id: 'usr-detail-unconfirmed',
          email: 'unconfirmed@example.com',
          email_confirmed_at: null,
        },
      }

      const { AdminConsoleService } = await import('@/lib/admin/service')
      const detail = await AdminConsoleService.getUserDetailData('usr-detail-unconfirmed')

      expect(detail).not.toBeNull()
      expect(detail?.account.verified).toBe(false)
      expect(detail?.account.emailConfirmedAt).toBeNull()
    })
  })

  describe('Admin Dashboard and System Service Failure Hardening', () => {
    it('handles complete service role failure in getDashboardData without crashing', async () => {
      mockClientThrow = true

      const { DashboardService } = await import('@/lib/admin/dashboard-service')
      const data = await DashboardService.getDashboardData('30d', null, null)

      expect(data).toBeDefined()
      expect(data.kpis.totalUsers).toBe(0)
      expect(data.attention).toEqual([])
      expect(data.series).toEqual([])
    })

    it('handles service role failure in AdminConsoleService.getSystemHealth returning status=down', async () => {
      mockClientThrow = true

      const { AdminConsoleService } = await import('@/lib/admin/service')
      const health = await AdminConsoleService.getSystemHealth()

      expect(health.status).toBe('down')
      expect(health.databaseLatencyMs).toBe(-1)
    })

    it('handles service role failure in AdminConsoleService.getConsoleShellContext by reporting the platform down', async () => {
      mockClientThrow = true

      const { AdminConsoleService } = await import('@/lib/admin/service')
      const shellContext = await AdminConsoleService.getConsoleShellContext()

      expect(shellContext.systemStatus).toBe('down')
      expect(shellContext.attentionTotal).toBe(0)
    })
  })
})
