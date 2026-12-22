'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Zap, Flame, BookOpen, Award, ExternalLink, Loader2, ShieldCheck, UserX } from 'lucide-react'
import { AdminKpiCard } from '@/components/admin/ui/AdminKpiCard'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminAvatar } from '@/components/admin/ui/AdminAvatar'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { UserRoleToggle } from '@/components/admin/users/UserRoleToggle'
import { UserFellowToggle } from '@/components/admin/users/UserFellowToggle'
import { UserPortfolioVerificationToggle } from '@/components/admin/users/UserPortfolioVerificationToggle'
import { DeveloperActionsSection } from '@/components/admin/users/DeveloperActionsSection'
import { UserProofPanel } from '@/components/admin/users/UserProofPanel'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { USER_DETAIL_TABS, UserTabPanels, type UserDetailTabKey } from '@/components/admin/users/UserTabPanels'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { apiPost, apiDelete } from '@/lib/api/client'
import type { AdminUserDetail } from '@/lib/admin/types'
import type { AdminUserProofSummary } from '@/lib/admin/user-proof-service'
import { learnerUrl } from '@/lib/learner-url'
import { formatNumber } from '@/lib/admin/format'

interface UserDetailDrawerProps {
  /** Active user id from the URL (`?userId=`). Null when the drawer is closed. */
  userId: string | null
  /** Server-fetched detail payload. May lag behind `userId` during navigation. */
  user: AdminUserDetail | null
  /** The details could not be read. Without this, a null `user` means there is no such person. */
  loadFailed?: boolean
  /**
   * Server-loaded proof state (Admin R6 / C3), loaded separately from `user`. `null` means the
   * load failed and the panel shows an inline note; `undefined` means it was not provided.
   */
  proof?: AdminUserProofSummary | null
  isOpen: boolean
  onClose: () => void
}

type ConfirmAction = 'reset' | 'delete' | null

function DrawerSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full bg-admin-surface-raised border border-admin-border" />
        <div className="space-y-2 flex-1">
          <div className="h-4 w-40 rounded bg-admin-surface-raised" />
          <div className="h-3 w-56 rounded bg-admin-surface-raised" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-xl bg-admin-surface-raised border border-admin-border" />
        ))}
      </div>
      <div className="h-8 w-full rounded-lg bg-admin-surface-raised" />
      <div className="h-64 rounded-xl bg-admin-surface-raised border border-admin-border" />
    </div>
  )
}

