'use client'

import * as React from 'react'
import { diffSettings, parseSettingsChange } from '@/lib/admin/settings-schema'
import type { EmailSettings, LearningSettings, OnboardingSettings, ProductSettings } from '@/lib/admin/types'

/** The sections with something to edit, and what each one stores. */
export interface FormSettings {
  product: ProductSettings
  learning: LearningSettings
  email: EmailSettings
  onboarding: OnboardingSettings
}
export type FormSection = keyof FormSettings

/** A number box holds the typed text, so an empty box is not a 0. */
export type Editing<T> = { [K in keyof T]: NonNullable<T[K]> extends number ? T[K] | string : T[K] }

export interface SavedChange {
  key: string
  before: unknown
  after: unknown
}

export type SaveOutcome =
  | { status: 'saved'; data: object; changed: string[]; learnerCachePurged: boolean }
  /** Another admin saved the section first. `latest` is what is stored now. */
  | { status: 'conflict'; latest: object }
  | { status: 'failed'; message: string }

export type SaveNotice =
  | { status: 'saved'; changes: SavedChange[]; learnerCachePurged: boolean }
  /** `theirs` is what the other admin changed, `edits` what this form would save over it. */
  | { status: 'conflict'; theirs: SavedChange[]; edits: Record<string, unknown> }
  | { status: 'failed'; message: string }

export interface SectionForm<T extends object> {
  section: FormSection
  values: Editing<T>
  /** The edited settings as they would be saved, without the ones that are back at the saved value. */
  changes: Record<string, unknown>
  /** What is wrong with each changed setting, by its key. */
  errors: Record<string, string>
  isDirty: boolean
  isSaving: boolean
  notice: SaveNotice | undefined
  set: (changes: Partial<Editing<T>>) => void
  save: () => Promise<void>
  /** Back to the last saved values. */
  reset: () => void
}

type Draft = Record<string, unknown>
type PerSection<T> = Partial<Record<FormSection, T>>

/** The edits as they would be stored. Text that is not a number stays invalid instead of becoming 0. */
function toStored(saved: object, draft: Draft): Draft {
  const stored = saved as Draft
  return Object.fromEntries(
    Object.entries(draft).map(([key, value]) => {
      if (typeof stored[key] !== 'number' || typeof value !== 'string') return [key, value]
      return [key, value.trim() === '' ? Number.NaN : Number(value)]
    })
  )
}

function inspect(section: FormSection, saved: object, draft: Draft) {
  const stored = toStored(saved, draft)
  const changes: Draft = {}
  const errors: Record<string, string> = {}
  for (const key of Object.keys(diffSettings(saved, stored))) {
    changes[key] = stored[key]
    const parsed = parseSettingsChange(section, { [key]: stored[key] }, saved)
    if (!parsed.ok) errors[key] = parsed.error
  }
  return { changes, errors }
}

function changesOf(keys: string[], before: Draft, after: Draft): SavedChange[] {
  return keys.map((key) => ({ key, before: before[key], after: after[key] }))
}

/**
 * The unsaved edits of every section, kept above the sections so switching between them loses
 * nothing. "Saved" is what the server last confirmed, which is where Reset goes back to and
 * what the next save says it was based on.
 */
export function useSettingsForms(
  loaded: FormSettings,
  onSave: (section: FormSection, changes: Draft, baseline: object) => Promise<SaveOutcome>
) {
  const [saved, setSaved] = React.useState(loaded)
  const [drafts, setDrafts] = React.useState<PerSection<Draft>>({})
  const [notices, setNotices] = React.useState<PerSection<SaveNotice>>({})
  const [saving, setSaving] = React.useState<FormSection | null>(null)

  // The page was loaded again: its values are newer than the ones a save answered with.
  const [lastLoaded, setLastLoaded] = React.useState(loaded)
  if (loaded !== lastLoaded) {
    setLastLoaded(loaded)
    setSaved(loaded)
  }

  function formOf<S extends FormSection>(section: S): SectionForm<FormSettings[S]> {
    const current = saved[section]
    const draft = drafts[section] ?? {}
    const { changes, errors } = inspect(section, current, draft)

    const save = async () => {
      setSaving(section)
      const outcome = await onSave(section, changes, current)
      setSaving(null)
      const setNotice = (notice: SaveNotice) => setNotices((all) => ({ ...all, [section]: notice }))
      if (outcome.status === 'failed') {
        setNotice(outcome)
        return
      }

      const before = current as unknown as Draft
      const after: Draft = { ...before, ...(outcome.status === 'saved' ? outcome.data : outcome.latest) }
      setSaved((all) => ({ ...all, [section]: after }))
      if (outcome.status === 'conflict') {
        // The edits stay, now on top of the newer values: saving again replaces those knowingly.
        const theirs = changesOf(Object.keys(diffSettings(before, after)), before, after)
        setNotice({ status: 'conflict', theirs, edits: changes })
        return
      }
      setDrafts((all) => ({ ...all, [section]: undefined }))
      setNotice({
        status: 'saved',
        learnerCachePurged: outcome.learnerCachePurged,
        changes: changesOf(outcome.changed, before, after),
      })
    }

    return {
      section,
      values: { ...current, ...draft } as unknown as Editing<FormSettings[S]>,
      changes,
      errors,
      isDirty: Object.keys(changes).length > 0,
      isSaving: saving === section,
      notice: notices[section],
      set: (edits) => {
        setDrafts((all) => ({ ...all, [section]: { ...all[section], ...edits } }))
        setNotices((all) => ({ ...all, [section]: undefined }))
      },
      save,
      reset: () => {
        setDrafts((all) => ({ ...all, [section]: undefined }))
        setNotices((all) => ({ ...all, [section]: undefined }))
      },
    }
  }

  return {
    product: formOf('product'),
    learning: formOf('learning'),
    email: formOf('email'),
    onboarding: formOf('onboarding'),
  }
}
