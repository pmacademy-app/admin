import {
  LayoutDashboard,
  Users,
  UserCheck,
  MessagesSquare,
  ShieldAlert,
  ShieldCheck,
  BookOpen,
  Award,
  Trophy,
  Activity,
  Gauge,
  Filter,
  FlaskConical,
  Settings,
  Hammer,
  type LucideIcon,
} from 'lucide-react'

/**
 * Admin navigation data model — final IA (Phase 1 shell).
 *
 * `built` marks routes that exist today. Unbuilt sections stay hidden in the
 * sidebar until their phase lands (no dead links / redirect stubs in nav).
 *
 * Phase 5 navigation decision (spec §5.1 vs §5.7): the UI/UX spec lists
 * Capstones and Portfolios under the Achievements section, while the
 * implementation plan §5.7 places them as Moderation workspace tabs. The
 * implementation follows §5.7 — Capstones and Portfolios are reviewed inside
 * `/admin/moderation` (where the review workflows live), and the Achievements
 * overview tiles link out to them. They are intentionally NOT duplicated as
 * sidebar entries to avoid two routes to the same review surface.
 *
 * Prodily Builders (2026-11-30): "Builders" sits under Operations, after Moderation. It is the
 * queue for contributions from the public /builders form (its own workspace, not a Moderation
 * tab, because it has its own statuses, history and contributor data). Its sidebar badge is
 * the count of contributions still at status `new` (layout attention map).
 */
export interface AdminNavItem {
  name: string
  /** May carry a query (`?section=onboarding`) when the page is one view of another page. */
  href: string
  icon: LucideIcon
  built: boolean
  /** Pages below this one, for the header title. `*` stands for one variable path segment. */
  pages?: ReadonlyArray<{ path: string; title: string }>
}

export interface AdminNavGroup {
  label: string
  items: AdminNavItem[]
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    label: 'Overview',
    items: [{ name: 'Dashboard', href: '/admin', icon: LayoutDashboard, built: true }],
  },
  {
    label: 'Operations',
    items: [
      { name: 'Users', href: '/admin/users', icon: Users, built: true },
      {
        name: 'Communications',
        href: '/admin/communications',
        icon: MessagesSquare,
        built: true,
        pages: [{ path: 'templates/*', title: 'Email template' }],
      },
      { name: 'Moderation', href: '/admin/moderation', icon: ShieldAlert, built: true },
      { name: 'Builders', href: '/admin/builders', icon: Hammer, built: true },
    ],
  },
  {
    label: 'Learning',
    items: [
      {
        name: 'Curriculum',
        href: '/admin/curriculum',
        icon: BookOpen,
        built: true,
        pages: [
          { path: '*', title: 'Module' },
          { path: '*/*', title: 'Lesson' },
        ],
      },
      {
        name: 'Achievements',
        href: '/admin/achievements',
        icon: Award,
        built: true,
        pages: [
          { path: 'badges', title: 'Badges' },
          { path: 'certificates', title: 'Certificates' },
        ],
      },
      { name: 'Leaderboard', href: '/admin/leaderboard', icon: Trophy, built: true },
    ],
  },
  {
    label: 'Insights',
    items: [
      { name: 'Analytics', href: '/admin/analytics', icon: Gauge, built: true },
      { name: 'Activation funnel', href: '/admin/analytics/funnel', icon: Filter, built: true },
      { name: 'Experiments', href: '/admin/analytics/experiments', icon: FlaskConical, built: true },
    ],
  },
  {
    label: 'System',
    items: [
      { name: 'System', href: '/admin/system', icon: Activity, built: true },
      { name: 'Security', href: '/admin/security', icon: ShieldCheck, built: true },
    ],
  },
  {
    label: 'Settings',
    items: [
      { name: 'Settings', href: '/admin/settings', icon: Settings, built: true },
      { name: 'Onboarding', href: '/admin/settings?section=onboarding', icon: UserCheck, built: true },
    ],
  },
]

/** Only navigation entries backed by a real page today. */
export const ADMIN_NAV_BUILT = ADMIN_NAV.map((group) => ({
  label: group.label,
  items: group.items.filter((item) => item.built),
})).filter((group) => group.items.length > 0)

/** The built navigation without the hrefs in `hidden` (features this database is not set up for). */
export function visibleNav(hidden: readonly string[] = []): AdminNavGroup[] {
  if (hidden.length === 0) return ADMIN_NAV_BUILT
  return ADMIN_NAV_BUILT.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => !hidden.includes(item.href)),
  })).filter((group) => group.items.length > 0)
}

interface NavMatch {
  group: AdminNavGroup
  item: AdminNavItem
}

/** Whether `item` covers this address, and how closely: a higher number is a closer match. */
function matchScore(item: AdminNavItem, pathname: string, search: URLSearchParams): number {
  const [path, query] = item.href.split('?')
  const covers =
    pathname === path || (path !== '/admin' && pathname.startsWith(`${path}/`))
  if (!covers) return 0
  const wanted = [...new URLSearchParams(query)]
  if (wanted.some(([key, value]) => search.get(key) !== value)) return 0
  return item.href.length
}

/**
 * The one nav item an address belongs to. The closest match wins, so `/admin/analytics/funnel`
 * belongs to "Activation funnel" and not to "Analytics", while `/admin/curriculum/strategy`,
 * which has no item of its own, belongs to "Curriculum".
 */
function findNavMatch(pathname: string, search: string | URLSearchParams = ''): NavMatch | undefined {
  const params = new URLSearchParams(search)
  let best: (NavMatch & { score: number }) | undefined
  for (const group of ADMIN_NAV) {
    for (const item of group.items) {
      const score = matchScore(item, pathname, params)
      if (score > (best?.score ?? 0)) best = { group, item, score }
    }
  }
  return best
}

/** Whether `item` is the page being shown. Pass the query too, or Onboarding looks like Settings. */
export function isAdminNavItemActive(
  item: Pick<AdminNavItem, 'href'>,
  pathname: string,
  search?: string | URLSearchParams
): boolean {
  return findNavMatch(pathname, search)?.item.href === item.href
}

/** The sidebar group a page belongs to. */
export function getAdminSectionLabel(pathname: string): string | undefined {
  return findNavMatch(pathname)?.group.label
}

function matchesPattern(path: string, pattern: string): boolean {
  const segments = path.split('/')
  const wanted = pattern.split('/')
  return (
    segments.length === wanted.length &&
    wanted.every((part, index) => part === '*' || part === segments[index])
  )
}

export interface AdminBreadcrumb {
  title: string
  /** What the page sits under. Has an `href` when that is a page itself. */
  parent?: { name: string; href?: string }
}

/**
 * Title and parent for the header, read from the navigation so the two cannot drift apart. A
 * group that would only repeat the page ("System / System") or that holds nothing else
 * ("Overview / Dashboard") is left out.
 */
export function getAdminBreadcrumb(
  pathname: string,
  search?: string | URLSearchParams
): AdminBreadcrumb {
  const match = findNavMatch(pathname, search)
  if (!match) return { title: 'Admin' }
  const { group, item } = match

  const below = pathname.slice(item.href.split('?')[0].length + 1)
  const page = below && item.pages?.find(({ path }) => matchesPattern(below, path))
  if (page) return { title: page.title, parent: { name: item.name, href: item.href } }

  const groupSaysMore = group.items.length > 1 && group.label !== item.name
  return { title: item.name, parent: groupSaysMore ? { name: group.label } : undefined }
}
