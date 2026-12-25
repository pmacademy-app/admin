import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'
import { lessonPath } from '@/lib/curriculum/lesson-url'

/**
 * Lifecycle emails (Growth R5 / B10), replacing the generic Welcome template the first
 * sequences used to share. Each sequence has its own copy; the two comeback sequences also carry
 * the learner's own next step toward their proof (selectProofNextStep), when there is one.
 */
export type LifecycleSequence =
  | 'lifecycle.d1_never_started'
  | 'lifecycle.d3_never_started'
  | 'lifecycle.d3_started_not_finished'
  | 'lifecycle.streak_broken'
  | 'lifecycle.streak_at_risk'
  | 'lifecycle.d7_never_started'
  | 'lifecycle.d14_never_started'
  | 'lifecycle.d30_never_started'

/** Lesson 1 of the curriculum ("What is Product Management?"), the one place a never-started learner is sent. */
const LESSON_ONE = { module: 'foundations', id: 'les_zoyq8a' } as const

const lessonOnePath = (campaign: string) =>
  `${lessonPath(LESSON_ONE.module, LESSON_ONE.id)}?utm_source=email&utm_medium=lifecycle&utm_campaign=${campaign}`

/** Path of the D+3 never-started button: straight to lesson 1, tagged so the click is attributable. */
export const D3_NEVER_STARTED_PATH = lessonOnePath('d3_never_started')

export interface LifecycleEmailProps {
  userName?: string
  sequence?: LifecycleSequence
  proofStepText?: string | null
  proofStepUrl?: string | null
  /** streak_at_risk only: the streak length, and the next lesson (absolute URL) when known. */
  currentStreak?: number
  lessonTitle?: string | null
  lessonUrl?: string | null
  appUrl?: string
  unsubscribeToken?: string
}

// The never-started emails have one job: a single button to lesson 1. No time figure: lesson 1 has
// no verified duration.
const COPY: Record<LifecycleSequence, { preview: string; heading: string; body: string; cta: string; path: string }> = {
  'lifecycle.d1_never_started': {
    preview: 'Start with what product management is',
    heading: 'Ready for your first lesson?',
    body: 'your account is ready, and lesson 1 is a good place to begin. It explains what product management is. Every lesson you finish builds toward a portfolio you can share.',
    cta: 'Start your first lesson',
    path: lessonOnePath('d1_never_started'),
  },
  'lifecycle.d3_never_started': {
    preview: 'Lesson 1 is one click away',
    heading: 'Your first lesson is waiting',
    body: 'lesson 1 is where every learner starts, and it covers what product management is.',
    cta: 'Open lesson 1',
    path: D3_NEVER_STARTED_PATH,
  },
  'lifecycle.d3_started_not_finished': {
    preview: 'Your progress is saved',
    heading: 'Pick up where you left off',
    body: 'you made a start, and your progress is saved. Finishing one lesson is enough for today.',
    cta: 'Continue learning',
    path: '/dashboard',
  },
  'lifecycle.streak_broken': {
    preview: 'One lesson today starts a new one',
    heading: 'Start a new streak today',
    body: 'your last streak ended, and that is fine. One lesson today starts a new one.',
    cta: 'Do one lesson',
    path: '/dashboard',
  },
  'lifecycle.streak_at_risk': {
    preview: 'One lesson today keeps it going',
    heading: 'Your streak needs one lesson today',
    body: 'finish one lesson before the day ends and your streak carries on.',
    cta: "Do today's lesson",
    path: '/dashboard',
  },
  'lifecycle.d7_never_started': {
    preview: 'You only need to do one lesson',
    heading: 'Start with just one lesson',
    body: 'you do not need a study plan to begin. Open lesson 1, read what product management is, and stop there if you like.',
    cta: 'Read lesson 1',
    path: lessonOnePath('d7_never_started'),
  },
  'lifecycle.d14_never_started': {
    preview: 'Lessons become work you can show',
    heading: 'Build work you can show',
    body: 'each lesson you finish builds toward a public portfolio, so you have product work to show and not only a course to mention. Lesson 1 is the first step.',
    cta: 'Take the first step',
    path: lessonOnePath('d14_never_started'),
  },
  'lifecycle.d30_never_started': {
    preview: 'The last email in this short series',
    heading: 'One last note about lesson 1',
    body: 'this is the last email in this short series about your first lesson. Maybe the timing was not right, and that is fine. Your account stays open, and lesson 1 is here when you want it.',
    cta: 'Open lesson 1',
    path: lessonOnePath('d30_never_started'),
  },
}

export const LifecycleEmail: React.FC<LifecycleEmailProps> = ({
  userName = 'Learner',
  sequence = 'lifecycle.d1_never_started',
  proofStepText = null,
  proofStepUrl = null,
  currentStreak,
  lessonTitle = null,
  lessonUrl = null,
  appUrl = BRAND.siteUrl,
  unsubscribeToken,
}) => {
  const copy = COPY[sequence] ?? COPY['lifecycle.d1_never_started']
  const isComeback = sequence === 'lifecycle.d3_started_not_finished' || sequence === 'lifecycle.streak_broken'
  const showProof = isComeback && proofStepText && proofStepUrl
  const isAtRisk = sequence === 'lifecycle.streak_at_risk'
  const heading = isAtRisk && currentStreak ? `Your ${currentStreak}-day streak needs one lesson today` : copy.heading
  const href = isAtRisk && lessonUrl ? lessonUrl : `${appUrl}${copy.path}`

  return (
    <EmailWrapper previewText={copy.preview} unsubscribeToken={unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>{heading}</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Hi {userName}, {copy.body}
      </p>
      {isAtRisk && lessonTitle ? (
        <p style={{ fontSize: '14px', color: '#171A17' }}>
          <strong>Next lesson:</strong> {lessonTitle}
        </p>
      ) : null}
      {showProof ? (
        <p style={{ fontSize: '14px', color: '#171A17' }}>
          <strong>Where you are:</strong> {proofStepText}{' '}
          <a href={proofStepUrl!} style={{ color: '#1F6B4E', fontWeight: 600 }}>
            Take the next step
          </a>
        </p>
      ) : null}
      <Button href={href}>{copy.cta}</Button>
    </EmailWrapper>
  )
}
