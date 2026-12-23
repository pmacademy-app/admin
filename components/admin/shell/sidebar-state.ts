/** How an admin left the sidebar. Kept in a cookie so the server draws it that way at once. */
export interface SidebarState {
  /** Icons only. */
  collapsed: boolean
  /** Labels of the groups that are folded up. */
  closedGroups: string[]
}

export const SIDEBAR_COOKIE = 'admin_sidebar'

const COLLAPSED = 'collapsed'

export function parseSidebarState(cookie: string | undefined): SidebarState {
  const parts = (cookie ?? '').split('.').filter(Boolean)
  return {
    collapsed: parts.includes(COLLAPSED),
    closedGroups: parts.filter((part) => part !== COLLAPSED),
  }
}

export function saveSidebarState({ collapsed, closedGroups }: SidebarState) {
  const value = [...(collapsed ? [COLLAPSED] : []), ...closedGroups].join('.')
  document.cookie = `${SIDEBAR_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`
}
