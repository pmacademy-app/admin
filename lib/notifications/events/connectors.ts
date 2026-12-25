import type { EventEnvelope } from '../types'
import { globalNotificationDispatcher } from '../dispatcher'
import { enqueueNotificationItem } from '../queue/processor'
import { createInAppNotification, buildInAppContentFromEvent } from '../in-app/service'
import { BRAND } from '@/lib/brand'
import { PORTFOLIO_SETTINGS_HREF, capstoneSharePath } from '@/lib/portfolio'
import { capstoneBriefVersion, getCapstoneDefinition } from '@/config/capstones'

let isConnectorsInitialized = false

/** The reviewer can save a capstone review without an email. The in-app note is sent either way. */
const wantsReviewEmail = (event: EventEnvelope<Record<string, unknown>>) =>
  Boolean(event.userEmail) && event.payload.sendEmail !== false

/**
 * Registers default system event handlers that map Notification Events to
 * In-App rows (primary channel) and Email Queue entries (secondary channel).
 */
export function initializeNotificationConnectors(force: boolean = false): void {
  if (isConnectorsInitialized && !force) return
  isConnectorsInitialized = true

  const d = globalNotificationDispatcher

  // ── In-App write handlers (primary channel for all platform events) ─────────
  const IN_APP_EVENTS = [
    'user.registered',
    'user.verified',
    'password.reset_requested',
    'module.completed',
    'badge.earned',
    'xp.level_up',
    'certificate.generated',
    'portfolio.published',
    'lesson.completed',
    'srs.review_due',
    'capstone.submitted',
    'capstone.reviewed',
    'fellow.granted',
    'quiz.completed',
    'streak.updated',
    'review.completed',
  ] as const

  for (const eventType of IN_APP_EVENTS) {
    d.registerHandler(
      eventType,
      `connector.in_app.${eventType}`,
      async (event: EventEnvelope<Record<string, unknown>>) => {
        const content = buildInAppContentFromEvent(event)
        await createInAppNotification({
          userId: event.userId,
          eventId: event.id,
          idempotencyKey: event.id,
          category: event.category,
          title: content.title,
          body: content.body,
          actionUrl: content.actionUrl,
          secondaryAction: content.secondaryAction,
          priority: event.priority,
        })
      }
    )
  }

  // 1. Auth: user.registered -> auth.welcome
  d.registerHandler('user.registered', 'connector.auth.welcome', async (event: EventEnvelope<Record<string, unknown>>) => {
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'auth.welcome',
      templateVariables: {
        userName: event.userName || event.payload.name || 'Learner',
      },
      eventId: event.id,
      eventType: event.event,
      category: 'security',
      priorityLevel: 'high',
      // Exactly one welcome email per learner, enforced by a unique index rather than
      // by a prior SELECT. The old check read `email_queue` and then inserted, so two
      // concurrent registrations both saw "none" and both queued one.
      idempotencyKey: `welcome:${event.userId}`,
    })
  })

  // Note: user.verified is decoupled from sending auth.verify_email (which sent a verification link).
  // Verification emails are delivered via Supabase Auth hook (/api/auth/send-email-hook).
  // user.verified is handled strictly as an in-app notification upon confirmation.

  // 3. Auth: password.reset_requested -> auth.password_reset
  d.registerHandler('password.reset_requested', 'connector.auth.password_reset', async (event: EventEnvelope<Record<string, unknown>>) => {
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'auth.password_reset',
      templateVariables: {
        userName: event.userName || 'Learner',
        resetUrl: event.payload.resetUrl || `${process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || BRAND.siteUrl}/auth/reset-password`,
      },
      eventId: event.id,
      eventType: event.event,
      category: 'security',
      priorityLevel: 'critical',
    })
  })

  // 4. Learning: module.completed -> learning.module_complete
  d.registerHandler('module.completed', 'connector.learning.module_complete', async (event: EventEnvelope<Record<string, unknown>>) => {
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'learning.module_complete',
      templateVariables: {
        userName: event.userName || 'Learner',
        moduleName: event.payload.moduleName || 'Module',
        moduleSlug: event.payload.moduleSlug || 'foundations',
      },
      eventId: event.id,
      eventType: event.event,
      category: 'learning',
      priorityLevel: 'medium',
      // One email per completed module (the event id is per learner per module), decided by the
      // email_queue unique index. Without a key the processor's (user, template, event type)
      // lookup lets the first module's email suppress every later module's.
      idempotencyKey: `module-completed:${event.id}`,
    })
  })

  // 5. Achievement: badge.earned -> achievement.badge_earned
  d.registerHandler('badge.earned', 'connector.achievement.badge_earned', async (event: EventEnvelope<Record<string, unknown>>) => {
    // Badges earned together share one email: the first one names the others.
    if (event.payload.sendEmail === false) return
    const otherBadges = (event.payload.otherBadges ?? []) as Array<{ key: string }>
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'achievement.badge_earned',
      templateVariables: {
        userName: event.userName || 'Learner',
        badgeName: event.payload.badgeName,
        badgeDescription: event.payload.badgeDescription,
        badgeIcon: event.payload.badgeIcon || '🏅',
        otherBadges: event.payload.otherBadges,
        // Share links only for a public portfolio (Growth R5 B4).
        portfolioUrl:
          event.payload.isPortfolioPublic === true && typeof event.payload.username === 'string' && event.payload.username
            ? `${(process.env.LEARNER_SITE_URL || BRAND.siteUrl).replace(/\/$/, '')}/p/${encodeURIComponent(event.payload.username)}`
            : null,
      },
      eventId: event.id,
      eventType: event.event,
      category: 'achievements',
      priorityLevel: 'medium',
      // One email per badge (the event id is per learner per badge), decided by the email_queue
      // unique index rather than the (user, template, event type) lookup. The other badges are
      // part of the key: a learner who earns one again must still hear about the new ones.
      idempotencyKey: ['badge-earned:' + event.id, ...otherBadges.map(({ key }) => key)].join('+'),
    })
  })

  // 6. Achievement: xp.level_up -> achievement.level_up
  d.registerHandler('xp.level_up', 'connector.achievement.level_up', async (event: EventEnvelope<Record<string, unknown>>) => {
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'achievement.level_up',
      templateVariables: {
        userName: event.userName || 'Learner',
        newLevel: event.payload.newLevel,
        levelTitle: event.payload.levelTitle || 'PM',
        totalXp: event.payload.totalXp,
      },
      eventId: event.id,
      eventType: event.event,
      category: 'achievements',
      priorityLevel: 'high',
      // One email per level reached (the event id is per learner per level), same as above.
      idempotencyKey: `level-up:${event.id}`,
    })
  })

  // 7. Achievement: certificate.generated -> achievement.certificate
  d.registerHandler('certificate.generated', 'connector.achievement.certificate', async (event: EventEnvelope<Record<string, unknown>>) => {
    // One email per certificate, decided by the email_queue unique index. Without a key
    // the processor falls back to a (user, template, event type) SELECT, which lets an
    // earlier module-certificate email suppress the full-curriculum one and is not
    // race-safe.
    const certificateCode = event.payload.certificateCode
    const idempotencyKey =
      typeof certificateCode === 'string' && certificateCode.length > 0
        ? `certificate:${certificateCode}`
        : undefined
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'achievement.certificate',
      templateVariables: {
        userName: event.userName || 'Learner',
        certificateCode: event.payload.certificateCode,
        verificationUrl: event.payload.verificationUrl || `${process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || BRAND.siteUrl}/verify/${event.payload.certificateCode}`,
      },
      eventId: event.id,
      eventType: event.event,
      category: 'certificates',
      priorityLevel: 'high',
      idempotencyKey,
    })
  })

  // 8. Achievement: portfolio.published -> achievement.portfolio_published
  d.registerHandler('portfolio.published', 'connector.achievement.portfolio_published', async (event: EventEnvelope<Record<string, unknown>>) => {
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'achievement.portfolio_published',
      templateVariables: {
        userName: event.userName || 'Learner',
        username: event.payload.username,
        portfolioUrl: event.payload.portfolioUrl || `${process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || BRAND.siteUrl}/p/${event.payload.username}`,
      },
      eventId: event.id,
      eventType: event.event,
      category: 'portfolio',
      priorityLevel: 'medium',
    })
  })

  // 9. Achievement: fellow.granted -> achievement.fellow_granted
  d.registerHandler('fellow.granted', 'connector.achievement.fellow_granted', async (event: EventEnvelope<Record<string, unknown>>) => {
    // The grant path tolerates a users row without an email; there is no one to send to then.
    if (!event.userEmail) return
    const username = typeof event.payload.username === 'string' ? event.payload.username : null
    const origin = process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || BRAND.siteUrl
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'achievement.fellow_granted',
      templateVariables: {
        userName: event.userName || 'Learner',
        username,
        portfolioUrl:
          event.payload.portfolioUrl ||
          (username ? `${origin}/p/${encodeURIComponent(username)}` : `${origin}${PORTFOLIO_SETTINGS_HREF}`),
      },
      eventId: event.id,
      eventType: event.event,
      category: 'achievements',
      priorityLevel: 'high',
      // One Fellow email per grant (the event id is per grant), decided by the email_queue unique
      // index: a retried dispatch is deduplicated, a re-grant after a revoke is emailed again.
      idempotencyKey: `fellow-granted:${event.id}`,
    })
  })

  // Growth R5 B5: capstone.reviewed (published) -> achievement.capstone_published
  d.registerHandler('capstone.reviewed', 'connector.achievement.capstone_published', async (event: EventEnvelope<Record<string, unknown>>) => {
    // Every other review gets `learning.capstone_reviewed` below, so a review sends one email.
    if (event.payload.isPublished !== true || !wantsReviewEmail(event)) return
    const submissionId = typeof event.payload.submissionId === 'string' ? event.payload.submissionId : ''
    if (!submissionId) return
    const origin = process.env.LEARNER_SITE_URL?.replace(/\/$/, '') || BRAND.siteUrl
    const username = typeof event.payload.username === 'string' ? event.payload.username : ''
    const moduleSlug = typeof event.payload.moduleSlug === 'string' ? event.payload.moduleSlug : ''
    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'achievement.capstone_published',
      templateVariables: {
        userName: event.userName || 'Learner',
        moduleTitle: event.payload.moduleTitle || 'your module',
        // The case study's own title, for the share text (the page and notification quote it too).
        capstoneTitle: (moduleSlug && getCapstoneDefinition(moduleSlug, capstoneBriefVersion(event.payload))?.title) || null,
        portfolioUrl:
          username && event.payload.isPortfolioPublic === true ? `${origin}/p/${encodeURIComponent(username)}` : null,
        // Growth R5 B13b: the capstone's own public page, shared and opened from the email.
        casePageUrl:
          username && moduleSlug && event.payload.isPortfolioPublic === true
            ? `${origin}${capstoneSharePath(username, moduleSlug)}`
            : null,
        capstoneUrl: moduleSlug ? `${origin}/capstones/${encodeURIComponent(moduleSlug)}` : `${origin}/capstones`,
        feedback: typeof event.payload.feedback === 'string' ? event.payload.feedback : '',
      },
      eventId: event.id,
      eventType: event.event,
      category: 'achievements',
      priorityLevel: 'medium',
      // One email per published version, however often the review is retried.
      idempotencyKey: `capstone-published-email-${submissionId}${event.payload.revisionCount ? `-r${event.payload.revisionCount}` : ''}`,
    })
  })

  // AG-27: capstone.reviewed (not public) -> learning.capstone_reviewed transactional notification
  d.registerHandler('capstone.reviewed', 'connector.learning.capstone_reviewed', async (event: EventEnvelope<Record<string, unknown>>) => {
    if (event.payload.isPublished === true || !wantsReviewEmail(event)) return
    const submissionId = typeof event.payload.submissionId === 'string' ? event.payload.submissionId : ''
    if (!submissionId) return
    const moduleSlug = typeof event.payload.moduleSlug === 'string' ? event.payload.moduleSlug : ''
    const action = typeof event.payload.action === 'string' ? event.payload.action : (event.payload.isPublished ? 'approve' : 'reject')
    const feedback = typeof event.payload.feedback === 'string' ? event.payload.feedback : ''

    await enqueueNotificationItem({
      userId: event.userId,
      toEmail: event.userEmail,
      toName: event.userName,
      channel: 'email',
      templateKey: 'learning.capstone_reviewed',
      templateVariables: {
        userName: event.userName || 'Learner',
        moduleName: event.payload.moduleTitle || (moduleSlug && getCapstoneDefinition(moduleSlug)?.moduleTitle) || 'Product Management Capstone',
        moduleSlug,
        action,
        feedback,
      },
      eventId: event.id,
      eventType: event.event,
      category: 'learning',
      priorityLevel: 'medium',
      idempotencyKey: `capstone-reviewed-email-${submissionId}-${event.payload.revisionCount || 0}`,
    })
  })
}
