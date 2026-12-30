'use client'

import React from 'react'
import { Award, FileCheck2, Globe, Lightbulb, MessageSquare, ShieldAlert } from 'lucide-react'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminFilterGroup } from '@/components/admin/ui/AdminFilterGroup'
import { AdminPageShell } from '@/components/admin/ui/AdminPageShell'
import { AdminPagination } from '@/components/admin/ui/AdminPagination'
import { AdminSearchInput } from '@/components/admin/ui/AdminSearchInput'
import { AdminTableRowsSkeleton } from '@/components/admin/ui/AdminSkeleton'
import { AdminTabPanel, AdminTabs } from '@/components/admin/ui/AdminTabs'
import { useUrlParams } from '@/components/admin/ui/use-url-params'
import { CapstonesView } from '@/components/admin/moderation/CapstonesView'
import { FeedbackListView, type AdminFeedbackItem } from '@/components/admin/moderation/FeedbackListView'
import { FeedbackModerationView } from '@/components/admin/moderation/FeedbackModerationView'
import {
  MODERATION_TABS,
  STATUS_OPTIONS,
  shownStatus,
  type ModerationTab,
} from '@/components/admin/moderation/moderation-status'
import { PortfolioKpis } from '@/components/admin/moderation/PortfolioKpis'
import { PortfoliosView } from '@/components/admin/moderation/PortfoliosView'
import { useReviewDrafts } from '@/components/admin/moderation/use-review-drafts'
import { FellowRequestsView } from '@/components/admin/users/FellowRequestsView'
import type { TestimonialItem } from '@/lib/admin/feedback-service'
import type { AdminFellowRequestItem } from '@/lib/admin/fellow-request-service'
import type {
  AdminPortfolioCounts,
  ModerationCapstoneListRow,
  ModerationCapstoneRow,
  ModerationPage,
  ModerationPortfolioRow,
} from '@/lib/admin/moderation-service'

/** The capstone the address asks for. The list rows carry no essay, so it is read on its own. */
export interface OpenCapstone {
  id: string | null
  capstone: ModerationCapstoneRow | null
  failed: boolean
}

/** The open tab and its page of rows. Only that tab is read from the database. */
export type ModerationListData =
  | { tab: 'testimonials'; list: ModerationPage<TestimonialItem> }
  | { tab: 'feedback'; list: ModerationPage<AdminFeedbackItem> }
  | { tab: 'capstones'; list: ModerationPage<ModerationCapstoneListRow>; open: OpenCapstone }
  | {
      tab: 'portfolios'
      list: ModerationPage<ModerationPortfolioRow> & { counts: AdminPortfolioCounts }
      /** Everyone who signed up, to say how many have no public portfolio. Null when unread. */
      totalUsers: number | null
    }
  | { tab: 'fellow-requests'; list: ModerationPage<AdminFellowRequestItem> }

/** How many items wait on each tab, from the counts the sidebar and the dashboard use. */
export type ModerationWaiting = Partial<Record<ModerationTab, number | null>>

const TABS: Record<ModerationTab, { label: string; icon: React.ReactElement; about: string }> = {
  testimonials: {
    label: 'Testimonials',
    icon: <MessageSquare />,
    about: 'Approve keeps a testimonial for later. Publish also shows it on the website.',
  },
  feedback: {
    label: 'Feedback',
    icon: <Lightbulb />,
    about: 'Only admins see this. Open an item to mark it reviewed, planned, resolved or dismissed.',
  },
  capstones: {
    label: 'Capstones',
    icon: <FileCheck2 />,
    about: 'Open one to read it, score it and decide. The one that has waited longest comes first.',
  },
  portfolios: {
    label: 'Portfolios',
    icon: <Globe />,
    about: 'Only people with a public portfolio are listed. A Fellow has the title on their portfolio.',
  },
  'fellow-requests': {
    label: 'Fellow requests',
    icon: <Award />,
    about: 'People who asked for the Fellow title. They are told what you decide.',
  },
}

const isModerationTab = (tab: string | null): tab is ModerationTab =>
  (MODERATION_TABS as readonly (string | null)[]).includes(tab)

