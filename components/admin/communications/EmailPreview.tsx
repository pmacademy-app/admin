'use client'

import * as React from 'react'
import { AdminLoadWarning } from '@/components/admin/ui/AdminLoadWarning'
import { AdminSkeleton } from '@/components/admin/ui/AdminSkeleton'
import type { CampaignContent } from '@/lib/admin/campaign'
import { apiPost } from '@/lib/api/client'
import { ApiRequestError, useSWR } from '@/lib/api/hooks'
import type { WeeklyText } from '@/lib/growth/weekly-email-text'
import { cn } from '@/lib/utils'

/** Shows email HTML the way a mail client would. The sandbox keeps scripts and links inside it dead. */
export function EmailFrame({ html, className }: { html: string; className?: string }) {
  return (
    <iframe
      title="Email preview"
      srcDoc={html}
      sandbox=""
      className={cn('block h-96 w-full rounded-lg border border-admin-border bg-white', className)}
    />
  )
}

interface PreviewAnswer {
  data: { subject: string; html: string }
  /** Says when the preview is not what learners would get. */
  notice?: string
}

async function loadPreview(templateKey: string, content?: CampaignContent, weeklyText?: WeeklyText): Promise<PreviewAnswer> {
  const result = await apiPost<PreviewAnswer>('/api/admin/emails/preview', {
    template_key: templateKey,
    ...(content && { content }),
    ...(weeklyText && { weekly_text: weeklyText }),
  })
  if (!result.ok) throw new ApiRequestError(result.error)
  return result.data
}

/** The email of a template with example values. Another `version` loads it again. */
export function EmailPreview({
  templateKey,
  version,
  content,
  weeklyText,
}: {
  templateKey: string
  version?: string | null
  /** The text of a campaign, in place of the example text. */
  content?: CampaignContent
  /** The words of a weekly email, saved or not. */
  weeklyText?: WeeklyText
}) {
  const { data, error, mutate } = useSWR(
    ['email-preview', templateKey, version, JSON.stringify([content, weeklyText])],
    () => loadPreview(templateKey, content, weeklyText),
    // The old preview stays while a changed text loads.
    { revalidateOnFocus: false, shouldRetryOnError: false, keepPreviousData: true }
  )

  if (error) return <AdminLoadWarning message="The preview could not be loaded." onRetry={() => void mutate()} />
  if (!data) return <AdminSkeleton className="h-96" />
  return (
    <div className="space-y-2">
      <p className="text-xs text-admin-fg-muted">
        Subject: <span className="font-medium text-admin-fg">{data.data.subject}</span>
      </p>
      {data.notice && <p className="text-xs text-admin-warning">{data.notice}</p>}
      <EmailFrame html={data.data.html} />
    </div>
  )
}
