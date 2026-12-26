import { createServiceRoleClient } from '@/lib/supabase'
import { currentDailyQuotaKey } from '../daily-quota-key'
import { EMAIL_HTTP_TIMEOUT_MS } from '../config'
import type {
  EmailAutomationKey,
  EmailAutomationMeta,
  EmailAutomationsState,
  EmailDigestSchedules,
  WeeklyRecapSchedule,
  DailyReminderSchedule,
} from './types'

export const DEFAULT_DIGEST_SCHEDULES: EmailDigestSchedules = {
  weeklyRecap: {
    enabled: true,
    dayOfWeek: 1, // Monday
    hourUtc: 3,   // 03:30 UTC (09:00 AM IST)
    lastRunAt: null,
  },
  dailyReminder: {
    enabled: true,
    hourUtc: 3,   // 03:30 UTC (09:00 AM IST)
    lastRunAt: null,
  },
}

export const AUTOMATION_METADATA: Array<Omit<EmailAutomationMeta, 'enabled'>> = [
  // Critical Auth (Always On - Non-Toggleable)
  { key: 'auth.verify_email', name: 'Email Verification', description: 'Immediate account verification email with secure token link.', category: 'Transactional', isCritical: true },
  { key: 'auth.password_reset', name: 'Password Reset', description: 'Immediate password reset link email for recovery.', category: 'Transactional', isCritical: true },
  { key: 'auth.email_change_verify', name: 'Email Change Verification', description: 'Confirmation link sent when a user changes their account email (Settings → Security).', category: 'Transactional', isCritical: true },

  // Optional Transactional
  { key: 'auth.welcome', name: 'Welcome Email', description: 'Triggered exactly once upon new user account creation.', category: 'Transactional', isCritical: false },
  { key: 'learning.module_complete', name: 'Module Completion', description: 'Triggered when a learner completes the last open lesson of a module.', category: 'Transactional', isCritical: false },
  { key: 'achievement.badge_earned', name: 'Badge Earned', description: 'Triggered when a learner earns a new achievement badge.', category: 'Transactional', isCritical: false },
  { key: 'achievement.level_up', name: 'Level Up', description: 'Triggered when a learner reaches a new XP level milestone.', category: 'Transactional', isCritical: false },
  { key: 'achievement.certificate', name: 'Certificate Generated', description: 'Triggered when a digital completion certificate is issued.', category: 'Transactional', isCritical: false },
  { key: 'achievement.portfolio_published', name: 'Portfolio Published', description: 'Triggered when a user publishes their portfolio.', category: 'Transactional', isCritical: false },
  { key: 'achievement.fellow_granted', name: 'PM Fellow Granted', description: 'Triggered when a learner is granted PM Fellow status.', category: 'Transactional', isCritical: false },
  { key: 'nudge.portfolio_ready', name: 'Portfolio Ready Nudge', description: 'Asks learners whose portfolio is ready but private to publish it (once, plus one reminder after 7 days).', category: 'Scheduled', isCritical: false },
  { key: 'nudge.fellow_eligible', name: 'Fellow Eligible Nudge', description: 'Tells learners who qualify for PM Fellow (and were never rejected) to request it (once, plus one reminder).', category: 'Scheduled', isCritical: false },
  { key: 'achievement.capstone_published', name: 'Capstone Published', description: 'Triggered when a reviewed capstone is published to the learner\'s portfolio.', category: 'Transactional', isCritical: false },
  { key: 'learning.capstone_reviewed', name: 'Capstone Reviewed', description: 'Triggered when a review does not put the capstone on a public portfolio: approved but private, changes requested, or rejected.', category: 'Transactional', isCritical: false },

  // Scheduled Digests
  { key: 'learning.weekly_recap', name: 'Weekly Recap', description: 'Weekly summary email sent to active learners (Mondays 09:00 IST / 03:30 UTC).', category: 'Scheduled', isCritical: false },
  { key: 'learning.daily_reminder', name: 'Daily Review Reminder', description: 'Daily SRS review and streak alert sent to active learners (Daily 09:00 IST / 03:30 UTC).', category: 'Scheduled', isCritical: false },


  // Phase 1.5: Lifecycle Reactivation Sequences
  { key: 'lifecycle.d1_never_started', name: 'D+1 Never Started', description: 'Nudges learners who signed up ~1 day ago but have not started any lesson.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d3_never_started', name: 'D+3 Never Started', description: 'Sends one link to lesson 1 to learners who signed up ~3 days ago and still have no progress.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d3_started_not_finished', name: 'D+3 Started, Not Finished', description: 'Brings back learners who started ~3 days ago but have not completed the first milestone.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.streak_broken', name: 'Streak Broken Comeback', description: 'Reactivates previously-active learners whose streak broke and who have since gone quiet.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.streak_at_risk', name: 'Streak at Risk', description: 'Evening email (8 PM local time) to learners with a streak of 3 days or more, no freeze left and nothing studied today. While it is on, these learners get no morning reminder.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d7_never_started', name: 'D+7 Never Started', description: 'Sent once, 7 days after signup, to learners who have not started any lesson.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d14_never_started', name: 'D+14 Never Started', description: 'Sent once, 14 days after signup, to learners who have not started any lesson.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d30_never_started', name: 'D+30 Never Started', description: 'The last first-lesson email, sent once 30 days after signup.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.freeze_used', name: 'Streak Freeze Used', description: 'Evening email to learners who missed yesterday and have a streak freeze that can still save a streak of 3 days or more if they study today. Also shows an in-app note.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d60_quiet', name: 'Quiet for 60 Days', description: 'Sent once to learners who have not studied for 60 days, with the newest blog posts.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.d90_quiet', name: 'Quiet for 90 Days', description: 'Sent once to learners who have not studied for 90 days.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.lesson_below_70', name: 'Lesson Below 70 Percent', description: 'Sent once per lesson when a learner tried the quiz, scored under 70 percent and has not come back for 2 days.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.capstone_draft', name: 'Capstone Draft Waiting', description: 'Sent once when a capstone draft has not been touched for 5 days.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.capstone_changes', name: 'Capstone Changes Waiting', description: 'Sent once per review when changes were asked for and the capstone was not sent back after 5 days.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.next_module', name: 'Next Module', description: 'Sent once when a learner finished a module 3 or more days ago and has not started the next one.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.certificate_followup', name: 'Certificate Follow-up', description: 'Sent once, 3 days after a certificate, about adding it to LinkedIn, inviting a friend and writing a review.', category: 'Scheduled', isCritical: false },
  // Weekly emails to learners quiet for 30 days or more: each gets one a week, in rotation.
  { key: 'lifecycle.weekly_digest', name: 'Weekly: New Blog Posts', description: 'The newest blog posts and one lesson. Only in a week with a new post.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_next_lesson', name: 'Weekly: Your Next Lesson', description: 'Their next unfinished lesson, or lesson 1 if they never started.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_interview_question', name: 'Weekly: Interview Question', description: 'One interview question from a lesson, with a link to the lesson.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_where_you_stopped', name: 'Weekly: Where You Stopped', description: 'How many lessons they finished and what comes next. Only for learners who started a lesson.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_capstone_brief', name: 'Weekly: Capstone Brief', description: 'One capstone brief with its tagline and hours.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_finished_work', name: 'Weekly: Finished Work', description: 'A link to another learner\'s public finished capstone. Their name is not in the email.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_framework', name: 'Weekly: One Framework', description: 'One product framework and when to use it.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_quiz_question', name: 'Weekly: Quiz Question', description: 'One quiz question with its options. The answer is in the lesson.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_whats_new', name: 'Weekly: What Is New', description: 'What is new on Prodily since they last studied, for up to 60 days after it ships.', category: 'Scheduled', isCritical: false },
  { key: 'lifecycle.weekly_keep_writing', name: 'Weekly: Keep Writing?', description: 'Asks whether to keep the weekly email, send fewer or stop.', category: 'Scheduled', isCritical: false },
  { key: 'contact.auto_reply', name: 'Contact Form Auto-reply', description: 'Tells a person who used the contact form that the message arrived. At most 1 per address a day and 15 a day in total.', category: 'Transactional', isCritical: false },
  { key: 'marketing.campaign', name: 'Campaigns', description: 'Emails you write and schedule yourself. Switching this off pauses every campaign.', category: 'Scheduled', isCritical: false },

  // Internal
  { key: 'owner.daily_summary', name: 'Owner Daily Summary', description: 'One email a day to the site owner (9 AM IST) with what is waiting for review and yesterday\'s numbers.', category: 'System', isCritical: false },
]

