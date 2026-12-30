import React from 'react'
import type { AdminFeedbackItem } from '@/components/admin/moderation/FeedbackListView'
import { humanizeKey } from '@/lib/admin/format'
import { learnerUrl } from '@/lib/learner-url'

/** The words the learner pressed, from the lesson feedback widget on the learner site. */
const TAG_LABELS: Record<string, string> = {
  great_breakdown: 'Great breakdown',
  clear_and_actionable: 'Clear and actionable',
  too_technical: 'Too technical',
  confusing_example: 'Confusing example',
  pacing_too_fast: 'Pacing too fast',
  too_long: 'Too long',
  outdated: 'Outdated info',
  length_would_churn: 'So long they wanted to stop',
  length_would_not_churn: 'Length felt fine',
}

export const tagText = (tags: string[] = []) => tags.map((tag) => TAG_LABELS[tag] ?? humanizeKey(tag)).join(', ')

/** A lesson rating can come without words. */
export const noCommentText = (rating: number | null) => (rating === null ? 'No comment' : 'Rating only, no comment')

function PageLink({ path, children, label }: { path: string; children: React.ReactNode; label: string }) {
  return (
    <a
      href={learnerUrl(path)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label}, opens in a new tab`}
      className="font-semibold text-admin-accent hover:underline [overflow-wrap:anywhere]"
    >
      {children}
    </a>
  )
}

/** Which lesson it is about, or else the page it was sent from. */
export function FeedbackLesson({ item: { lesson, tags = [], pagePath } }: { item: AdminFeedbackItem }) {
  return (
    <div className="space-y-0.5 text-admin-fg-muted">
      {lesson ? (
        <>
          <p className="[overflow-wrap:anywhere]">
            Lesson:{' '}
            {lesson.path && lesson.title ? (
              <PageLink path={lesson.path} label={`Lesson ${lesson.title}`}>
                {lesson.title}
              </PageLink>
            ) : (
              lesson.id
            )}
          </p>
          {lesson.moduleName && <p>{lesson.moduleName}</p>}
        </>
      ) : (
        pagePath && (
          <p>
            Sent from{' '}
            <PageLink path={pagePath} label={`Page ${pagePath}`}>
              {pagePath}
            </PageLink>
          </p>
        )
      )}
      {tags.length > 0 && <p>{tagText(tags)}</p>}
    </div>
  )
}
