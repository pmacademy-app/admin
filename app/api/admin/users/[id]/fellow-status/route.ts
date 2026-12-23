import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'

import { revalidateAdminShell } from '@/lib/admin/cache-tags'
import { FellowRequestAdminService } from '@/lib/admin/fellow-request-service'
import { logAdminAction } from '@/lib/admin/guard'
import { AdminConsoleService } from '@/lib/admin/service'
import { requireAdmin } from '@/lib/api/actor'
import { RouteError, withRoute } from '@/lib/api/with-route'
import { adminErrorMessage } from '@/lib/errors/api-response'

/**
 * Gives the title through the person's own waiting request, if there is one. That path records
 * the decision and announces it. False when nothing was waiting; throws when it was not done.
 */
async function grantThroughRequest(admin: { userId: string; email: string }, id: string): Promise<boolean> {
  const outcome = await FellowRequestAdminService.approveWaitingRequest(admin.userId, admin.email, id)
  switch (outcome?.status) {
    case undefined:
      return false
    case 'ok':
      return true
    case 'portfolio_private':
      throw new RouteError(
        400,
        'PORTFOLIO_PRIVATE',
        'Cannot verify a private portfolio. The user portfolio must be public.'
      )
    case 'not_recorded':
      throw new RouteError(
        503,
        'AUDIT_FAILED',
        'This was not done, because it could not be recorded in the audit log. Try again in a minute.'
      )
    case 'conflict':
    case 'not_found':
      throw new RouteError(
        409,
        'CONFLICT',
        'Someone else just decided the Fellow request of this person. Refresh the page, then try again.'
      )
    case 'failed':
      throw new RouteError(500, 'FELLOW_STATUS_FAILED', 'The Fellow title could not be given. Try again.')
  }
}

export const POST = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.users.id.fellow_status.post',
    domain: 'admin',
    summary: 'Unexpected failure in POST /api/admin/users/[id]/fellow-status',
  },
  async ({ request, actor, params }) => {
    const admin = requireAdmin(actor)
    try {
      const { id } = params
      if (!id) {
        return NextResponse.json({ error: 'Target user ID is required' }, { status: 400 })
      }

      const body = await request.json()
      const isFellow = typeof body.isFellow === 'boolean'
        ? body.isFellow
        : typeof body.makeFellow === 'boolean'
        ? body.makeFellow
        : null

      if (isFellow === null) {
        return NextResponse.json({ error: 'Missing or invalid isFellow boolean parameter' }, { status: 400 })
      }

      if (isFellow && (await grantThroughRequest(admin, id))) {
        // One request fewer is waiting, and the menu shows that number.
        revalidateAdminShell()
      } else {
        const success = await AdminConsoleService.toggleUserFellowStatus(id, isFellow)
        if (!success) {
          return NextResponse.json({ error: 'Failed to update user fellow status' }, { status: 500 })
        }

        await logAdminAction(
          admin.userId,
          admin.email,
          isFellow ? 'grant_fellow_status' : 'revoke_fellow_status',
          'user',
          id,
          { isFellow }
        )
      }

      revalidatePath('/admin/users')
      revalidatePath('/admin/moderation')
      revalidatePath('/admin/portfolios')
      revalidatePath('/admin')

      return NextResponse.json({ success: true, targetUserId: id, isFellow })
    } catch (error: unknown) {
      if (error instanceof RouteError) throw error
      const message = adminErrorMessage(error, 'Failed to update fellow status')
      const isClientError = error instanceof Error && error.message.includes('Cannot verify a private portfolio')
      return NextResponse.json({ error: message }, { status: isClientError ? 400 : 500 })
    }
  }
)

/** The console calls this with either verb; both are the same operation. */
export const PATCH = POST
