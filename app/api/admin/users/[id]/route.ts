import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { z } from 'zod'

import { isCanonicalModuleSlug } from '@/lib/academy/module-completion'
import { auditFirst } from '@/lib/admin/comms-route'
import { logAdminAction } from '@/lib/admin/guard'
import { AdminConsoleService } from '@/lib/admin/service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute, type RateLimitRule } from '@/lib/api/with-route'
import { adminErrorMessage } from '@/lib/errors/api-response'
import { invalidateLeaderboardCache } from '@/lib/leaderboard-db'
import { revalidateLearner } from '@/lib/learner-revalidate'
import { logSystemError } from '@/lib/monitoring/logger'
import { capstoneOgCardPaths, portfolioOgCardPaths } from '@/lib/og/revalidate-capstone-cards'
import { publicPortfolioPaths, revalidatePublicPortfolio } from '@/lib/portfolio-revalidate'
import { deleteAccount, ProgressResetError, resetProgress } from '@/lib/settings/settings-service'
import { createServiceRoleClient } from '@/lib/supabase'

/** Deletes and resets share one budget: ten per admin per 15 minutes, refused if the limiter is down. */
const DESTRUCTIVE_LIMIT: RateLimitRule[] = [
  {
    key: ({ actor }) => (actor.kind === 'admin' ? `admin_user_destructive_${actor.userId}` : null),
    limit: 10,
    windowMs: 15 * 60 * 1000,
    failClosed: true,
  },
]

const confirmEmail = z
  .string({ error: 'Type the email address of this account to confirm.' })
  .trim()
  .min(1, 'Type the email address of this account to confirm.')

const deleteBodySchema = z.object({ confirmEmail })

const resetBodySchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('reset_progress'), confirmEmail }),
    z.object({
      action: z.literal('reset_module'),
      // Only a real module: anything else would fall through to a pattern match that can
      // clear every lesson.
      moduleSlug: z
        .string({ error: 'Choose a module to reset.' })
        .refine(isCanonicalModuleSlug, 'There is no module with that name.'),
      confirmEmail,
    }),
  ],
  { error: 'Unknown action.' }
)

/** The person an action is about, once the typed email is known to be theirs. */
async function loadConfirmedTarget(id: string, typedEmail: string) {
  const { data: target, error } = await createServiceRoleClient()
    .from('users')
    .select('id, email, is_admin, username')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`users: ${error.message}`)
  if (!target) throw new RouteError(404, 'NOT_FOUND', 'User not found.')
  if (target.email.trim().toLowerCase() !== typedEmail.toLowerCase()) {
    throw new RouteError(
      400,
      'CONFIRM_EMAIL_MISMATCH',
      'That email does not match this account. Nothing was changed.'
    )
  }
  return target
}

/**
 * Purges what the learner site cached about someone's progress, in one request: their own pages,
 * the public portfolio with its capstone pages, and the share cards. True only when the learner
 * site confirmed it. Without that, deleted capstones can stay public for up to an hour.
 */
async function purgeLearnerProgress(username: string | null): Promise<boolean> {
  const result = await revalidateLearner({
    paths: [
      '/academy',
      '/dashboard',
      '/progress',
      '/capstones',
      ...(username
        ? [...publicPortfolioPaths(username), ...portfolioOgCardPaths(username), ...capstoneOgCardPaths(username)]
        : []),
    ],
  })
  return result === 'sent'
}

export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.users.id.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/users/[id]',
  },
  async ({ params }) => {
    try {
      const { id } = params
      const userDetail = await AdminConsoleService.getUserDetailData(id)

      if (!userDetail) {
        throw new RouteError(404, 'NOT_FOUND', 'User not found')
      }

      return NextResponse.json({ user: userDetail })
    } catch (error: unknown) {
      if (error instanceof RouteError) throw error
      const message = adminErrorMessage(error, 'Failed to fetch user details.')
      throw new RouteError(500, 'USER_DETAIL_FETCH_FAILED', message)
    }
  }
)