export const DEFAULT_AUTOMATION_TOGGLES: Record<EmailAutomationKey, boolean> = {
  'auth.verify_email': true,
  'auth.password_reset': true,
  'auth.email_change_verify': true,
  'auth.welcome': true,
  'learning.module_complete': true,
  'learning.capstone_reviewed': true,
  'achievement.badge_earned': true,
  'achievement.level_up': true,
  'achievement.certificate': true,
  'achievement.portfolio_published': true,
  'achievement.fellow_granted': true,
  'achievement.capstone_published': true,
  'nudge.portfolio_ready': true,
  'nudge.fellow_eligible': true,
  'learning.weekly_recap': true,
  'learning.daily_reminder': true,
  'lifecycle.d1_never_started': true,
  'lifecycle.d3_never_started': true,
  'lifecycle.d3_started_not_finished': true,
  'lifecycle.streak_broken': true,
  // New learner emails start switched off. The owner turns them on after a dry run.
  'lifecycle.streak_at_risk': false,
  'lifecycle.d7_never_started': false,
  'lifecycle.d14_never_started': false,
  'lifecycle.d30_never_started': false,
  'lifecycle.freeze_used': false,
  'lifecycle.d60_quiet': false,
  'lifecycle.d90_quiet': false,
  'lifecycle.lesson_below_70': false,
  'lifecycle.capstone_draft': false,
  'lifecycle.capstone_changes': false,
  'lifecycle.next_module': false,
  'lifecycle.certificate_followup': false,
  'lifecycle.weekly_digest': false,
  'lifecycle.weekly_next_lesson': false,
  'lifecycle.weekly_interview_question': false,
  'lifecycle.weekly_where_you_stopped': false,
  'lifecycle.weekly_capstone_brief': false,
  'lifecycle.weekly_finished_work': false,
  'lifecycle.weekly_framework': false,
  'lifecycle.weekly_quiz_question': false,
  'lifecycle.weekly_whats_new': false,
  'lifecycle.weekly_keep_writing': false,
  'contact.auto_reply': false,
  // On: it only sends what the owner schedules, and off would pause every campaign.
  'marketing.campaign': true,
  'owner.daily_summary': true,
}

