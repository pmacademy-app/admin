import React from 'react'
import { redirect } from 'next/navigation'
import { AdminConsoleService } from '@/lib/admin/service'
import { UsersWorkspace } from '@/components/admin/users/UsersWorkspace'
import { parseUserFilters } from '@/lib/admin/users-aggregation'
import { getUserProofSummary } from '@/lib/admin/user-proof-service'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/users')

const PAGE_SIZE = 25

type SearchParams = Record<string, string | string[] | undefined>

interface PageProps {
  searchParams: Promise<SearchParams>
}

/** Two loads, because the portfolio state has its own error message in the drawer. */
async function loadSelected(userId: string | null) {
  if (!userId) return { userId, detail: null, failed: false, proof: null }
  const [detail, proof] = await Promise.all([
    AdminConsoleService.getUserDetailData(userId).then(
      (value) => ({ value, failed: false }),
      (error: unknown) => {
        console.error('[admin] user details failed', error)
        return { value: null, failed: true }
      }
    ),
    getUserProofSummary(userId),
  ])
  return { userId, detail: detail.value, failed: detail.failed, proof }
}

/** The same address with another page number, for a page past the end of a shorter list. */
function hrefForPage(params: SearchParams, page: number): string {
  const next = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (typeof value === 'string') next.set(key, value)
  next.set('page', String(page))
  return `/admin/users?${next}`
}

export default async function AdminUsersPage({ searchParams }: PageProps) {
  const params = await searchParams
  const text = (key: string) => {
    const value = params[key]
    return typeof value === 'string' ? value : ''
  }
  const page = Math.max(1, parseInt(text('page'), 10) || 1)

  const [list, kpis, selected] = await Promise.all([
    AdminConsoleService.getUsersOverview(PAGE_SIZE, text('search'), parseUserFilters(params), page),
    AdminConsoleService.getUsersKpis(),
    loadSelected(text('userId') || null),
  ])
  if (list.users.length === 0 && list.total > 0) redirect(hrefForPage(params, Math.ceil(list.total / PAGE_SIZE)))

  return (
    <UsersWorkspace
      users={list.users}
      total={list.total}
      loadFailed={Boolean(list.failed)}
      page={page}
      pageSize={PAGE_SIZE}
      kpis={kpis}
      selected={selected}
    />
  )
}
