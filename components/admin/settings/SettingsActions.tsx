'use client'

import React from 'react'
import { RotateCcw, Save } from 'lucide-react'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { SETTING_LABELS } from '@/components/admin/settings/setting-labels'
import type { FormSection, SaveNotice, SavedChange, SectionForm } from '@/components/admin/settings/use-settings-forms'
import { formatNumber, pluralize } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

/**
 * How long the learner site can keep using an old value when it was not told to drop its copy:
 * its settings cache lasts 60 seconds and each server keeps a value for up to 30 more.
 */
const LEARNER_SITE_DELAY = '2 minutes'

function settingValue(value: unknown): string | null {
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  return typeof value === 'number' ? formatNumber(value) : null
}

const settingName = (key: string) => SETTING_LABELS[key] ?? key

function changeInWords({ key, before, after }: SavedChange): string {
  const [from, to] = [settingValue(before), settingValue(after)]
  return from && to ? `${settingName(key)}: ${from} to ${to}` : settingName(key)
}

function whenItApplies(section: FormSection, learnerCachePurged: boolean): string {
  if (section === 'email') {
    return learnerCachePurged
      ? 'The next emails use the new value.'
      : `Email may go out with the old value for up to ${LEARNER_SITE_DELAY}.`
  }
  return learnerCachePurged
    ? 'Learners get the new value within a minute.'
    : `Learners may see the old value for up to ${LEARNER_SITE_DELAY}.`
}

type Conflict = Extract<SaveNotice, { status: 'conflict' }>

function ConflictAlert({ theirs, edits }: Conflict) {
  // Settings without a form have no name here, and nothing in this section to compare them with.
  const shown = theirs.filter(({ key }) => key in SETTING_LABELS)
  return (
    <AdminAlert
      announce
      variant="warning"
      title="Someone else changed these settings while you were editing. Your changes are not saved yet."
      description={
        <>
          {shown.length > 0 && (
            <>
              <p>They changed:</p>
              <ul>
                {shown.map((change) => {
                  const mine = settingValue(edits[change.key])
                  return (
                    <li key={change.key}>
                      {changeInWords(change)}
                      {mine && `. You have ${mine}`}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          <p>Save again to keep your changes, or choose Reset to drop them and use the values saved now.</p>
        </>
      }
    />
  )
}

function SaveNoticeAlert({ section, notice }: { section: FormSection; notice: SaveNotice }) {
  if (notice.status === 'conflict') return <ConflictAlert {...notice} />
  if (notice.status === 'failed') {
    return (
      <AdminAlert announce variant="danger" title={notice.message} description="Your edits are still in the form." />
    )
  }
  if (notice.changes.length === 0) {
    return <AdminAlert announce variant="info" title="Nothing changed. These values were already saved." />
  }
  return (
    <AdminAlert
      announce
      variant="success"
      title={`Saved. ${whenItApplies(section, notice.learnerCachePurged)}`}
      description={
        <ul>
          {notice.changes.map((change) => (
            <li key={change.key}>{changeInWords(change)}</li>
          ))}
        </ul>
      }
    />
  )
}

function statusLine(errors: string[], isDirty: boolean): string {
  if (errors.length === 1) return errors[0]
  if (errors.length > 1) return `Fix the ${pluralize(errors.length, 'marked setting')} to save.`
  return isDirty ? 'You have unsaved changes.' : 'All changes are saved.'
}

/**
 * The block below appears over the bottom of the page with the first edit, which can be where
 * the edited field is. Fields leave room for it with their scroll margin.
 */
function useFieldInView(isCovered: boolean) {
  React.useEffect(() => {
    const field = document.activeElement
    if (isCovered && field?.matches('input, textarea')) field.scrollIntoView?.({ block: 'nearest' })
  }, [isCovered])
}

/** Save and Reset for one section, with what the last save did. Stays in view while there are edits. */
export function SettingsActions<T extends object>({ form }: { form: SectionForm<T> }) {
  const errors = Object.values(form.errors)
  useFieldInView(form.isDirty)

  return (
    <div
      className={cn(
        'space-y-3',
        form.isDirty && 'sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 md:bottom-3'
      )}
    >
      {form.notice && <SaveNoticeAlert section={form.section} notice={form.notice} />}
      <div
        className={cn(
          'flex flex-wrap items-center justify-end gap-2 rounded-xl border border-admin-border bg-admin-surface px-4 py-3',
          form.isDirty && 'border-admin-border-strong shadow-popover'
        )}
      >
        <p
          id={`${form.section}-save-status`}
          role="status"
          className={cn(
            'mr-auto min-w-0 text-sm max-sm:basis-full',
            errors.length > 0 ? 'font-medium text-admin-danger' : 'text-admin-fg-muted'
          )}
        >
          {statusLine(errors, form.isDirty)}
        </p>
        <AdminButton icon={RotateCcw} keepsFocus disabled={!form.isDirty || form.isSaving} onClick={form.reset}>
          Reset
        </AdminButton>
        <AdminButton
          variant="primary"
          icon={Save}
          busy={form.isSaving}
          keepsFocus
          disabled={!form.isDirty || errors.length > 0}
          aria-describedby={`${form.section}-save-status`}
          onClick={() => void form.save()}
        >
          Save changes
        </AdminButton>
      </div>
    </div>
  )
}