const DAILY_LIMIT_MIN = 10
const DAILY_LIMIT_MAX = 1000
const DEFAULT_DAILY_LIMIT = 100

type JsonObject = Record<string, unknown>
/** `failed` marks a problem with the database, as opposed to a value that is not allowed. */
export type SettingResult = { success: boolean; error?: string; failed?: true }

interface StoredSettings {
  globalPause: boolean
  dailyLimit: number
  dailySentCount: number
  /** Exactly what is stored, so a write can keep keys this app does not list. */
  storedToggles: Record<string, boolean>
  storedSchedules: Partial<EmailDigestSchedules>
}

const asObject = (value: unknown): JsonObject => (value && typeof value === 'object' ? (value as JsonObject) : {})

/** Throws when the read fails: "not paused" and "switched on" must never come from a failed read. */
async function readSettings(): Promise<StoredSettings> {
  // Single definition, pinned to UTC to match the SQL functions. See
  // lib/notifications/daily-quota-key.ts and migration 20260908000002.
  const todayKey = currentDailyQuotaKey()
  const { data, error } = await createServiceRoleClient()
    .from('system_settings')
    .select('key, value')
    .in('key', ['email_global_pause', 'email_daily_send_limit', 'email_automations', 'email_digest_schedules', todayKey])
  if (error) {
    console.error('[EmailAutomationsService] Settings read failed:', error.message)
    throw new Error('Email settings could not be read. Try again in a minute.')
  }

  const values = new Map((data ?? []).map((row) => [row.key, asObject(row.value)]))
  return {
    globalPause: Boolean(values.get('email_global_pause')?.enabled),
    dailyLimit: Number(values.get('email_daily_send_limit')?.limit) || DEFAULT_DAILY_LIMIT,
    dailySentCount: Number(values.get(todayKey)?.count) || 0,
    storedToggles: (values.get('email_automations') ?? {}) as Record<string, boolean>,
    storedSchedules: (values.get('email_digest_schedules') ?? {}) as Partial<EmailDigestSchedules>,
  }
}

const withScheduleDefaults = (stored: Partial<EmailDigestSchedules>): EmailDigestSchedules => ({
  weeklyRecap: { ...DEFAULT_DIGEST_SCHEDULES.weeklyRecap, ...stored.weeklyRecap },
  dailyReminder: { ...DEFAULT_DIGEST_SCHEDULES.dailyReminder, ...stored.dailyReminder },
})

const withEnabled = (toggles: Record<string, boolean>): EmailAutomationMeta[] =>
  AUTOMATION_METADATA.map((meta) => ({
    ...meta,
    enabled: meta.isCritical || Boolean(toggles[meta.key] ?? DEFAULT_AUTOMATION_TOGGLES[meta.key]),
  }))

/** Emails sent today through Resend, or null when Resend did not say. */
async function fetchResendUsage(): Promise<number | null> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return null
  try {
    const response = await fetch('https://api.resend.com/emails', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(EMAIL_HTTP_TIMEOUT_MS),
    })
    const used = Number.parseInt(response.headers.get('x-resend-daily-quota') ?? '', 10)
    return response.ok && Number.isFinite(used) ? used : null
  } catch (err) {
    console.error('[EmailAutomationsService] Failed to fetch Resend usage metrics', err)
    return null
  }
}

