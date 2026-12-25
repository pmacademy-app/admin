import type { EmailAutomationKey } from '@/lib/notifications/automations/types'
import { humanizeKey } from '@/lib/admin/format'

export type AutomationGroupId = 'account' | 'milestones' | 'comeback' | 'nudges' | 'digests' | 'internal'

interface EmailCopy {
  name: string
  /** Who gets it and when, as the learner site really does it. */
  who: string
  group: AutomationGroupId
}

/** The emails the learner site can send, in plain words. */
export const EMAIL_COPY: Record<EmailAutomationKey, EmailCopy> = {
  'auth.verify_email': {
    name: 'Confirm email address',
    who: 'People who have to confirm their address, right away.',
    group: 'account',
  },
  'auth.password_reset': {
    name: 'Password reset',
    who: 'Anyone who asks for a new password, right away.',
    group: 'account',
  },
  'auth.email_change_verify': {
    name: 'Confirm new address',
    who: 'Anyone who changes their email address, right away.',
    group: 'account',
  },
  'auth.welcome': { name: 'Welcome email', who: 'New learners, once, right after they join.', group: 'account' },

  'learning.module_complete': {
    name: 'Module finished',
    who: 'A learner who finishes a module or its capstone.',
    group: 'milestones',
  },
  'learning.capstone_reviewed': {
    name: 'Capstone reviewed',
    who: 'A learner whose capstone was approved but is private, or needs changes.',
    group: 'milestones',
  },
  'achievement.badge_earned': { name: 'Badge earned', who: 'A learner who earns a badge.', group: 'milestones' },
  'achievement.level_up': { name: 'Level up', who: 'A learner who reaches a new level.', group: 'milestones' },
  'achievement.certificate': {
    name: 'Certificate issued',
    who: 'A learner whose certificate is issued.',
    group: 'milestones',
  },
  'achievement.portfolio_published': {
    name: 'Portfolio published',
    who: 'A learner who publishes their portfolio.',
    group: 'milestones',
  },
  'achievement.capstone_published': {
    name: 'Capstone published',
    who: 'A learner whose reviewed capstone goes on their portfolio.',
    group: 'milestones',
  },
  'achievement.fellow_granted': {
    name: 'PM Fellow granted',
    who: 'A learner who becomes a PM Fellow.',
    group: 'milestones',
  },

  'lifecycle.d1_never_started': {
    name: 'Not started after 1 day',
    who: 'Learners who joined a day ago and have not started a lesson.',
    group: 'comeback',
  },
  'lifecycle.d3_never_started': {
    name: 'Not started after 3 days',
    who: 'Learners who joined 3 days ago and still have not started. It links to lesson 1.',
    group: 'comeback',
  },
  'lifecycle.d3_started_not_finished': {
    name: 'First lesson not finished',
    who: 'Learners who joined 3 days ago, started, and have not finished a lesson.',
    group: 'comeback',
  },
  'lifecycle.streak_broken': {
    name: 'Streak ended',
    who: 'Learners who once had a streak of 2 days or more and have been away for 3 days.',
    group: 'comeback',
  },
  'lifecycle.d7_never_started': {
    name: 'Not started after 7 days',
    who: 'Learners who joined a week ago and have not started. Once.',
    group: 'comeback',
  },
  'lifecycle.d14_never_started': {
    name: 'Not started after 14 days',
    who: 'Learners who joined two weeks ago and have not started. Once.',
    group: 'comeback',
  },
  'lifecycle.d30_never_started': {
    name: 'Not started after 30 days',
    who: 'Learners who joined a month ago and have not started. Once, and it says it is the last one.',
    group: 'comeback',
  },
  'lifecycle.streak_at_risk': {
    name: 'Streak at risk',
    who: 'Learners with a streak of 3 days or more who have not studied today and have no freeze left. At 8 PM in their own time zone. They get no morning reminder while this is on.',
    group: 'comeback',
  },
  'inactive.resume_learning': {
    name: 'Resume learning',
    who: 'Nobody yet. Nothing on the learner site sends it.',
    group: 'comeback',
  },

  'nudge.portfolio_ready': {
    name: 'Portfolio ready',
    who: 'Learners whose portfolio is ready but still private. Once, and once more after 7 days.',
    group: 'nudges',
  },
  'nudge.fellow_eligible': {
    name: 'Can become PM Fellow',
    who: 'Learners who qualify for PM Fellow and have not asked for it. Once, and once more after 7 days.',
    group: 'nudges',
  },

  'learning.weekly_recap': {
    name: 'Weekly recap',
    who: 'Learners who studied that week. Sunday from 6 PM in their own time zone.',
    group: 'digests',
  },
  'learning.daily_reminder': {
    name: 'Daily reminder',
    who: 'Learners with flashcards to review who have not studied that day. From 9 AM in their own time zone, or the hour they picked. It stops 30 days after their last visit.',
    group: 'digests',
  },

  'marketing.campaign': {
    name: 'Campaigns',
    who: 'The people you choose, when you send or schedule a campaign under Broadcasts. Switching this off pauses every campaign.',
    group: 'digests',
  },
  'owner.daily_summary': {
    name: 'Daily summary',
    who: 'You, once a day at 9 AM India time, when something is waiting for you.',
    group: 'internal',
  },
}

export const isAutomationKey = (key: string): key is EmailAutomationKey => key in EMAIL_COPY

/** Names a template and says who gets it in the words of this console. The registry has its own, for developers. */
export function inPlainWords<Template extends { key: string; name: string; trigger: string }>(template: Template): Template {
  if (isAutomationKey(template.key)) {
    const { name, who } = EMAIL_COPY[template.key]
    return { ...template, name, trigger: who }
  }
  if (template.trigger === 'Manual / Hook') {
    return { ...template, name: emailName(template.key), trigger: 'Nothing sends this by itself.' }
  }
  return template
}

/** `achievement.badge_earned` reads "Badge earned", also for templates made in this console. */
export function emailName(key: string): string {
  return isAutomationKey(key) ? EMAIL_COPY[key].name : humanizeKey(key.split('.').pop())
}
