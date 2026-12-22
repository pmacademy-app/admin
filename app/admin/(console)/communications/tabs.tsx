import { Bell, FileCode, LayoutDashboard, ListOrdered, Mail, Megaphone, MessageSquare, Send, Zap } from 'lucide-react'

export const TABS = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard /> },
  { id: 'broadcasts', label: 'Broadcasts', icon: <Send /> },
  { id: 'in-app', label: 'In-app notes', icon: <Bell /> },
  { id: 'announcements', label: 'Announcements', icon: <Megaphone /> },
  { id: 'contact', label: 'Contact', icon: <MessageSquare /> },
  { id: 'automations', label: 'Automations', icon: <Zap /> },
  { id: 'templates', label: 'Templates', icon: <FileCode /> },
  { id: 'email', label: 'Email', icon: <Mail /> },
  { id: 'queue', label: 'Queue', icon: <ListOrdered /> },
] as const

export type TabId = (typeof TABS)[number]['id']

/** The open tab from the address. An unknown name opens the overview. */
export function toTabId(tab: string | undefined): TabId {
  // Older links use this name.
  if (tab === 'notifications') return 'in-app'
  return TABS.find(({ id }) => id === tab)?.id ?? 'overview'
}
