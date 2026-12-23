'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, UserX } from 'lucide-react'
import { AdminAvatar } from '@/components/admin/ui/AdminAvatar'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminSectionSkeleton, AdminSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { AdminTabPanel, AdminTabs } from '@/components/admin/ui/AdminTabs'
import { goalLabel } from '@/components/admin/users/goal-labels'
import { UserAccountTab } from '@/components/admin/users/UserAccountTab'
import { UserAchievementsTab } from '@/components/admin/users/UserAchievementsTab'
import { UserActivityTimeline } from '@/components/admin/users/UserActivityTimeline'
import { UserLearningTab } from '@/components/admin/users/UserLearningTab'
import { UserMessagesTab } from '@/components/admin/users/UserMessagesTab'
import { UserProofPanel } from '@/components/admin/users/UserProofPanel'
import { formatNumber, pluralize } from '@/lib/admin/format'
import type { AdminUserDetail } from '@/lib/admin/types'
import type { AdminUserProofSummary } from '@/lib/admin/user-proof-service'
import { learnerUrl } from '@/lib/learner-url'
import { getLevelTitle } from '@/lib/xp/xp'

/** Who the address points at, as the server read them. */
export interface SelectedUser {
  userId: string | null
  /** `null` when there is no such person, or when `failed`. */
  detail: AdminUserDetail | null
  failed: boolean
  /** `null` when it could not be read. */
  proof: AdminUserProofSummary | null
}

interface UserDetailDrawerProps {
  /** Who was clicked. The server answers for this person a moment later. */
  userId: string | null
  selected: SelectedUser
  onClose: () => void
}

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'learning', label: 'Learning' },
  { id: 'achievements', label: 'Achievements' },
  { id: 'messages', label: 'Messages' },
  { id: 'account', label: 'Account' },
] as const

type TabId = (typeof TABS)[number]['id']

const TAB_ID_BASE = 'user-detail'

/** The service sends this many activity rows at most. */
const ACTIVITY_LIMIT = 25

/** Everything about one person, beside the user list. */
export function UserDetailDrawer({ userId, selected, onClose }: UserDetailDrawerProps) {
  // Keeps the person on screen while the panel slides away.
  const [shownId, setShownId] = React.useState(userId)
  if (userId && userId !== shownId) setShownId(userId)

  const isLoaded = selected.userId === shownId
  const detail = isLoaded ? selected.detail : null

  return (
    <AdminDrawer
      open={userId !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={detail?.fullName ?? 'User details'}
      description={detail?.email}
      size="lg"
    >
      {detail ? (
        <UserDetail key={detail.id} user={detail} proof={selected.proof} onDeleted={onClose} />
      ) : (
        userId && <UserPlaceholder loading={!isLoaded} failed={selected.failed} />
      )}
    </AdminDrawer>
  )
}

function UserPlaceholder({ loading, failed }: { loading: boolean; failed: boolean }) {
  if (loading) {
    return (
      <div role="status" className="space-y-5">
        <span className="sr-only">Loading user…</span>
        <div className="flex items-center gap-3">
          <AdminSkeleton className="size-12 rounded-full" />
          <AdminSkeleton className="h-5 w-40" />
        </div>
        <AdminSkeleton className="h-20 rounded-xl" />
        <AdminSkeleton className="h-9 w-full" />
        <AdminSectionSkeleton />
      </div>
    )
  }
  if (failed) {
    return <AdminErrorState title="This person could not be loaded" description="Nothing was changed. Try again in a moment." />
  }
  return (
    <AdminEmptyState
      icon={UserX}
      title="No such person"
      description="The account may have been deleted, or the link is wrong."
    />
  )
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="bg-admin-surface px-4 py-3">
      <dt className="text-xs text-admin-fg-muted">{label}</dt>
      <dd>
        <span className="block text-lg font-semibold tabular-nums text-admin-fg">{value}</span>
        <span className="block text-xs text-admin-fg-muted">{detail}</span>
      </dd>
    </div>
  )
}

function UserDetail({
  user,
  proof,
  onDeleted,
}: {
  user: AdminUserDetail
  proof: AdminUserProofSummary | null
  onDeleted: () => void
}) {
  const router = useRouter()
  const [tab, setTab] = React.useState<TabId>('overview')
  const { kpis, learning } = user

  const panels: Record<TabId, () => React.ReactNode> = {
    overview: () => (
      <>
        <UserProofPanel proof={proof} />
        {user.goal && (
          <AdminSection title="Goal">
            <p className="text-sm text-admin-fg [overflow-wrap:anywhere]">{goalLabel(user.goal)}</p>
          </AdminSection>
        )}
        <AdminSection title="Recent activity" meta={user.activity.length === ACTIVITY_LIMIT && `Latest ${ACTIVITY_LIMIT}`}>
          <UserActivityTimeline items={user.activity} />
        </AdminSection>
      </>
    ),
    learning: () => <UserLearningTab user={user} onChanged={router.refresh} />,
    achievements: () => <UserAchievementsTab user={user} />,
    messages: () => <UserMessagesTab user={user} />,
    account: () => <UserAccountTab user={user} onChanged={router.refresh} onDeleted={onDeleted} />,
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AdminAvatar name={user.fullName} size="lg" />
          <div className="flex flex-wrap gap-1.5">
            <AdminStatusBadge status={user.isAdmin ? 'admin' : 'learner'} />
            {user.isFellow && <AdminStatusBadge status="approved" label="Fellow" />}
          </div>
        </div>
        {user.hasPublicPortfolio && user.username && (
          <a
            href={learnerUrl(`/p/${user.username}`)}
            target="_blank"
            rel="noopener noreferrer"
            className={adminButtonClass({ size: 'sm' })}
          >
            <ExternalLink aria-hidden="true" className="size-3.5" />
            Portfolio
          </a>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-admin-border bg-admin-border sm:grid-cols-4">
        <Stat label="Level" value={String(kpis.level)} detail={getLevelTitle(kpis.level)} />
        <Stat label="XP" value={formatNumber(kpis.xp)} detail="In total" />
        <Stat
          label="Streak"
          value={kpis.streakDays > 0 ? pluralize(kpis.streakDays, 'day') : 'None'}
          detail={kpis.streakDays > 0 ? 'In a row' : 'Right now'}
        />
        <Stat
          label="Course"
          value={`${kpis.courseProgressPct.toFixed(1)}%`}
          detail={`${learning.lessonsCompleted} of ${learning.lessonsTotal} lessons`}
        />
      </dl>

      <AdminTabs label="User details" tabs={TABS} active={tab} onChange={setTab} idBase={TAB_ID_BASE} />
      <AdminTabPanel idBase={TAB_ID_BASE} id={tab}>
        <div className="space-y-5">{panels[tab]()}</div>
      </AdminTabPanel>
    </>
  )
}
