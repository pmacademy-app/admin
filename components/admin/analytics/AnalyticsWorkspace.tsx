'use client'

import React, { useOptimistic } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { Award, BookOpen, Download, Eye, LayoutDashboard, MousePointerClick, Route, TrendingUp, Users, Zap } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminRangeSelector } from '@/components/admin/ui/AdminRangeSelector'
import { AdminLinkTabs } from '@/components/admin/ui/AdminTabs'
import { AnalyticsClicksTab } from '@/components/admin/analytics/AnalyticsClicksTab'
import { AnalyticsJourneyTab } from '@/components/admin/analytics/AnalyticsJourneyTab'
import { AnalyticsPageViewsTab } from '@/components/admin/analytics/AnalyticsPageViewsTab'
import { AnalyticsGrowthTab } from '@/components/admin/analytics/AnalyticsGrowthTab'
import { AnalyticsLearnersTab } from '@/components/admin/analytics/AnalyticsLearnersTab'
import { AnalyticsLearningTab } from '@/components/admin/analytics/AnalyticsLearningTab'
import { AnalyticsOverviewTab } from '@/components/admin/analytics/AnalyticsOverviewTab'
import { downloadCsvText, keyNumbersCsv } from '@/components/admin/analytics/key-numbers-csv'
import { nothingLoaded, tabContext } from '@/components/admin/analytics/tab-data'
import {
  AnalyticsEngagementTabLazy as AnalyticsEngagementTab,
  AnalyticsOutcomesTabLazy as AnalyticsOutcomesTab,
} from '@/components/admin/ui/charts-lazy'
import type { AdminAnalyticsTab, AdminAnalyticsWorkspaceData } from '@/lib/admin/types'
import { cn } from '@/lib/utils'

const TABS: Array<{ id: AdminAnalyticsTab; label: string; icon: React.ReactElement }> = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard /> },
  { id: 'page-views', label: 'Page views', icon: <Eye /> },
  { id: 'journey', label: 'Journey', icon: <Route /> },
  { id: 'clicks', label: 'Clicks', icon: <MousePointerClick /> },
  { id: 'learners', label: 'Learners', icon: <Users /> },
  { id: 'learning', label: 'Learning', icon: <BookOpen /> },
  { id: 'engagement', label: 'XP and habits', icon: <Zap /> },
  { id: 'outcomes', label: 'Outcomes', icon: <Award /> },
  { id: 'growth', label: 'Growth', icon: <TrendingUp /> },
]

function downloadKeyNumbers(data: AdminAnalyticsWorkspaceData) {
  const { name, content } = keyNumbersCsv(data)
  downloadCsvText(name, content)
}

/** These read their own tables, can show all time, and have their own downloads. */
const TRAFFIC_TABS: ReadonlySet<AdminAnalyticsTab> = new Set(['page-views', 'journey', 'clicks'])

function TabContent({ tab, data }: { tab: AdminAnalyticsTab; data: AdminAnalyticsWorkspaceData }) {
  const context = tabContext(data)
  switch (tab) {
    case 'page-views':
      return <AnalyticsPageViewsTab traffic={data.traffic} />
    case 'journey':
      return <AnalyticsJourneyTab traffic={data.traffic} />
    case 'clicks':
      return <AnalyticsClicksTab traffic={data.traffic} />
    case 'overview':
      return <AnalyticsOverviewTab data={data.overview} {...context} />
    case 'learners':
      return <AnalyticsLearnersTab data={data.learners} {...context} />
    case 'learning':
      return <AnalyticsLearningTab data={data.learning} {...context} />
    case 'engagement':
      return <AnalyticsEngagementTab data={data.engagement} {...context} />
    case 'outcomes':
      return <AnalyticsOutcomesTab data={data.outcomes} {...context} />
    case 'growth':
      return <AnalyticsGrowthTab data={data.growth} {...context} />
  }
}

export function AnalyticsWorkspace({ data }: { data: AdminAnalyticsWorkspaceData }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  // A tab is a server load and can take a while. Until it arrives the old tab stays, dimmed.
  const [isLoading, setIsLoading] = useOptimistic(false)
  const current = TABS.find((tab) => tab.id === searchParams.get('tab'))?.id ?? data.tab

  const tabs = TABS.map((tab) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('tab', tab.id)
    if (!TRAFFIC_TABS.has(tab.id) && params.get('range') === 'all') params.delete('range')
    return { ...tab, href: `${pathname}?${params}` }
  })

  // These tabs load nothing for the others, so until the next one arrives the loaded one stays.
  const shown = data.traffic || TRAFFIC_TABS.has(current) ? data.tab : current

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Analytics"
        description="How many people learn, how far they get and what they achieve."
        icon={TrendingUp}
        actions={
          <>
            <AdminRangeSelector allTime={TRAFFIC_TABS.has(current)} />
            {!nothingLoaded(data) && !TRAFFIC_TABS.has(shown) && (
              <AdminButton icon={Download} onClick={() => downloadKeyNumbers(data)}>
                {/* On a phone the range needs the row, so only the icon shows. */}
                <span className="max-sm:sr-only">Export key numbers</span>
              </AdminButton>
            )}
          </>
        }
      />
      <AdminLinkTabs label="Analytics sections" tabs={tabs} active={current} onSelect={() => setIsLoading(true)} />

      <div aria-busy={isLoading} className={cn('space-y-6 transition-opacity', isLoading && 'opacity-60')}>
        {nothingLoaded(data) ? (
          <AdminErrorState
            title="The numbers could not be loaded"
            description="Nothing is lost. Try again in a minute."
          />
        ) : (
          <>
            {data.failed && <AdminLoadWarning message="Some numbers could not be loaded. They are marked as unavailable." />}
            <TabContent tab={shown} data={data} />
          </>
        )}
      </div>
    </div>
  )
}
