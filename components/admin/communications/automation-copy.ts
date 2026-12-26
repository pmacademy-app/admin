import type { EmailAutomationKey } from '@/lib/notifications/automations/types'
import { humanizeKey } from '@/lib/admin/format'

export type AutomationGroupId = 'account' | 'milestones' | 'comeback' | 'nudges' | 'digests' | 'internal'

interface EmailCopy {
  name: string
  /** Who gets it and when, as the learner site really does it. */
  who: string
  group: AutomationGroupId
}

/** The ten weekly emails share one audience: each quiet learner gets one a week, in rotation. */
const QUIET = 'Learners quiet for 30 days or more, one weekly email a week.'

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
    who: 'A learner who finishes the last open lesson of a module.',
    group: 'milestones',
  },
  'learning.capstone_reviewed': {
    name: 'Capstone reviewed',
    who: 'A learner whose capstone was approved but is private, or needs changes.',
    group: 'milestones',
  },
  'contact.auto_reply': {
    name: 'Contact form reply',
    who: 'Anyone who writes to you with the contact form. At most 1 a day per address and 15 a day in total.',
    group: 'account',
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
  'lifecycle.freeze_used': {
    name: 'Streak freeze',
    who: 'Learners who missed yesterday and can still save a streak of 3 days or more with a freeze. At 8 PM in their own time zone, with a note in the app the same day.',
    group: 'comeback',
  },
  'lifecycle.d60_quiet': {
    name: 'Quiet for 60 days',
    who: 'Learners who have not studied for 60 days, with the newest blog posts. Once.',
    group: 'comeback',
  },
  'lifecycle.d90_quiet': {
    name: 'Quiet for 90 days',
    who: 'Learners who have not studied for 90 days, with the newest blog posts. Once.',
    group: 'comeback',
  },
  'lifecycle.lesson_below_70': {
    name: 'Lesson under 70 percent',
    who: 'Learners who tried a quiz, stayed under 70 percent and did not try again for 2 days. Once per lesson.',
    group: 'nudges',
  },
  'lifecycle.capstone_draft': {
    name: 'Capstone draft waiting',
    who: 'Learners who have not touched a capstone draft for 5 days. Once per draft.',
    group: 'nudges',
  },
  'lifecycle.capstone_changes': {
    name: 'Capstone changes waiting',
    who: 'Learners who were asked for changes 5 days ago and have not sent the capstone back. Once per review.',
    group: 'nudges',
  },
  'lifecycle.next_module': {
    name: 'Next module',
    who: 'Learners who finished a module 3 days ago and have not opened the next one. Once per module.',
    group: 'nudges',
  },
  'lifecycle.certificate_followup': {
    name: 'Certificate follow-up',
    who: 'Learners who got a certificate 3 days ago: LinkedIn, inviting a friend, a review. Once per certificate.',
    group: 'nudges',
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

  'lifecycle.weekly_digest': {
    name: 'Weekly: New Blog Posts',
    who: `${QUIET} The newest blog posts and one lesson. Only in a week with a new post.`,
    group: 'digests',
  },
  'lifecycle.weekly_next_lesson': {
    name: 'Weekly: Your Next Lesson',
    who: `${QUIET} Their next unfinished lesson, or lesson 1 if they never started.`,
    group: 'digests',
  },
  'lifecycle.weekly_interview_question': {
    name: 'Weekly: Interview Question',
    who: `${QUIET} One interview question from a lesson, with a link to the lesson.`,
    group: 'digests',
  },
  'lifecycle.weekly_where_you_stopped': {
    name: 'Weekly: Where You Stopped',
    who: `${QUIET} How many lessons they finished and what comes next. Only for learners who started a lesson.`,
    group: 'digests',
  },
  'lifecycle.weekly_capstone_brief': {
    name: 'Weekly: Capstone Brief',
    who: `${QUIET} One capstone brief with its tagline and hours.`,
    group: 'digests',
  },
  'lifecycle.weekly_finished_work': {
    name: 'Weekly: Finished Work',
    who: `${QUIET} A link to another learner’s public finished capstone. Their name is not in the email.`,
    group: 'digests',
  },
  'lifecycle.weekly_framework': {
    name: 'Weekly: One Framework',
    who: `${QUIET} One product framework and when to use it.`,
    group: 'digests',
  },
  'lifecycle.weekly_quiz_question': {
    name: 'Weekly: Quiz Question',
    who: `${QUIET} One quiz question with its options. The answer is in the lesson.`,
    group: 'digests',
  },
  'lifecycle.weekly_whats_new': {
    name: 'Weekly: What Is New',
    who: `${QUIET} What is new on Prodily since they last studied, for up to 60 days after it ships.`,
    group: 'digests',
  },
  'lifecycle.weekly_keep_writing': {
    name: 'Weekly: Keep Writing?',
    who: `${QUIET} Asks whether to keep the weekly email, send fewer or stop.`,
    group: 'digests',
  },
  'marketing.campaign': {
    name: 'Campaigns',
    who: 'The people you choose, when you send or schedule a campaign under Broadcasts. Switching this off pauses every campaign.',
    group: 'digests',
  },
  'owner.daily_summary': {
    name: 'Daily summary',
    who: 'You, once a day at 9 AM India time, when something is waiting or wrong. Every Monday with the numbers of the week.',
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
