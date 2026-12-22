import type { AdminConfirmDialogProps } from '@/components/admin/ui/AdminConfirmDialog'

export type AccessQuestion = Pick<AdminConfirmDialogProps, 'title' | 'description' | 'confirmLabel' | 'tone'>

const SWITCHES = [
  {
    key: 'maintenanceMode',
    name: 'maintenance mode',
    shutsPeopleOutWhen: true,
    on: 'Every signed-in learner gets a maintenance page instead of the site until you switch this off. Admins can still use everything.',
    off: 'Learners can use the site again.',
  },
  {
    key: 'allowSignups',
    name: 'new sign-ups',
    shutsPeopleOutWhen: false,
    on: 'Anyone can create an account again.',
    off: 'Nobody can create an account, by email or with Google, until you switch this on again. Existing learners can still sign in.',
  },
] as const

/** What to ask before saving changes that decide who gets in, or null when there are none. */
export function accessQuestion(changes: Record<string, unknown>): AccessQuestion | null {
  const changed = SWITCHES.filter(({ key }) => key in changes)
  if (changed.length === 0) return null

  const action = changes[changed[0].key] ? 'Switch on' : 'Switch off'
  return {
    title: changed.length === 1 ? `${action} ${changed[0].name}?` : 'Change who can use the learner site?',
    description: changed.map((item) => (changes[item.key] ? item.on : item.off)).join(' '),
    confirmLabel: changed.length === 1 ? action : 'Save both',
    tone: changed.some((item) => changes[item.key] === item.shutsPeopleOutWhen) ? 'danger' : 'default',
  }
}