export function ModerationWorkspace({ data, waiting }: { data: ModerationListData; waiting: ModerationWaiting }) {
  const { params, isPending, setParams, setFilter, setSearch, setPage, refresh } = useUrlParams()
  const chosenTab = params.get('tab')
  const tab = isModerationTab(chosenTab) ? chosenTab : MODERATION_TABS[0]
  const status = shownStatus(tab, params.get('status'))
  const openCapstoneId = params.get('capstone')
  // Opening a capstone does not change the list, so its rows stay as they are.
  const listIsLoading = isPending && (data.tab !== 'capstones' || data.open.id === openCapstoneId)
  const { list } = data
  const drafts = useReviewDrafts(
    openCapstoneId,
    data.tab === 'capstones' && data.open.id === openCapstoneId ? data.open.capstone : null
  )

  // Each list has its own filters, so a tab starts clean.
  const openTab = (next: ModerationTab) =>
    setParams({ tab: next, status: null, q: null, page: null, capstone: null })

  const view = { status, isLoading: listIsLoading, refresh }

  return (
    <AdminPageShell
      title="Moderation"
      description="Review what learners send in, and decide what becomes public."
      icon={ShieldAlert}
    >
      <AdminTabs
        label="Moderation sections"
        idBase="moderation"
        // Every tab is read from the server, so arrow keys only move the focus.
        activation="manual"
        tabs={MODERATION_TABS.map((id) => ({
          id,
          label: TABS[id].label,
          icon: TABS[id].icon,
          count: waiting[id],
        }))}
        active={tab}
        onChange={(next) =>
          drafts.askBefore(
            () => openTab(next),
            () => next !== tab
          )
        }
      />

      <AdminTabPanel idBase="moderation" id={tab} className="space-y-4">
        {tab !== data.tab ? (
          <div role="status" aria-label={`Loading ${TABS[tab].label.toLowerCase()}`}>
            <AdminTableRowsSkeleton />
          </div>
        ) : (
          <>
            <p className="text-sm text-admin-fg-muted">{TABS[tab].about}</p>
            {data.tab === 'portfolios' && !list.failed && (
              <PortfolioKpis counts={data.list.counts} totalUsers={data.totalUsers} />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <AdminFilterGroup
                label="Status"
                options={STATUS_OPTIONS[tab]}
                value={status}
                onChange={(next) => setFilter({ status: next === STATUS_OPTIONS[tab][0].value ? null : next })}
              />
              {tab === 'portfolios' && (
                <AdminSearchInput
                  value={params.get('q') ?? ''}
                  onValueChange={(q) => setSearch({ q: q.trim() })}
                  placeholder="Name, username, email or bio"
                  aria-label="Search portfolios"
                  className="w-full sm:max-w-sm sm:flex-1"
                />
              )}
            </div>

            {list.failed ? (
              <AdminErrorState
                title={`${TABS[tab].label} could not be loaded`}
                description="Nothing was changed. Try again in a moment."
                onRetry={refresh}
              />
            ) : (
              <>
                {data.tab === 'testimonials' && (
                  <FeedbackModerationView testimonials={data.list.items} page={data.list.page} {...view} />
                )}
                {data.tab === 'feedback' && (
                  <FeedbackListView
                    feedback={data.list.items}
                    page={data.list.page}
                    isPaged={data.list.total > data.list.pageSize}
                    {...view}
                  />
                )}
                {data.tab === 'portfolios' && (
                  <PortfoliosView
                    portfolios={data.list.items}
                    isSearching={params.has('q')}
                    {...view}
                  />
                )}
                {data.tab === 'fellow-requests' && <FellowRequestsView requests={data.list.items} {...view} />}
              </>
            )}

            {data.tab === 'capstones' && (
              <CapstonesView
                capstones={list.failed ? null : data.list.items}
                openId={openCapstoneId}
                open={data.open}
                drafts={drafts}
                onOpen={(id) => setParams({ capstone: id })}
                // The next one takes the place of this one, so Back returns to the list.
                onNext={(id) => setParams({ capstone: id }, 'replace')}
                onClose={() => setParams({ capstone: null })}
                {...view}
              />
            )}

            {list.total > list.pageSize && (
              <AdminPagination
                currentPage={list.page}
                totalPages={Math.ceil(list.total / list.pageSize)}
                onPageChange={setPage}
                pageSize={list.pageSize}
                totalItems={list.total}
                busy={listIsLoading}
              />
            )}
          </>
        )}
      </AdminTabPanel>
      {drafts.question}
    </AdminPageShell>
  )
}