export const DELETE = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.users.id.delete',
    domain: 'admin',
    summary: 'Unexpected failure in DELETE /api/admin/users/[id]',
    body: deleteBodySchema,
    rateLimit: DESTRUCTIVE_LIMIT,
  },
  async ({ actor, params, body }) => {
    const admin = requireAdmin(actor)
    try {
      const { id } = params
      const supabase = createServiceRoleClient()

      // 1. Guard against self-deletion
      if (id === admin.userId) {
        throw new RouteError(
          400,
          'SELF_DELETE',
          'Admins cannot delete their own account through the admin panel.'
        )
      }

      const targetUser = await loadConfirmedTarget(id, body.confirmEmail)

      // 2. Admin protection: no administrator account can be deleted through the API, so the
      // last one cannot either. An admin must be demoted before the account can be removed.
      if (targetUser.is_admin === true) {
        throw new RouteError(
          403,
          'FORBIDDEN',
          'Administrators cannot be deleted. Remove their admin access first.'
        )
      }

      await auditFirst(admin, 'admin_user_deleted', 'user', id)({ targetEmail: targetUser.email })

      // 3. Delete the GoTrue auth user first. public.users cascades from auth.users, so a
      // failure here must stop the request before any data is touched (no zombie logins).
      const { error: authDeleteError } = await supabase.auth.admin.deleteUser(id)
      if (authDeleteError) {
        void logSystemError({
          severity: 'error',
          category: 'auth',
          operation: 'admin.users.delete_auth_user',
          message: `Auth user deletion failed for ${id}: ${authDeleteError.message}`,
          userId: id,
          details: { error: authDeleteError.message },
        })
        await logAdminAction(admin.userId, admin.email, 'admin_user_deleted', 'user', id, {
          targetEmail: targetUser.email,
          outcome: 'failed',
        })
        throw new RouteError(500, 'ACCOUNT_DELETE_FAILED', 'Could not delete the account. Nothing was removed.')
      }

      // 4. Leftover cleanup the cascade does not cover (avatar files). The login is already gone,
      // so a cleanup failure is logged, not returned: the orphaned-avatar sweep is the backstop.
      try {
        await deleteAccount(supabase, id)
      } catch (cleanupError) {
        void logSystemError({
          severity: 'error',
          category: 'auth',
          operation: 'admin.users.delete_cleanup',
          message: `Post-deletion cleanup failed for ${id}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
          userId: id,
        })
      }

      revalidatePath('/admin/users')
      // Learner caches live on the learner site (admin split): purge them there.
      // The cached public portfolio and the weekly leaderboard must stop showing the learner.
      await Promise.all([
        revalidateLearner({ paths: ['/academy', '/dashboard'] }),
        revalidatePublicPortfolio(targetUser.username),
        invalidateLeaderboardCache({ expire: 0 }),
      ])

      return NextResponse.json({
        success: true,
        deletedUserId: id,
        authDeleted: true,
      })
    } catch (error: unknown) {
      if (error instanceof RouteError) throw error
      const message = adminErrorMessage(error, 'Failed to delete user account.')
      throw new RouteError(500, 'DELETE_USER_FAILED', message)
    }
  }
)

export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.users.id.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/users/[id]',
    body: resetBodySchema,
    rateLimit: DESTRUCTIVE_LIMIT,
  },
  async ({ actor, params, body }) => {
    const admin = requireAdmin(actor)
    try {
      const { id } = params
      const target = await loadConfirmedTarget(id, body.confirmEmail)

      const [scope, auditAction, details] =
        body.action === 'reset_module'
          ? ([body.moduleSlug, 'admin_reset_module', { moduleSlug: body.moduleSlug }] as const)
          : (['all', 'admin_reset_progress', { scope: 'all' }] as const)

      await auditFirst(admin, auditAction, 'user', id)({ ...details, targetEmail: target.email })
      try {
        await resetProgress(createServiceRoleClient(), id, scope)
      } catch (resetError) {
        const progress =
          resetError instanceof ProgressResetError
            ? { cleared: resetError.cleared, notCleared: resetError.notCleared }
            : {}
        await logAdminAction(admin.userId, admin.email, auditAction, 'user', id, {
          ...details,
          outcome: 'failed',
          ...progress,
        })
        if (!(resetError instanceof ProgressResetError)) throw resetError

        void logSystemError({
          severity: 'error',
          category: 'db',
          operation: 'admin.users.reset_progress',
          message: `Progress reset stopped partway for ${id}: ${resetError.message}`,
          userId: id,
          details: progress,
        })
        revalidatePath('/admin/users')
        if (resetError.cleared.length > 0) await purgeLearnerProgress(target.username)
        throw new RouteError(500, 'RESET_INCOMPLETE', resetError.explanation, progress)
      }

      revalidatePath('/admin/users')
      const learnerCachePurged = await purgeLearnerProgress(target.username)

      return NextResponse.json({ success: true, resetUserId: id, ...details, learnerCachePurged })
    } catch (error: unknown) {
      if (error instanceof RouteError) throw error
      const message = adminErrorMessage(error, 'Could not finish the reset. Some progress may already be cleared, so check and try again.')
      throw new RouteError(500, 'EXECUTE_ADMIN_ACTION_FAILED', message)
    }
  }
)
