import { Suspense } from 'react'
import { Mail } from 'lucide-react'
import { AdminAnnouncementsView } from '@/components/admin/communications/AdminAnnouncementsView'
import { AdminBroadcastsView } from '@/components/admin/communications/AdminBroadcastsView'
import { AdminCommunicationsOverview } from '@/components/admin/communications/AdminCommunicationsOverview'
import { AdminContactInbox } from '@/components/admin/communications/AdminContactInbox'
import { AdminEmailAutomationsView } from '@/components/admin/communications/AdminEmailAutomationsView'
import { AdminInAppNotificationView } from '@/components/admin/communications/AdminInAppNotificationView'
import { AdminQueueView } from '@/components/admin/communications/AdminQueueView'
import { AdminTemplateList } from '@/components/admin/communications/AdminTemplateList'
import { inPlainWords } from '@/components/admin/communications/automation-copy'
import { toContactMessage } from '@/components/admin/communications/contact-message'
import { NoteEventLog } from '@/components/admin/communications/NoteEventLog'
import { filterTemplates, toTemplateFilter } from '@/components/admin/communications/template-filter'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import {
  AdminFormSkeleton,
  AdminKpiRowSkeleton,
  AdminSectionSkeleton,
  AdminTableRowsSkeleton,
  AdminToolbarSkeleton,
} from '@/components/admin/ui/AdminSkeleton'
import { AdminLinkTabs } from '@/components/admin/ui/AdminTabs'
import { AdminEmailDashboardLazy } from '@/components/admin/ui/charts-lazy'
import { AnnouncementsService } from '@/lib/admin/announcements-service'
import { BroadcastService } from '@/lib/admin/broadcast-service'
import { CommunicationsService } from '@/lib/admin/communications-service'
import { loadEmailBudget } from '@/lib/admin/email-budget'
import { InAppManagerService } from '@/lib/admin/in-app-manager-service'
import { buildAttentionItems, loadOpsSignals } from '@/lib/admin/ops-signals'
import { EmailAutomationsService } from '@/lib/notifications/automations/service'
import { loadAutomationActivity } from './automation-activity'
import { describeSending } from './sending-state'
import { TABS, toTabId, type TabId } from './tabs'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/communications')

const PAGE_SIZE = 25
const CONTACT_LIMIT = 100

interface TabParams {
  status: string
  search: string
  page: number
}

/** `null` when a read fails, so the section that needs it can say so while the others still show. */
async function read<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (error) {
    console.error(`[communications] Could not load ${what}:`, error)
    return null
  }
}

async function OverviewTab() {
  const [signals, isPaused, metrics, overview, budget] = await Promise.all([
    loadOpsSignals(),
    read('the email pause', () => EmailAutomationsService.isGlobalPauseActive()),
    read('the queue numbers', () => CommunicationsService.getQueueMetrics()),
    read('the latest activity', () => CommunicationsService.getCommunicationsOverview()),
    read('the email allowance', () => loadEmailBudget(14)),
  ])
  return (
    <AdminCommunicationsOverview
      sending={describeSending(signals, isPaused)}
      attention={buildAttentionItems(signals, ['failedEmails', 'contactMessages', 'pendingTestimonials', 'newFeedback'])}
      isPartial={signals.partial}
      metrics={metrics}
      newMessages={signals.attention.contactMessages}
      activity={overview && overview.recentActivity}
      budget={budget}
    />
  )
}

const loadTemplates = () =>
  read('the email templates', async () => (await CommunicationsService.getTemplateList()).map(inPlainWords))

async function BroadcastsTab({ page }: TabParams) {
  const [list, templates] = await Promise.all([
    read('the broadcasts', () => BroadcastService.listBroadcasts(page, PAGE_SIZE)),
    loadTemplates(),
  ])
  return <AdminBroadcastsView list={list} templates={templates} loadedAt={new Date().toISOString()} />
}

async function AnnouncementsTab() {
  const loaded = await read('the announcements', () => AnnouncementsService.getAnnouncements({ limit: 200 }))
  return <AdminAnnouncementsView announcements={loaded && loaded.announcements} loadedAt={new Date().toISOString()} />
}

async function InAppTab({ status, search, page }: TabParams) {
  const [list, events] = await Promise.all([
    read('the in-app notes', () => InAppManagerService.listBroadcasts(page, PAGE_SIZE, status, search)),
    read('the automatic notes', () => CommunicationsService.getNotificationEvents(50)),
  ])
  return (
    <div className="space-y-6">
      <AdminInAppNotificationView list={list} status={status} search={search} loadedAt={new Date().toISOString()} />
      <NoteEventLog events={events} />
    </div>
  )
}

