import { tabContext } from '@/components/admin/analytics/tab-data'
import type { AdminAnalyticsWorkspaceData } from '@/lib/admin/types'

const day = {
  date: '2026-12-01',
  label: '1 Dec',
  newUsers: 3,
  activeLearners: 9,
  returningLearners: 4,
  lessonsCompleted: 12,
  questionsAnswered: 40,
  capstonesSubmitted: 1,
}

/** A whole workspace for 24 Nov to 23 Dec 2026, India time. */
export const workspace = (over: Partial<AdminAnalyticsWorkspaceData> = {}): AdminAnalyticsWorkspaceData => ({
  tab: 'overview',
  range: {
    key: '30d',
    start: new Date('2026-11-23T18:30:00Z'),
    end: new Date('2026-12-23T06:00:00Z'),
    timeZone: 'Asia/Kolkata',
  },
  overview: {
    kpis: {
      totalUsers: 1301,
      activeLearners: 436,
      newUsers: 393,
      startedLearners: 894,
      lessonsCompleted: 3378,
      courseCompletionPct: 1.5,
      xpEarned: 126576,
      certificatesIssued: 101,
      trends: {
        totalUsers: 43.3,
        activeLearners: -5,
        newUsers: 29.7,
        startedLearners: 41.7,
        lessonsCompleted: 0,
        courseCompletionPct: null,
        xpEarned: 17.2,
        certificatesIssued: null,
      },
    },
    funnel: [{ key: 'signed_up', label: 'Signed up', count: 1301, pctOverall: 100 }],
    consolidatedSeries: [day],
  },
  learners: {
    dau: 108,
    wau: 233,
    mau: 440,
    newLearners: 263,
    returningLearners: 173,
    activeLearners: 436,
    totalUsers: 1301,
    levelDistribution: [
      { level: 1, label: 'Level 1 (Associate PM Trainee)', count: 1100, percentage: 84.6 },
      { level: 2, label: 'Level 2 (Junior PM)', count: 201, percentage: 15.4 },
    ],
    streakDistribution: [
      { bucket: '0 days', count: 1149 },
      { bucket: '1–3 days', count: 152 },
    ],
    growthSeries: [day],
  },
  learning: {
    totalLessonsCompleted: 3378,
    courseCompletionPct: 1.5,
    moduleCompletionPct: 46.8,
    quizStats: {
      questionsAnswered: 8436,
      correctAnswers: 6428,
      correctPct: 76.2,
      quizzesTaken: 3378,
      avgScorePct: 76.2,
      scoreDistribution: [{ range: '90–100%', count: 1832 }],
    },
    moduleDropOffs: [
      { slug: 'a', title: 'Foundations', order: 1, lessonCount: 10, learnersStarted: 894, learnersCompleted: 357, completionPct: 39.9, dropOffPct: 0 },
      { slug: 'b', title: 'Leadership', order: 6, lessonCount: 10, learnersStarted: 25, learnersCompleted: 2, completionPct: 8, dropOffPct: 93 },
    ],
    learningSeries: [day],
  },
  engagement: {
    streakDistribution: [
      { bucket: '0 days', count: 1149 },
      { bucket: '1–3 days', count: 152 },
    ],
    xpEarned: 1000,
    xpBySource: [
      { source: 'quiz_correct', label: 'Quiz answers', xp: 700, percentage: 70 },
      { source: 'theory_read', label: 'Lessons read', xp: 300, percentage: 30 },
    ],
    flashcardsInReview: 2698,
    activeFlashcardLearners: 676,
    dailyXpSeries: [{ date: '2026-12-01', label: '1 Dec', xp: 1000 }],
  },
  outcomes: {
    certificatesIssued: 101,
    capstonesSubmitted: 134,
    capstonesReviewed: 90,
    badgesAwarded: 875,
    publicPortfolios: 249,
    certificateSeries: [{ date: '2026-12-01', label: '1 Dec', count: 5 }],
  },
  ...over,
})

export const context = (over: Partial<AdminAnalyticsWorkspaceData> = {}) => tabContext(workspace(over))
