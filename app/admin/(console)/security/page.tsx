import React from 'react'
import { ShieldCheck } from 'lucide-react'
import { SecurityDigestControls } from '@/components/admin/system/SecurityDigestControls'
import { SecurityDigestView } from '@/components/admin/system/SecurityDigestView'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { asDigestDb } from '@/lib/admin/security-digest/db'
import { loadDigestPageData, type DigestPageData } from '@/lib/admin/security-digest/read'
import { getAdminTimezone, isValidDay, localDay, previousDay } from '@/lib/admin/security-digest/time'
import { createServiceRoleClient } from '@/lib/supabase'
import { pageMetadata } from '@/lib/admin/navigation'

export const revalidate = 0
export const metadata = pageMetadata('/admin/security')

interface PageProps {
  searchParams: Promise<{ day?: string }>
}

async function load(day: string | null): Promise<DigestPageData> {
  try {
    return await loadDigestPageData(asDigestDb(createServiceRoleClient()), day)
  } catch (err) {
    console.error('[AdminSecurityPage] load failed:', err instanceof Error ? err.name : 'unknown')
    return { status: 'error' }
  }
}

/** One rule-based summary per day, written at night. Shows a day and the last 30. */
export default async function AdminSecurityPage({ searchParams }: PageProps) {
  const { day } = await searchParams
  const requestedDay = isValidDay(day) ? day : null
  const data = await load(requestedDay)

  const now = new Date()
  const timezone = getAdminTimezone()
  const shownDay = requestedDay ?? (data.status === 'ok' ? data.selected?.day : null) ?? previousDay(now, timezone)

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Security"
        description="A daily check for break-in attempts, abuse and risky admin changes, and what to do about each one."
        icon={ShieldCheck}
      />
      {data.status === 'ok' && (
        <SecurityDigestControls
          defaultDay={shownDay}
          maxDay={localDay(now, timezone)}
          savedDays={data.history.map((digest) => digest.day)}
        />
      )}
      <SecurityDigestView data={data} requestedDay={requestedDay} />
    </div>
  )
}
