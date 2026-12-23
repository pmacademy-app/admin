import type { Metadata } from 'next'
import {
  LayoutDashboard,
  Users,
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
 * The pages of the console, in the order the sidebar shows them.
 *
 * Capstones and portfolios have no entry of their own: they are reviewed under Moderation, and
 * Achievements links there. Builders is not a Moderation tab because contributions have their own
 * statuses, history and contributor data. Its badge counts the ones still at status `new`.
 */
export interface AdminNavItem {
  name: string
  href: string
  icon: LucideIcon
  /** Pages below this one, for the header and the browser title. `*` stands for one variable path segment. */
  pages?: ReadonlyArray<{ path: string; title: string }>
}

export interface AdminNavGroup {
  label: string
  items: AdminNavItem[]
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    label: 'Overview',
    items: [{ name: 'Dashboard', href: '/admin', icon: LayoutDashboard }],
  },
  {
    label: 'Operations',
    items: [
      { name: 'Users', href: '/admin/users', icon: Users },
      {
        name: 'Communications',
        href: '/admin/communications',
        icon: MessagesSquare,
        pages: [{ path: 'templates/*', title: 'Email template' }],
      },
      { name: 'Moderation', href: '/admin/moderation', icon: ShieldAlert },
      { name: 'Builders', href: '/admin/builders', icon: Hammer },
    ],
  },
  {
    label: 'Learning',
    items: [
      {
        name: 'Curriculum',
        href: '/admin/curriculum',
        icon: BookOpen,
        pages: [
          { path: '*', title: 'Module' },
          { path: '*/*', title: 'Lesson' },
        ],
      },
      {
        name: 'Achievements',
        href: '/admin/achievements',
        icon: Award,
        pages: [
          { path: 'badges', title: 'Badges' },
          { path: 'certificates', title: 'Certificates' },
        ],
      },
      { name: 'Leaderboard', href: '/admin/leaderboard', icon: Trophy },
    ],
  },
  {
    label: 'Insights',
    items: [
      { name: 'Analytics', href: '/admin/analytics', icon: Gauge },
      { name: 'Activation funnel', href: '/admin/analytics/funnel', icon: Filter },
      { name: 'Experiments', href: '/admin/analytics/experiments', icon: FlaskConical },
    ],
  },
  {
    label: 'System',
    items: [
      { name: 'System', href: '/admin/system', icon: Activity },
      { name: 'Security', href: '/admin/security', icon: ShieldCheck },
    ],
  },
  {
    label: 'Settings',
    items: [{ name: 'Settings', href: '/admin/settings', icon: Settings }],
  },
]

/** The navigation without the hrefs in `hidden` (features this database is not set up for). */
export function visibleNav(hidden: readonly string[] = []): AdminNavGroup[] {
  if (hidden.length === 0) return ADMIN_NAV
  return ADMIN_NAV.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => !hidden.includes(item.href)),
  })).filter((group) => group.items.length > 0)
}

interface NavMatch {
  group: AdminNavGroup
  item: AdminNavItem
}

/** Whether `item` is this page or a page above it. */
function covers({ href }: AdminNavItem, pathname: string): boolean {
  return pathname === href || (href !== '/admin' && pathname.startsWith(`${href}/`))
}

/**
 * The one nav item an address belongs to. The closest match wins, so `/admin/analytics/funnel`
 * belongs to "Activation funnel" and not to "Analytics", while `/admin/curriculum/strategy`,
 * which has no item of its own, belongs to "Curriculum".
 */
function findNavMatch(pathname: string): NavMatch | undefined {
  let best: NavMatch | undefined
  for (const group of ADMIN_NAV) {
    for (const item of group.items) {
      if (covers(item, pathname) && item.href.length > (best?.item.href.length ?? 0)) best = { group, item }
    }
  }
  return best
}

/** Whether `item` is the page being shown. */
export function isAdminNavItemActive(item: Pick<AdminNavItem, 'href'>, pathname: string): boolean {
  return findNavMatch(pathname)?.item.href === item.href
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
export function getAdminBreadcrumb(pathname: string): AdminBreadcrumb {
  const match = findNavMatch(pathname)
  if (!match) return { title: 'Admin' }
  const { group, item } = match

  const below = pathname.slice(item.href.length + 1)
  const page = below && item.pages?.find(({ path }) => matchesPattern(below, path))
  if (page) return { title: page.title, parent: { name: item.name, href: item.href } }

  const groupSaysMore = group.items.length > 1 && group.label !== item.name
  return { title: item.name, parent: groupSaysMore ? { name: group.label } : undefined }
}

/** Names the browser tab like the navigation does. The root layout adds "Prodily Admin". */
export const pageMetadata = (pathname: string): Metadata => ({ title: getAdminBreadcrumb(pathname).title })
