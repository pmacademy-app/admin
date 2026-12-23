'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { FIELD_ROW } from '@/components/admin/system/SystemFilterBar'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminDatePicker } from '@/components/admin/ui/AdminDatePicker'
import { AdminField } from '@/components/admin/ui/AdminField'
import { formatDateKey, pluralize } from '@/lib/admin/format'
import type { RunDigestResult } from '@/lib/admin/security-digest/job'
import { apiPost } from '@/lib/api/client'
import { cn } from '@/lib/utils'

type Generated = Extract<RunDigestResult, { status: 'ok' }>

const ALERT_WORDS: Record<Generated['webhook'], string> = {
  sent: 'The alert was sent.',
  not_configured: 'No alert was sent, because no alert webhook is set up.',
  failed: 'The alert could not be delivered.',
  skipped_no_findings: 'There was nothing to alert about.',
  skipped_already_sent: 'The alert for this day had already gone out, so it was not sent again.',
  skipped_manual_run: 'No alert was sent. The nightly run still sends its own.',
}

const NOTIFY_WORDS: Partial<Record<Generated['notified'], string>> = {
  sent: 'Every admin got a notification.',
  no_admins: 'No admin could be notified.',
  failed: 'The admins could not be notified.',
}

function whatHappened({ findings, webhook, notified }: Generated): string {
  return [pluralize(findings, 'finding') + '.', ALERT_WORDS[webhook], NOTIFY_WORDS[notified]].filter(Boolean).join(' ')
}

/** Choosing a day to look at, and generating its summary again without waiting for the night. */
export function SecurityDigestControls({
  defaultDay,
  maxDay,
  savedDays,
}: {
  defaultDay: string
  maxDay: string
  /** Days that already have a summary, which a new run replaces. */
  savedDays: string[]
}) {
  const router = useRouter()
  const [day, setDay] = useState(defaultDay)
  const [shownDay, setShownDay] = useState(defaultDay)
  const [isAsking, setIsAsking] = useState(false)
  const [sendsAlert, setSendsAlert] = useState(false)
  const [generated, setGenerated] = useState<Generated | null>(null)
  const isValid = day !== '' && day <= maxDay

  // Another day opened. The result of a run stays while its own day is on screen.
  if (defaultDay !== shownDay) {
    setShownDay(defaultDay)
    setDay(defaultDay)
    if (generated && generated.day !== defaultDay) setGenerated(null)
  }

  const generate = async () => {
    setGenerated(null)
    const response = await apiPost<{ result: RunDigestResult }>('/api/admin/security/digest', { day, force: sendsAlert })
    if (!response.ok) return response
    const { result } = response.data
    if (result.status === 'not_set_up') {
      return { error: `The security check is not set up in this database. Apply the migration ${result.migration} first.` }
    }
    setGenerated(result)
    router.push(`/admin/security?day=${result.day}`)
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <form
        className={cn('flex flex-wrap gap-2', FIELD_ROW)}
        onSubmit={(event) => {
          event.preventDefault()
          setGenerated(null)
          router.push(`/admin/security?day=${day}`)
        }}
      >
        <AdminField label="Day" className="w-44">
          <AdminDatePicker value={day} max={maxDay} onValueChange={setDay} />
        </AdminField>
        <AdminButton type="submit" disabled={!isValid}>
          Show
        </AdminButton>
        <AdminButton
          icon={RefreshCw}
          disabled={!isValid}
          onClick={() => {
            setSendsAlert(false)
            setIsAsking(true)
          }}
        >
          Generate now
        </AdminButton>
      </form>

      {generated && (
        <AdminAlert
          announce
          variant={generated.webhook === 'failed' || generated.notified === 'failed' ? 'warning' : 'success'}
          title={`Summary for ${formatDateKey(generated.day)} saved`}
          description={whatHappened(generated)}
        />
      )}

      <AdminConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={`Generate the summary for ${isValid ? formatDateKey(day) : 'this day'}?`}
        description={
          savedDays.includes(day)
            ? 'It replaces the summary saved for this day.'
            : 'It is saved here, next to the others.'
        }
        confirmLabel="Generate"
        onConfirm={generate}
      >
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-admin-fg">
          <input
            type="checkbox"
            checked={sendsAlert}
            onChange={(event) => setSendsAlert(event.target.checked)}
            className="mt-0.5 size-4 shrink-0 cursor-pointer accent-admin-accent"
          />
          <span>
            Also send the alert
            <span className="block text-xs leading-relaxed text-admin-fg-muted">
              Even if the alert for this day already went out. Admins also get a notification when the summary
              has a high finding.
            </span>
          </span>
        </label>
      </AdminConfirmDialog>
    </div>
  )
}
