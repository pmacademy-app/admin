import { NextResponse } from 'next/server'
import { z } from 'zod'

import { CURRICULUM_MODULE_META } from '@/lib/admin/curriculum-meta'
import { buildIlikeOrFilter } from '@/lib/admin/search-filter'
import type { AdminSearchResponse, AdminSearchResultItem } from '@/lib/api/contracts/admin'
import { withRoute } from '@/lib/api/with-route'
import { fetchCurriculumData } from '@/lib/lesson-loader'
import { createServiceRoleClient } from '@/lib/supabase'

type SearchResults = AdminSearchResponse['results']
type Supabase = ReturnType<typeof createServiceRoleClient>

const MIN_QUERY_LENGTH = 2
const RESULTS_PER_CATEGORY = 5
const DESCRIPTION_LENGTH = 50

const searchQuery = z.object({
  q: z.string().trim().max(100, 'Keep the search under 100 characters.').default(''),
})

/** A read that failed must not look like a search that found nothing. */
function rowsOrThrow<T>({ data, error }: { data: unknown; error: unknown }): T[] {
  if (error) throw error
  return (data ?? []) as T[]
}

async function searchUsers(supabase: Supabase, query: string): Promise<AdminSearchResultItem[]> {
  const rows = rowsOrThrow<{
    id: string
    name: string | null
    email: string | null
    username: string | null
    is_admin: boolean | null
  }>(
    await supabase
      .from('users')
      .select('id, name, email, username, is_admin')
      .or(buildIlikeOrFilter(['name', 'email', 'username'], query))
      .limit(RESULTS_PER_CATEGORY)
  )
  return rows.map((user) => ({
    id: user.id,
    title: user.name || user.username || user.email?.split('@')[0] || 'User',
    subtitle: user.email || `@${user.username || 'user'}`,
    category: 'users',
    href: `/admin/users?search=${encodeURIComponent(user.email || user.name || user.id)}`,
    badge: user.is_admin ? 'Admin' : 'Learner',
  }))
}

async function searchCurriculum(query: string): Promise<AdminSearchResultItem[]> {
  const term = query.toLowerCase()
  const matches = (...values: string[]) => values.some((value) => value.toLowerCase().includes(term))

  const modules = Object.entries(CURRICULUM_MODULE_META)
    .filter(([slug, meta]) => matches(meta.name, slug))
    .map(([slug, { name, description }]): AdminSearchResultItem => {
      const summary = description.length > DESCRIPTION_LENGTH ? `${description.slice(0, DESCRIPTION_LENGTH)}…` : description
      return {
        id: `module-${slug}`,
        title: name,
        subtitle: `Module · ${summary}`,
        category: 'curriculum',
        href: `/admin/curriculum/${slug}`,
        badge: 'Module',
      }
    })

  const curriculum = await fetchCurriculumData()
  if (!curriculum) throw new Error('The curriculum could not be loaded')
  const lessons = curriculum.lessons
    .filter((lesson) => matches(lesson.title, lesson.slug))
    .map(
      (lesson): AdminSearchResultItem => ({
        id: `lesson-${lesson.slug}`,
        title: lesson.title,
        subtitle: `${CURRICULUM_MODULE_META[lesson.module]?.name || lesson.module} · Lesson ${lesson.order}`,
        category: 'curriculum',
        href: `/admin/curriculum/${lesson.module}/${lesson.slug}`,
        badge: 'Lesson',
      })
    )
  return [...modules, ...lessons].slice(0, RESULTS_PER_CATEGORY)
}

async function searchCertificates(supabase: Supabase, query: string): Promise<AdminSearchResultItem[]> {
  const rows = rowsOrThrow<{ id: string; certificate_code: string; learner_name: string | null; career_title: string | null }>(
    await supabase
      .from('certificates')
      .select('id, certificate_code, learner_name, career_title')
      .or(buildIlikeOrFilter(['certificate_code', 'learner_name', 'career_title'], query))
      .limit(RESULTS_PER_CATEGORY)
  )
  return rows.map((certificate) => ({
    id: certificate.id,
    title: certificate.certificate_code,
    subtitle: [certificate.learner_name, certificate.career_title].filter(Boolean).join(' · '),
    category: 'certificates',
    href: `/admin/achievements/certificates?cert=${encodeURIComponent(certificate.id)}`,
    badge: 'Certificate',
  }))
}

async function searchMessages(supabase: Supabase, query: string): Promise<AdminSearchResultItem[]> {
  const rows = rowsOrThrow<{ id: string; subject: string | null; name: string; email: string; status: string | null }>(
    await supabase
      .from('contact_messages')
      .select('id, subject, name, email, status')
      .or(buildIlikeOrFilter(['subject', 'name', 'email'], query))
      .limit(RESULTS_PER_CATEGORY)
  )
  return rows.map((message) => ({
    id: message.id,
    title: message.subject || 'Support message',
    subtitle: `${message.name} (${message.email})`,
    category: 'communications',
    href: '/admin/communications?tab=contact',
    badge: message.status || 'new',
  }))
}

function respond(query: string, results: SearchResults) {
  const total = Object.values(results).reduce((sum, items) => sum + items.length, 0)
  return NextResponse.json({ success: true, query, total, results } satisfies AdminSearchResponse)
}

/** GET /api/admin/search?q= : the header's quick search. Fails as a whole when any part fails. */
export const GET = withRoute(
  {
    actor: { allow: ['admin'] },
    operation: 'admin.search.get',
    domain: 'admin',
    summary: 'Unexpected failure in GET /api/admin/search',
    query: searchQuery,
    errorCode: 'ADMIN_SEARCH_FAILED',
    errorMessage: 'The search did not finish. Try again in a minute.',
  },
  async ({ query: { q } }) => {
    if (q.length < MIN_QUERY_LENGTH) {
      return respond(q, { users: [], curriculum: [], certificates: [], communications: [] })
    }
    const supabase = createServiceRoleClient()
    const [users, curriculum, certificates, communications] = await Promise.all([
      searchUsers(supabase, q),
      searchCurriculum(q),
      searchCertificates(supabase, q),
      searchMessages(supabase, q),
    ])
    return respond(q, { users, curriculum, certificates, communications })
  }
)
