'use client'

import React from 'react'
import Link from 'next/link'
import { Award } from 'lucide-react'
import { badgeCategoryLabel } from '@/components/admin/achievements/AdminBadgeCard'
import { AdminDrawer } from '@/components/admin/ui/AdminDrawer'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminSectionSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { Fact, FactList, RecordList, RecordRow } from '@/components/admin/users/detail-rows'
import type { AdminBadgeDetail } from '@/lib/admin/achievements-service'
import { formatDate, formatNumber, pluralize } from '@/lib/admin/format'

/** The badge the server has read. It lags behind the address while another one loads. */
export interface OpenBadge {
  key: string | null
  badge: AdminBadgeDetail | null
}

interface BadgeDetailDrawerProps {
  badgeKey: string | null
  opened: OpenBadge
  onClose: () => void
  refresh: () => void
}

export function BadgeDetailDrawer({ badgeKey, opened, onClose, refresh }: BadgeDetailDrawerProps) {
  const isLoaded = opened.key === badgeKey
  const badge = isLoaded ? opened.badge : null

  return (
    <AdminDrawer
      open={badgeKey !== null}
      onOpenChange={(open) => !open && onClose()}
      title={badge?.name ?? 'Badge'}
      description={badge?.description}
      size="md"
    >
      {!isLoaded ? (
        <div role="status" aria-label="Loading the badge">
          <AdminSectionSkeleton />
        </div>
      ) : !badge ? (
        <AdminEmptyState
          icon={Award}
          title="There is no such badge"
          description="It may have been renamed. Pick one from the list."
        />
      ) : (
        <>
          <FactList>
            <Fact label="How to earn it">{badge.criteriaText}</Fact>
            <Fact label="Category">{badgeCategoryLabel(badge.category)}</Fact>
            {!badge.failed && (
              <Fact label="Earned by">
                {badge.awardCount > 0 ? pluralize(badge.awardCount, 'person', 'people') : 'Nobody yet'}
              </Fact>
            )}
          </FactList>

          {badge.failed ? (
            <AdminErrorState title="Who earned this badge could not be loaded" onRetry={refresh} />
          ) : (
            badge.earners.length > 0 && (
              <section aria-labelledby="badge-earners" className="space-y-3 border-t border-admin-border pt-5">
                <h3 id="badge-earners" className="text-sm font-semibold text-admin-fg">
                  {badge.awardCount > badge.earners.length
                    ? `The newest ${badge.earners.length} of ${formatNumber(badge.awardCount)}`
                    : 'Who earned it'}
                </h3>
                <RecordList>
                  {badge.earners.map(({ userId, learnerName, earnedAt }) => (
                    <RecordRow
                      key={userId}
                      title={
                        <Link
                          href={`/admin/users?userId=${encodeURIComponent(userId)}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {learnerName}
                        </Link>
                      }
                    >
                      {formatDate(earnedAt)}
                    </RecordRow>
                  ))}
                </RecordList>
              </section>
            )
          )}
        </>
      )}
    </AdminDrawer>
  )
}
