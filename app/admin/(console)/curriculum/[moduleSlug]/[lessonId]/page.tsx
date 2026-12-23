import React from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CurriculumService } from '@/lib/admin/curriculum-service'
import { pageMetadata } from '@/lib/admin/navigation'
import { fetchCurriculumData, getAdjacentLessons, getLessonMeta } from '@/lib/lesson-loader'
import { AdminLessonDetailView } from '@/components/admin/curriculum/AdminLessonDetailView'

export const revalidate = 0

interface PageProps {
  params: Promise<{ moduleSlug: string; lessonId: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  // From the curriculum file, which the page reads as well. Not from the database.
  const lesson = await getLessonMeta((await params).lessonId)
  return lesson ? { title: lesson.title } : pageMetadata('/admin/curriculum/*/*')
}

export default async function AdminLessonDetailPage({ params }: PageProps) {
  const { lessonId } = await params
  const { lesson, failed, ratingsFailed } = await CurriculumService.getLessonDetail(lessonId)
  if (!lesson) notFound()

  // Resolve prev/next URLs with the correct module slug for each adjacent
  // lesson (adjacent lessons can cross module boundaries).
  const [curriculum, { prevId, nextId }] = await Promise.all([
    fetchCurriculumData(),
    getAdjacentLessons(lessonId),
  ])
  const lessonById = new Map((curriculum?.lessons || []).map((l) => [l.id, l]))
  const prevModule = prevId ? lessonById.get(prevId)?.module : undefined
  const nextModule = nextId ? lessonById.get(nextId)?.module : undefined
  const prevLessonUrl = prevId && prevModule ? `/admin/curriculum/${prevModule}/${prevId}` : null
  const nextLessonUrl = nextId && nextModule ? `/admin/curriculum/${nextModule}/${nextId}` : null

  return (
    <AdminLessonDetailView
      lesson={lesson}
      prevLessonUrl={prevLessonUrl}
      nextLessonUrl={nextLessonUrl}
      totalLessons={curriculum?.lessons.length || 0}
      loadFailed={failed}
      ratingsFailed={ratingsFailed}
    />
  )
}