async function saveSetting(key: string, value: unknown): Promise<SettingResult> {
  const { error } = await createServiceRoleClient()
    .from('system_settings')
    .upsert({ key, value: value as import('@/lib/supabase').Json, updated_at: new Date().toISOString() })
  if (!error) return { success: true }
  console.error('[EmailAutomationsService] Settings write failed:', error.message)
  return { success: false, failed: true, error: 'The change was not saved. Try again in a minute.' }
}

/** The settings, or null when they could not be read. */
async function tryReadSettings(): Promise<StoredSettings | null> {
  try {
    return await readSettings()
  } catch {
    return null
  }
}

const NOT_CHANGED: SettingResult = {
  success: false,
  failed: true,
  error: 'The current settings could not be read, so nothing was changed. Try again in a minute.',
}

export class EmailAutomationsService {
  /**
   * The full settings for the automations screen, including today's Resend usage. When a part
   * could not be read, `settingsFailed` or `resendUsageFailed` is set and those values are
   * placeholders, not facts.
   */
  public static async getState(): Promise<EmailAutomationsState> {
    const [settings, resendUsage] = await Promise.all([tryReadSettings(), fetchResendUsage()])
    return {
      globalPause: settings?.globalPause ?? false,
      dailyLimit: settings?.dailyLimit ?? DEFAULT_DAILY_LIMIT,
      dailySentCount: settings?.dailySentCount ?? 0,
      resendOutboundCount: resendUsage ?? 0,
      automations: withEnabled(settings?.storedToggles ?? {}),
      digestSchedules: withScheduleDefaults(settings?.storedSchedules ?? {}),
      ...(settings ? {} : { settingsFailed: true }),
      ...(resendUsage === null ? { resendUsageFailed: true } : {}),
    }
  }

  /** Throws when the settings cannot be read. */
  public static async getDigestSchedules(): Promise<EmailDigestSchedules> {
    return withScheduleDefaults((await readSettings()).storedSchedules)
  }

  public static async updateDigestSchedule(
    updates: Partial<{ weeklyRecap: Partial<WeeklyRecapSchedule>; dailyReminder: Partial<DailyReminderSchedule> }>
  ): Promise<SettingResult> {
    const settings = await tryReadSettings()
    if (!settings) return NOT_CHANGED
    const current = withScheduleDefaults(settings.storedSchedules)
    return saveSetting('email_digest_schedules', {
      ...settings.storedSchedules,
      weeklyRecap: { ...current.weeklyRecap, ...updates.weeklyRecap },
      dailyReminder: { ...current.dailyReminder, ...updates.dailyReminder },
    })
  }

  /** Every automation with its switch. Throws when the settings cannot be read. */
  public static async getAutomations(): Promise<EmailAutomationMeta[]> {
    return withEnabled((await readSettings()).storedToggles)
  }

  /** Unknown keys are off. Throws when the settings cannot be read. */
  public static async isAutomationEnabled(key: EmailAutomationKey): Promise<boolean> {
    const meta = AUTOMATION_METADATA.find((item) => item.key === key)
    if (!meta) return false
    if (meta.isCritical) return true
    const { storedToggles } = await readSettings()
    return Boolean(storedToggles[key] ?? DEFAULT_AUTOMATION_TOGGLES[key])
  }

  /** Throws when the settings cannot be read. */
  public static async isGlobalPauseActive(): Promise<boolean> {
    return (await readSettings()).globalPause
  }

  /** Changes one automation switch, the global pause or the daily limit. */
  public static async updateSetting(
    settingKey: 'toggle' | 'global_pause' | 'daily_limit',
    payload: { automationKey?: EmailAutomationKey; enabled?: boolean; limit?: number }
  ): Promise<SettingResult> {
    if (settingKey === 'daily_limit') {
      const { limit } = payload
      if (!Number.isInteger(limit) || limit! < DAILY_LIMIT_MIN || limit! > DAILY_LIMIT_MAX) {
        return { success: false, error: `The daily limit must be between ${DAILY_LIMIT_MIN} and ${DAILY_LIMIT_MAX}.` }
      }
      return saveSetting('email_daily_send_limit', { limit })
    }

    if (typeof payload.enabled !== 'boolean') {
      return { success: false, error: 'Say whether to switch it on or off.' }
    }
    // Written without reading first, so email can be paused while reads are failing.
    if (settingKey === 'global_pause') return saveSetting('email_global_pause', { enabled: payload.enabled })

    const meta = AUTOMATION_METADATA.find((item) => item.key === payload.automationKey)
    if (!meta) return { success: false, error: 'This automation does not exist.' }
    if (meta.isCritical) return { success: false, error: 'Critical authentication emails cannot be disabled.' }

    const settings = await tryReadSettings()
    if (!settings) return NOT_CHANGED
    return saveSetting('email_automations', {
      ...DEFAULT_AUTOMATION_TOGGLES,
      ...settings.storedToggles,
      [meta.key]: payload.enabled,
    })
  }
}