const loadHistory = ({ status, search, page }: TabParams) =>
  read('the emails', () => CommunicationsService.getEmailHistory({ status, search, page, pageSize: PAGE_SIZE }))

async function EmailTab(params: TabParams) {
  const [metrics, volume, history] = await Promise.all([
    read('the queue numbers', () => CommunicationsService.getQueueMetrics()),
    read('the emails per day', () => CommunicationsService.getEmailVolumeSeries(14)),
    loadHistory(params),
  ])
  return (
    <AdminEmailDashboardLazy
      metrics={metrics}
      volume={volume}
      status={params.status}
      search={params.search}
      history={history}
    />
  )
}

async function QueueTab(params: TabParams) {
  const [metrics, history] = await Promise.all([
    read('the queue numbers', () => CommunicationsService.getQueueMetrics()),
    loadHistory(params),
  ])
  return <AdminQueueView metrics={metrics} status={params.status} search={params.search} history={history} />
}

async function AutomationsTab() {
  const [automations, signals, activity, metrics, budget] = await Promise.all([
    EmailAutomationsService.getState(),
    loadOpsSignals(),
    loadAutomationActivity(),
    read('the results of the come-back emails', () => CommunicationsService.getLifecycleMetrics()),
    read('the email allowance', () => loadEmailBudget(1)),
  ])
  return (
    <AdminEmailAutomationsView
      automations={automations}
      jobs={signals.cronJobs}
      activity={activity}
      metrics={metrics}
      budget={budget}
    />
  )
}

async function TemplatesTab({ status, search }: TabParams) {
  const templates = await loadTemplates()
  const filter = toTemplateFilter(status)
  return (
    <AdminTemplateList
      templates={templates && filterTemplates(templates, filter, search)}
      filter={filter}
      search={search}
    />
  )
}

async function ContactTab() {
  const rows = await read('the contact messages', () => CommunicationsService.getContactMessages(CONTACT_LIMIT))
  return <AdminContactInbox loaded={rows && rows.map(toContactMessage)} limit={CONTACT_LIMIT} />
}

const ListSkeleton = () => (
  <div className="space-y-4">
    <AdminToolbarSkeleton filters={1} />
    <AdminTableRowsSkeleton columns={5} rows={6} />
  </div>
)

const NumbersSkeleton = ({ chart = false }: { chart?: boolean }) => (
  <div className="space-y-6">
    <AdminKpiRowSkeleton />
    {chart && <AdminSectionSkeleton chart />}
    <ListSkeleton />
  </div>
)

const CONTENT: Record<TabId, { Tab: (params: TabParams) => Promise<React.ReactElement>; skeleton: React.ReactElement }> = {
  overview: { Tab: OverviewTab, skeleton: <NumbersSkeleton /> },
  broadcasts: { Tab: BroadcastsTab, skeleton: <ListSkeleton /> },
  announcements: { Tab: AnnouncementsTab, skeleton: <ListSkeleton /> },
  'in-app': { Tab: InAppTab, skeleton: <NumbersSkeleton /> },
  email: { Tab: EmailTab, skeleton: <NumbersSkeleton chart /> },
  automations: { Tab: AutomationsTab, skeleton: <AdminFormSkeleton rows={8} /> },
  templates: { Tab: TemplatesTab, skeleton: <ListSkeleton /> },
  queue: { Tab: QueueTab, skeleton: <NumbersSkeleton /> },
  contact: { Tab: ContactTab, skeleton: <ListSkeleton /> },
}

interface PageProps {
  searchParams: Promise<{ tab?: string; status?: string; page?: string; q?: string }>
}

/** Reads the open tab only. Filters, search and page live in the address. */
export default async function AdminCommunicationsPage({ searchParams }: PageProps) {
  const { tab, status = '', q = '', page } = await searchParams
  const active = toTabId(tab)
  const { Tab, skeleton } = CONTENT[active]

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Communications"
        description="Everything Prodily sends to learners, and what they write back."
        icon={Mail}
      />
      <AdminLinkTabs
        label="Communications sections"
        active={active}
        tabs={TABS.map((item) => ({ ...item, href: `/admin/communications?tab=${item.id}` }))}
      />
      <Suspense key={active} fallback={skeleton}>
        <Tab status={status} search={q} page={Number(page) || 1} />
      </Suspense>
    </div>
  )
}