export function UserDetailDrawer({ userId, user, loadFailed = false, proof, isOpen, onClose }: UserDetailDrawerProps) {
  const { toast } = useAdminToast()
  const router = useRouter()
  const [pendingAction, setPendingAction] = useState<ConfirmAction>(null)
  const [busy, setBusy] = useState<ConfirmAction>(null)
  const [activeTab, setActiveTab] = useState<UserDetailTabKey>('overview')
  const [prevUserId, setPrevUserId] = useState(userId)

  // Reset to the Overview tab when inspecting a different user (derived state
  // during render — the recommended pattern for resetting on prop change).
  if (userId !== prevUserId) {
    setPrevUserId(userId)
    setActiveTab('overview')
  }

  const dataReady = Boolean(user && userId && user.id === userId)
  const notFound = Boolean(userId && !user)

  const runAction = async (action: 'reset' | 'delete') => {
    if (!user) return
    setPendingAction(null)
    setBusy(action)
    try {
      const result =
        action === 'delete'
          ? await apiDelete<{ success: boolean; error?: string }>(`/api/admin/users/${user.id}`, {
              body: { confirmEmail: user.email },
            })
          : await apiPost<{ success: boolean; error?: string }>(`/api/admin/users/${user.id}`, {
              action: 'reset_progress',
              confirmEmail: user.email,
            })

      if (result.ok && result.data.success) {
        toast(
          action === 'delete'
            ? `Deleted user account for ${user.email}.`
            : `Reset progress for ${user.email}.`,
          'success'
        )
        onClose()
        // Re-fetch the server-rendered list so the deleted user / reset
        // progress is reflected in the table immediately.
        router.refresh()
      } else {
        const fallback = action === 'delete' ? 'Failed to delete account.' : 'Failed to reset progress.'
        const errorMsg = !result.ok ? result.error.message : (result.data.error || fallback)
        toast(errorMsg, 'error')
      }
    } catch {
      toast(action === 'delete' ? 'Network error deleting account.' : 'Network error resetting progress.', 'error')
    } finally {
      setBusy(null)
    }
  }

  const resendVerification = async () => {
    if (!user) return
    try {
      const result = await apiPost<{ success: boolean; error?: string }>('/api/admin/emails/production-send', {
        targetUserId: user.id,
        templateKey: 'auth.verify_email',
        confirmProductionSend: true,
      })
      if (result.ok && result.data.success) {
        toast(`Verification email resent to ${user.email}.`, 'success')
      } else {
        const errorMsg = !result.ok ? result.error.message : (result.data.error || 'Failed to resend verification email.')
        toast(errorMsg, 'error')
      }
    } catch {
      toast('Network error resending verification email.', 'error')
    }
  }

  const [resetModuleTarget, setResetModuleTarget] = useState<{ slug: string; title: string } | null>(null)

  const handleResetModule = async (moduleSlug: string) => {
    if (!user) return
    setResetModuleTarget(null)
    setBusy('reset')
    try {
      const result = await apiPost<{ success: boolean; error?: string }>(`/api/admin/users/${user.id}`, {
        action: 'reset_module',
        moduleSlug,
        confirmEmail: user.email,
      })
      if (result.ok && result.data.success) {
        toast(`Reset progress for module "${moduleSlug}" for ${user.email}.`, 'success')
        onClose()
        router.refresh()
      } else {
        const errorMsg = !result.ok ? result.error.message : (result.data.error || 'Failed to reset module progress.')
        toast(errorMsg, 'error')
      }
    } catch {
      toast('Network error resetting module progress.', 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <AdminDrawer
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
        title={dataReady ? user!.fullName : 'User details'}
        description={dataReady ? user!.email : 'Loading profile…'}
        size="lg"
      >
        {!dataReady ? (
          loadFailed ? (
            <AdminEmptyState
              icon={UserX}
              title="Could not load this person"
              description="Their details could not be read just now. Close this panel and open it again."
            />
          ) : notFound ? (
            <AdminEmptyState
              icon={UserX}
              title="User not found"
              description="No account matches this user id. It may have been deleted or the link is invalid."
            />
          ) : (
            <DrawerSkeleton />
          )
        ) : (
          <>
            {/* Header: avatar + role + verification */}
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-admin-border">
              <div className="flex items-center gap-3 min-w-0">
                <AdminAvatar name={user!.fullName} size="lg" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-admin-fg truncate">{user!.fullName}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <AdminStatusBadge status={user!.isAdmin ? 'admin' : 'learner'} />
                  </div>
                </div>
              </div>
              <UserRoleToggle
                userId={user!.id}
                initialIsAdmin={user!.isAdmin}
                userEmail={user!.email}
              />
            </div>

            {/* KPI summary */}
            <div className="grid grid-cols-2 gap-3">
              <AdminKpiCard
                title="Level"
                value={user!.kpis.level}
                subtitle={`${formatNumber(user!.kpis.xp)} Total XP`}
                icon={Zap}
                iconColor="text-admin-info"
              />
              <AdminKpiCard
                title="Current Streak"
                value={`${user!.kpis.streakDays}d`}
                subtitle="Consecutive active days"
                icon={Flame}
                iconColor="text-admin-accent"
              />
              <AdminKpiCard
                title="Lessons Completed"
                value={user!.learning.lessonsCompleted}
                subtitle={`of ${user!.learning.lessonsTotal} curriculum lessons`}
                icon={BookOpen}
                iconColor="text-admin-success"
              />
              <AdminKpiCard
                title="Course Progress"
                value={`${user!.kpis.courseProgressPct.toFixed(1)}%`}
                subtitle="Curriculum completion"
                icon={Award}
                iconColor="text-admin-warning"
              />
            </div>

            {/* Product Management Fellow Designation Control */}
            <UserFellowToggle
              userId={user!.id}
              initialIsFellow={Boolean(user!.isFellow)}
              userEmail={user!.email}
            />

            {/* Proof state: portfolio, Fellow, next step, last nudge */}
            {/* A proof for a different user is stale (mid-navigation): hide it rather than show it
                or misreport it as a load failure. */}
            {proof !== undefined && (proof === null || proof.userId === user!.id) && (
              <UserProofPanel proof={proof} />
            )}

            {/* Automatic Portfolio Verification Override Control */}
            <UserPortfolioVerificationToggle
              userId={user!.id}
              initialIsVerified={Boolean(user!.isPortfolioVerified)}
              initialOverride={user!.portfolioVerificationOverride}
              userEmail={user!.email}
            />

            {/* Tabs */}
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as UserDetailTabKey)}>
              <TabsList className="w-full justify-start overflow-x-auto">
                {USER_DETAIL_TABS.map((tab) => {
                  const Icon = tab.icon
                  return (
                    <TabsTrigger key={tab.key} value={tab.key} className="shrink-0">
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </TabsTrigger>
                  )
                })}
              </TabsList>

              {USER_DETAIL_TABS.map((tab) => (
                <TabsContent key={tab.key} value={tab.key} className="pt-4">
                  {activeTab === tab.key && (
                    <UserTabPanels
                      user={user!}
                      activeTab={tab.key}
                      onResetModule={(slug, title) => setResetModuleTarget({ slug, title })}
                    />
                  )}
                </TabsContent>
              ))}
            </Tabs>

            {/* Admin operational controls (Account tab footer) */}
            <div className="p-4 rounded-xl bg-admin-bg/60 border border-admin-border space-y-3">
              <h3 className="text-xs font-medium text-admin-fg-muted flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-admin-accent" />
                Admin Controlled User Management
              </h3>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={resendVerification}
                  disabled={busy !== null}
                  className="px-3 py-1.5 rounded-lg bg-admin-info-soft text-admin-info border border-admin-info/25 font-bold hover:bg-admin-info/20 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Resend Verification Email
                </button>

                <button
                  type="button"
                  onClick={() => setPendingAction('reset')}
                  disabled={busy !== null}
                  className="px-3 py-1.5 rounded-lg bg-admin-warning-soft text-admin-warning border border-admin-warning/25 font-bold hover:bg-admin-warning/20 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Reset User Progress
                </button>

                <button
                  type="button"
                  onClick={() => setPendingAction('delete')}
                  disabled={busy !== null}
                  className="px-3 py-1.5 rounded-lg bg-admin-danger-soft text-admin-danger border border-admin-danger/25 font-bold hover:bg-admin-danger/20 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Delete User Account
                </button>

                {user!.hasPublicPortfolio ? (
                  <a
                    href={learnerUrl(`/p/${user!.username || user!.id}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-admin-success-soft text-admin-success border border-admin-success/25 font-bold hover:bg-admin-success/20 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View Portfolio</span>
                  </a>
                ) : null}
              </div>
              {busy && (
                <p className="flex items-center gap-1.5 text-xs text-admin-fg-muted">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {busy === 'delete' ? 'Deleting account…' : 'Resetting progress…'}
                </p>
              )}
            </div>

            {/* Developer / QA actions: the route refuses them in production (L14). */}
            {process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production' && (
              <div className="pt-2">
                <DeveloperActionsSection
                  targetUserId={user!.id}
                  targetUserEmail={user!.email}
                />
              </div>
            )}
          </>
        )}
      </AdminDrawer>

      {/* Reset module confirmation */}
      <AdminConfirmDialog
        open={resetModuleTarget !== null && dataReady}
        onOpenChange={(open) => {
          if (!open) setResetModuleTarget(null)
        }}
        title="Reset module progress?"
        description={`This will reset lesson progress, quiz attempts, and reflections for "${resetModuleTarget?.title}" for ${user?.email}.`}
        confirmLabel="Reset Module"
        confirmText={user?.email}
        destructive
        onConfirm={() => resetModuleTarget && handleResetModule(resetModuleTarget.slug)}
        onCancel={() => setResetModuleTarget(null)}
      />

      {/* Reset confirmation */}
      <AdminConfirmDialog
        open={pendingAction === 'reset' && dataReady}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null)
        }}
        title="Reset user progress?"
        description={`This will reset all curriculum progress, XP, and streak data for ${user?.email}. This action cannot be undone.`}
        confirmLabel="Reset Progress"
        confirmText={user?.email}
        destructive
        onConfirm={() => runAction('reset')}
        onCancel={() => setPendingAction(null)}
      />

      {/* Delete confirmation */}
      <AdminConfirmDialog
        open={pendingAction === 'delete' && dataReady}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null)
        }}
        title="Delete user account?"
        description={`DANGER: This will permanently remove all account data, progress, and certificates for ${user?.email}.`}
        confirmLabel="Delete Account"
        confirmText={user?.email}
        destructive
        onConfirm={() => runAction('delete')}
        onCancel={() => setPendingAction(null)}
      />
    </>
  )
}