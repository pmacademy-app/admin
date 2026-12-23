import React from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, BookOpen, ExternalLink, MessageSquare } from 'lucide-react'
import { AdminLessonPreview } from '@/components/admin/curriculum/AdminLessonPreview'
import { feedbackTag, lessonContents } from '@/components/admin/curriculum/lesson-text'
import { adminButtonClass } from '@/components/admin/ui/AdminButton'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminStatusBadge } from '@/components/admin/ui/AdminStatusBadge'
import { Fact, FactList, RecordList, RecordRow } from '@/components/admin/users/detail-rows'
import { formatDate, pluralize } from '@/lib/admin/format'
import type { AdminLessonDetail } from '@/lib/admin/types'
import { learnerUrl } from '@/lib/learner-url'

interface AdminLessonDetailViewProps {
  lesson: AdminLessonDetail
  prevLessonUrl: string | null
  nextLessonUrl: string | null
  /** Lessons in the whole course. */
  totalLessons: number
  /** Some learner numbers could not be read. The lesson itself is always there. */
  loadFailed?: boolean
  ratingsFailed?: boolean
}

function Rating({ lesson }: { lesson: AdminLessonDetail }) {
  if (lesson.clarityScore == null) return 'No ratings yet'
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {lesson.needsReview && <AdminStatusBadge status="needs_review" label="Rated low" tone="warning" />}
      {lesson.clarityScore.toFixed(1)} of 5
      {lesson.feedbackCount ? `, from ${pluralize(lesson.feedbackCount, 'rating')}` : ''}
    </span>
  )
}

export function AdminLessonDetailView({
  lesson,
  prevLessonUrl,
  nextLessonUrl,
  totalLessons,
  loadFailed = false,
  ratingsFailed = false,
}: AdminLessonDetailViewProps) {
  const unavailable = <span className="text-admin-fg-muted">Unavailable</span>
  const feedback = lesson.recentFeedback ?? []

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={lesson.title}
        description={`Lesson ${lesson.globalOrder} of ${totalLessons}, in module ${lesson.moduleNumber}: ${lesson.moduleName}`}
        icon={BookOpen}
        actions={
          <>
            {prevLessonUrl && (
              <Link href={prevLessonUrl} className={adminButtonClass({ size: 'sm' })}>
                <ArrowLeft aria-hidden="true" className="size-3.5" />
                Previous
              </Link>
            )}
            {nextLessonUrl && (
              <Link href={nextLessonUrl} className={adminButtonClass({ size: 'sm' })}>
                Next
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            )}
            <a
              href={learnerUrl(`/academy/${lesson.module}/${lesson.id}`)}
              target="_blank"
              rel="noopener noreferrer"
              className={adminButtonClass({ size: 'sm' })}
            >
              <ExternalLink aria-hidden="true" className="size-3.5" />
              Open on the learner site
            </a>
          </>
        }
      />

      {loadFailed && <AdminLoadWarning message="How learners did in this lesson could not be loaded" />}

      <div className="grid gap-4 lg:grid-cols-2">
        <AdminSection title="How learners did">
          <FactList>
            <Fact label="Finished by">
              {loadFailed
                ? unavailable
                : `${pluralize(lesson.completions, 'learner')}, ${lesson.completionPct.toFixed(1)}% of those who started the module`}
            </Fact>
            <Fact label="Quiz answers">{loadFailed ? unavailable : pluralize(lesson.questionsAnswered, 'answer')}</Fact>
            <Fact label="Correct answers">
              {loadFailed ? unavailable : lesson.quizAvgScore === null ? 'None yet' : `${lesson.quizAvgScore.toFixed(1)}%`}
            </Fact>
            <Fact label="Rating">
              {ratingsFailed ? unavailable : <Rating lesson={lesson} />}
            </Fact>
          </FactList>
        </AdminSection>

        <AdminSection title="About the lesson">
          <FactList>
            <Fact label="Contents">{lessonContents(lesson.types)}</Fact>
            <Fact label="Time">
              {lesson.estimatedReadingTime} min to read, {lesson.estimatedCompletionTime} min in all
            </Fact>
            <Fact label="Difficulty">{lesson.difficulty} of 5</Fact>
            {lesson.prerequisites.length > 0 && <Fact label="Builds on">{lesson.prerequisites.join(', ')}</Fact>}
            <Fact label="Lesson ID">
              <span className="font-mono">{lesson.id}</span>
            </Fact>
          </FactList>
        </AdminSection>
      </div>

      {feedback.length > 0 && (
        <AdminSection title="What learners said" description={`The newest ${feedback.length}`} icon={MessageSquare}>
          <RecordList>
            {feedback.map((item) => (
              <RecordRow
                key={item.id}
                title={item.comment || <span className="text-admin-fg-muted">No comment</span>}
                detail={item.tags.map(feedbackTag).join(', ')}
              >
                {item.rating} of 5, {formatDate(item.createdAt)}
              </RecordRow>
            ))}
          </RecordList>
        </AdminSection>
      )}

      <AdminLessonPreview blocks={lesson.blocks} lessonId={lesson.id} />
    </div>
  )
}
