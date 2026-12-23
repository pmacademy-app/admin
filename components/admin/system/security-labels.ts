import type { AdminTone } from '@/components/admin/ui/tones'
import { auditActionLabel } from '@/lib/admin/audit-labels'
import { formatDateTime, formatNumber, humanizeKey } from '@/lib/admin/format'
import type { DigestSeverity, RuleId } from '@/lib/admin/security-digest/types'

export const SEVERITY_LABELS: Record<DigestSeverity, { label: string; tone: AdminTone }> = {
  high: { label: 'High', tone: 'danger' },
  medium: { label: 'Medium', tone: 'warning' },
  low: { label: 'Low', tone: 'info' },
  none: { label: 'No findings', tone: 'success' },
}

/** What was counted, by the name it is stored under. */
const COUNT_LABELS: Readonly<Record<string, string>> = {
  login_failed: 'Failed sign-ins',
  login_rate_limited: 'Sign-ins held back by the rate limit',
  admin_login_failed: 'Failed admin sign-ins',
  admin_login_rate_limited: 'Admin sign-ins held back by the rate limit',
  admin_login_non_admin: 'Learners who tried the admin console',
  signup_blocked: 'Sign-ups refused',
  turnstile_failed: 'Failed bot checks',
  password_reset_requested: 'Password resets asked for',
  password_reset_rate_limited: 'Password resets held back by the rate limit',
  origin_rejected: 'Requests refused from another website',
  webhook_auth_failed: 'Webhook calls with a wrong secret',
  email_hook_auth_failed: 'Email hook calls with a wrong secret',
  cron_auth_failed: 'Job calls with a wrong secret',
  internal_revalidate_auth_failed: 'Cache calls with a wrong secret',
  client_errors_flood: 'Floods of browser error reports',
  quiz_check_rate_limited: 'Quiz checks held back by the rate limit',
  networks: 'Networks',
  failures: 'Failed sign-ins',
  accounts: 'Accounts',
  avg7: 'Usual per day',
  signups: 'New accounts',
  signups_avg7: 'New accounts, usual per day',
  critical: 'Critical errors',
  error: 'Errors',
  warning: 'Warnings',
  auth: 'Sign-in errors',
  webhook: 'Webhook errors',
  new_fingerprints: 'New problems',
  regressions: 'Problems that came back',
}

/** A finding about admin actions counts them by the name of the action. */
export const countLabel = (key: string) => COUNT_LABELS[key] ?? auditActionLabel(key)

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  security_event_counts: 'security events',
  admin_audit_logs: 'the audit log',
  system_errors: 'system errors',
  users: 'new accounts',
}
export const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? humanizeKey(source).toLowerCase()

/** A day compared with the week before it, in words where a percentage would mean nothing. */
export function changeInWords(changePct: number | null): string {
  if (changePct === null) return 'None in the week before'
  if (changePct === 0) return 'Same as usual'
  return `${formatNumber(Math.abs(changePct))}% ${changePct > 0 ? 'more' : 'less'} than usual`
}

export interface NextStep {
  text: string
  link?: { label: string; href: string }
}

const AUDIT_LINK = { label: 'Open the audit log', href: '/admin/system?tab=audit' }
const ERRORS_LINK = { label: 'Open errors', href: '/admin/system?tab=errors' }
const USERS_LINK = { label: 'Open users', href: '/admin/users' }

export const NEXT_STEPS: Record<RuleId, NextStep> = {
  credential_stuffing: {
    text: 'Someone is trying leaked passwords. If the same networks show up again tomorrow, block them in the Vercel firewall.',
  },
  brute_force_account: {
    text: 'Ask the account owner whether it was them. If not, ask them to set a new password, and block the networks in the Vercel firewall if it goes on.',
    link: USERS_LINK,
  },
  admin_login_attack: {
    text: 'If this was not you or another admin, change your admin password and check the audit log for actions nobody recognizes.',
    link: AUDIT_LINK,
  },
  non_admin_probing: {
    text: 'These people signed in with a real learner account and were refused. Look at who they are, and ask them if you know them.',
    link: USERS_LINK,
  },
  secret_probing: {
    text: 'If a secret was changed recently, check that it is the same on both sites. If not, someone is guessing: block the networks in the Vercel firewall.',
  },
  csrf_attempts: {
    text: 'The requests were refused, so nothing was changed. Look closer only if learners say that saving fails.',
  },
  reset_spam: {
    text: 'The owners get an email for every request. Block the networks in the Vercel firewall if it goes on.',
  },
  bot_signups: {
    text: 'Go through the newest accounts and remove the ones that are clearly not people.',
    link: USERS_LINK,
  },
  client_error_flood: {
    text: 'Either a page is broken for learners or one browser is sending junk. Open errors to see which.',
    link: ERRORS_LINK,
  },
  quiz_abuse: {
    text: 'This is usually one person clicking fast. Nothing to do unless the same account shows up every day.',
  },
  privilege_changes: {
    text: 'Check that you or another admin did each of these. If not, remove the admin role and change your password.',
    link: AUDIT_LINK,
  },
  error_spike: {
    text: 'Start with the critical errors.',
    link: { label: 'Open critical errors', href: '/admin/system?tab=errors&severity=critical' },
  },
  rate_limit_trips: {
    text: 'The limits did their job. Look closer only if learners say they are locked out.',
  },
}

/** How the check writes an admin action down: `grant_admin_role on user 12 by a***@b.com at 2026-…`. */
const AUDIT_ITEM = /^(\S+) on (.+) by (.+) at (\S+)$/

/** One listed item of a finding in words. */
export function findingItem(item: string): string {
  const [, action, target, admin, time] = AUDIT_ITEM.exec(item) ?? []
  return action ? `${auditActionLabel(action)} (${target}), by ${admin}, ${formatDateTime(time)}` : item
}
