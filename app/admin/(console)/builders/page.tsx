import React from 'react'
import { BuildersWorkspace } from '@/components/admin/builders/BuildersWorkspace'
import {
  getBuilderDetail,
  getBuildersKpis,
  getBuildersPage,
  type BuilderDetailResult,
} from '@/lib/admin/builders-service'
import { getServerUser } from '@/lib/auth'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/builders')

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/**
 * Builders workspace: contributions from the public /builders form. Every filter lives in
 * the URL (status, type, from, to, q, sort, page) and `?id=` opens the drawer. The default
 * view is status=new, newest first. Opening a contribution is audited (builders.view).
 */
export default async function AdminBuildersPage({ searchParams }: PageProps) {
  const params = await searchParams
  const get = (key: string): string | undefined => {
    const value = params[key]
    return typeof value === 'string' ? value : undefined
  }

  const id = get('id')
  const [list, kpis] = await Promise.all([
    getBuildersPage({
      status: get('status'),
      type: get('type'),
      from: get('from'),
      to: get('to'),
      q: get('q'),
      sort: get('sort'),
      page: get('page'),
    }),
    getBuildersKpis(),
  ])

  let detail: BuilderDetailResult | null = null
  if (id) {
    const user = await getServerUser()
    detail = await getBuilderDetail(id, user ? { userId: user.id, email: user.email || 'unknown' } : null)
  }

  return <BuildersWorkspace list={list} kpis={kpis} detail={detail} />
}
