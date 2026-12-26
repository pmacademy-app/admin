import type { WeeklyEmailKey } from '@/lib/growth/weekly-emails'

export type EmailAutomationKey =
  | 'auth.welcome'
  | 'auth.verify_email'
  | 'auth.password_reset'
  | 'auth.email_change_verify'
  | 'learning.module_complete'
  | 'learning.capstone_reviewed'
  | 'achievement.badge_earned'
  | 'achievement.level_up'
  | 'achievement.certificate'
  | 'achievement.portfolio_published'
  | 'achievement.fellow_granted'
  | 'achievement.capstone_published'
  | 'nudge.portfolio_ready'
  | 'nudge.fellow_eligible'
  | 'learning.weekly_recap'
  | 'learning.daily_reminder'
  // Phase 1.5 lifecycle reactivation sequences
  | 'lifecycle.d1_never_started'
  | 'lifecycle.d3_never_started'
  | 'lifecycle.d3_started_not_finished'
  | 'lifecycle.streak_broken'
  | 'lifecycle.streak_at_risk'
  | 'lifecycle.d7_never_started'
  | 'lifecycle.d14_never_started'
  | 'lifecycle.d30_never_started'
  | 'lifecycle.freeze_used'
  | 'lifecycle.d60_quiet'
  | 'lifecycle.d90_quiet'
  | 'lifecycle.lesson_below_70'
  | 'lifecycle.capstone_draft'
  | 'lifecycle.capstone_changes'
  | 'lifecycle.next_module'
  | 'lifecycle.certificate_followup'
  // The ten weekly emails to quiet learners
  | WeeklyEmailKey
  | 'contact.auto_reply'
  | 'marketing.campaign'
  // Internal mail to the site owner, never to a learner
  | 'owner.daily_summary'

export interface EmailAutomationMeta {
  key: EmailAutomationKey
  name: string
  description: string
  category: 'Transactional' | 'Scheduled' | 'System'
  isCritical: boolean
  isDeferred?: boolean
  enabled: boolean
}

export interface WeeklyRecapSchedule {
  enabled: boolean
  dayOfWeek: number // 0=Sunday, 1=Monday, ..., 6=Saturday (Default 1: Monday)
  hourUtc: number   // 0..23 (Default 3: 03:30 UTC / 09:00 AM IST window)
  lastRunAt?: string | null
}

export interface DailyReminderSchedule {
  enabled: boolean
  hourUtc: number   // 0..23 (Default 3: 03:30 UTC / 09:00 AM IST window)
  lastRunAt?: string | null
}

export interface EmailDigestSchedules {
  weeklyRecap: WeeklyRecapSchedule
  dailyReminder: DailyReminderSchedule
}

export interface EmailAutomationsState {
  globalPause: boolean
  dailyLimit: number
  dailySentCount: number
  resendOutboundCount: number
  automations: EmailAutomationMeta[]
  digestSchedules: EmailDigestSchedules
  /** True when the stored settings could not be read: every value but the usage is a placeholder. */
  settingsFailed?: boolean
  /** True when today's Resend usage is unknown: `resendOutboundCount` is a placeholder. */
  resendUsageFailed?: boolean
}
