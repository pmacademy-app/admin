import React from 'react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AccountControl, Fact, FactList } from '@/components/admin/users/detail-rows'
import { TestCertificateSection } from '@/components/admin/users/TestCertificateSection'
import { UserDangerButton } from '@/components/admin/users/UserDangerButton'
import { UserFellowToggle } from '@/components/admin/users/UserFellowToggle'
import { UserPortfolioVerificationToggle } from '@/components/admin/users/UserPortfolioVerificationToggle'
import { UserRoleToggle } from '@/components/admin/users/UserRoleToggle'
import { formatDateTime, humanizeKey } from '@/lib/admin/format'
import type { AdminUserDetail } from '@/lib/admin/types'
import { apiDelete, apiPost } from '@/lib/api/client'

interface UserAccountTabProps {
  user: AdminUserDetail
  onChanged: () => void
  onDeleted: () => void
}

export function UserAccountTab({ user, onChanged, onDeleted }: UserAccountTabProps) {
  const { account } = user

  return (
    <>
      <AdminSection title="Account">
        <FactList>
          <Fact label="Email">
            <span className="select-all">{user.email}</span>
          </Fact>
          <Fact label="Username">{user.username ?? 'Not chosen'}</Fact>
          <Fact label="Signed up">{formatDateTime(account.createdAt)}</Fact>
          <Fact label="Last active">{account.lastActiveAt ? formatDateTime(account.lastActiveAt) : 'Never'}</Fact>
          <Fact label="Signs in with">{account.authProvider ? humanizeKey(account.authProvider) : 'Not known'}</Fact>
          <Fact label="Time zone">{account.timezone ?? 'Not set'}</Fact>
          <Fact label="User ID">
            <span className="select-all font-mono font-normal">{user.id}</span>
          </Fact>
        </FactList>
      </AdminSection>

      <AdminSection title="Access and titles" bodyClassName="space-y-0 divide-y divide-admin-border">
        <UserRoleToggle userId={user.id} isAdmin={user.isAdmin} email={user.email} />
        <UserFellowToggle
          userId={user.id}
          isFellow={Boolean(user.isFellow)}
          hasPublicPortfolio={user.hasPublicPortfolio}
          name={user.fullName}
        />
        <UserPortfolioVerificationToggle
          userId={user.id}
          isVerified={Boolean(user.isPortfolioVerified)}
          override={user.portfolioVerificationOverride ?? null}
          name={user.fullName}
        />
      </AdminSection>

      <AdminSection
        title="Danger zone"
        className="border-admin-danger-border"
        bodyClassName="space-y-0 divide-y divide-admin-border"
      >
        <AccountControl
          title="Reset all progress"
          state={null}
          actions={
            <UserDangerButton
              label="Reset progress"
              email={user.email}
              title="Reset all progress?"
              description={`This deletes every lesson, quiz answer, flashcard, reflection and capstone of ${user.fullName}, and the badges that depended on them. XP, level, streak and certificates stay. It cannot be undone.`}
              confirmLabel="Reset progress"
              doneMessage={`Progress was reset for ${user.email}`}
              run={() =>
                apiPost(`/api/admin/users/${user.id}`, { action: 'reset_progress', confirmEmail: user.email })
              }
              onDone={onChanged}
            />
          }
        >
          They start the course again from the first lesson. XP, level, streak and certificates stay.
        </AccountControl>
        <AccountControl
          title="Delete account"
          state={null}
          actions={
            <UserDangerButton
              label="Delete account"
              variant="danger"
              disabled={user.isAdmin}
              email={user.email}
              title="Delete this account?"
              description={`This deletes the sign-in, progress, certificates and public portfolio of ${user.fullName}. It cannot be undone.`}
              confirmLabel="Delete account"
              doneMessage={`${user.email} was deleted`}
              run={() => apiDelete(`/api/admin/users/${user.id}`, { body: { confirmEmail: user.email } })}
              onDone={onDeleted}
            />
          }
        >
          {user.isAdmin
            ? 'Admins cannot be deleted. Remove their admin access first.'
            : 'Removes the person and everything they did.'}
        </AccountControl>
      </AdminSection>

      {process.env.NODE_ENV === 'development' && <TestCertificateSection userId={user.id} email={user.email} />}
    </>
  )
}
