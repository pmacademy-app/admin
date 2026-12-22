import React from 'react'
import { redirect } from 'next/navigation'
import {
  ModerationWorkspace,
  type ModerationListData,
  type ModerationWaiting,
} from '@/components/admin/moderation/ModerationWorkspace'
import { MODERATION_TABS, shownStatus, type ModerationTab } from '@/components/admin/moderation/moderation-status'
import { FeedbackAdminService } from '@/lib/admin/feedback-service'
import { FellowRequestAdminService } from '@/lib/admin/fellow-request-service'
import {
  ModerationService,
  moderationLastPagePath,
  normalizeModerationSearchParams,
  type ModerationUrlParams,
} from '@/lib/admin/moderation-service'
import { loadOpsSignals } from '@/lib/admin/ops-signals'
import { AdminConsoleService } from '@/lib/admin/service'

export const revalidate = 0

interface AdminModerationPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** Everyone who signed up, or null when that could not be read. */
async function countUsers(): Promise<number | null> {
  const { total, failed } = await AdminConsoleService.getUsersOverview(1)
  return failed ? null : total
}

/** Reads the open tab only. The address decides which rows: status, search and page. */
async function loadTab(tab: ModerationTab, params: ModerationUrlParams): Promise<ModerationListData> {
  const paging = { status: shownStatus(tab, params.status), page: params.page ?? null }

  switch (tab) {
    case 'testimonials':
      return { tab, list: await FeedbackAdminService.getModerationQueuePage(paging) }
    case 'feedback':
      return { tab, list: await FeedbackAdminService.getPrivateFeedbackPage(paging) }
    case 'capstones': {
      const id = params.capstone || null
      const [list, open] = await Promise.all([
        ModerationService.getCapstonesPage(paging),
        id ? ModerationService.getCapstoneById(id) : { capstone: null, failed: false },
      ])
      return { tab, list, open: { id, ...open } }
    }
    case 'portfolios': {
      const [list, totalUsers] = await Promise.all([
        ModerationService.getPortfoliosPage({ ...paging, q: params.q ?? null }),
        countUsers(),
      ])
      return { tab, list, totalUsers }
    }
    case 'fellow-requests':
      return { tab, list: await FellowRequestAdminService.getQueuePage(paging) }
  }
}

async function loadWaiting(): Promise<ModerationWaiting> {
  const { attention } = await loadOpsSignals()
  return {
    testimonials: attention.pendingTestimonials,
    feedback: attention.newFeedback,
    capstones: attention.pendingCapstones,
    'fellow-requests': attention.fellowRequests,
  }
}

export default async function AdminModerationPage({ searchParams }: AdminModerationPageProps) {
  const params = normalizeModerationSearchParams(await searchParams)
  const tab = MODERATION_TABS.find((id) => id === params.tab) ?? MODERATION_TABS[0]

  const [data, waiting] = await Promise.all([loadTab(tab, params), loadWaiting()])

  // The last row of the last page was just reviewed, or someone typed ?page=99.
  const lastPagePath = moderationLastPagePath(tab, params, data.list)
  if (lastPagePath) redirect(lastPagePath)

  return <ModerationWorkspace data={data} waiting={waiting} />
}
