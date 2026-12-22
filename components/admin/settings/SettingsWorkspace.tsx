'use client'

import React, { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Bell, BookOpen, Flag, Mail, Settings, Sliders, UserCheck } from 'lucide-react'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminErrorState } from '@/components/admin/ui/AdminErrorState'
import { AdminPageHeader } from '@/components/admin/ui/AdminPageHeader'
import { AdminTabPanel, AdminTabs, type AdminTabItem } from '@/components/admin/ui/AdminTabs'
import { EmailSettingsSection } from '@/components/admin/settings/EmailSettingsSection'
import { FeatureFlagsSection } from '@/components/admin/settings/FeatureFlagsSection'
import { LearningSettingsSection } from '@/components/admin/settings/LearningSettingsSection'
import { NotificationSettingsSection } from '@/components/admin/settings/NotificationSettingsSection'
import { OnboardingSettingsSection } from '@/components/admin/settings/OnboardingSettingsSection'
import { ProductSettingsSection } from '@/components/admin/settings/ProductSettingsSection'
import { accessQuestion, type AccessQuestion } from '@/components/admin/settings/access-question'
import { useLeaveGuard } from '@/components/admin/settings/use-leave-guard'
import {
  useSettingsForms,
  type FormSection,
  type FormSettings,
  type SaveOutcome,
} from '@/components/admin/settings/use-settings-forms'
import type { AdminFeatureFlag } from '@/lib/admin/feature-flags'
import type { LearningSettings, SettingsSectionKey } from '@/lib/admin/types'
import { apiGet, apiPatch } from '@/lib/api/client'

export type SettingsDataMap = FormSettings & { 'feature-flags': AdminFeatureFlag[] }

export interface SettingsWorkspaceProps {
  data: SettingsDataMap
  /** Sections the server could not read. Their `data` is placeholder defaults. */
  failedSections?: SettingsSectionKey[]
}

const TABS: AdminTabItem<SettingsSectionKey>[] = [
  { id: 'product', label: 'Product', icon: <Sliders /> },
  { id: 'learning', label: 'Learning', icon: <BookOpen /> },
  { id: 'email', label: 'Email', icon: <Mail /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell /> },
  { id: 'onboarding', label: 'Onboarding', icon: <UserCheck /> },
  { id: 'feature-flags', label: 'Feature flags', icon: <Flag /> },
]
const TABS_ID = 'settings'

/** Shows another section without loading the page again, so unsaved edits stay. */
function openSection(section: SettingsSectionKey) {
  window.history.pushState(null, '', `?section=${section}`)
}

/**
 * Sends the edits with the values they were based on, so the server refuses to undo what
 * another admin saved meanwhile.
 */
async function saveSection(
  section: FormSection,
  changes: Record<string, unknown>,
  baseline: object
): Promise<SaveOutcome> {
  const url = `/api/admin/settings?section=${section}`
  // Tells the server the form was loaded from the XP values learners really get.
  const proof = section === 'learning' ? { xpFormVersion: (baseline as LearningSettings).xpFormVersion } : {}
  const result = await apiPatch<{ data: object; changed: string[]; learnerCachePurged: boolean }>(url, {
    ...changes,
    ...proof,
    baseline,
  })
  if (result.ok) return { status: 'saved', ...result.data }
  if (result.error.code === 'CONFLICT') {
    const latest = await apiGet<{ data: object }>(url)
    if (latest.ok) return { status: 'conflict', latest: latest.data.data }
  }
  return { status: 'failed', message: result.error.message }
}

export function SettingsWorkspace({ data, failedSections = [] }: SettingsWorkspaceProps) {
  const router = useRouter()
  const requested = useSearchParams().get('section')
  const active = TABS.find((tab) => tab.id === requested)?.id ?? 'product'

  const forms = useSettingsForms(data, saveSection)
  const isUnsaved = (id: SettingsSectionKey) => id in forms && forms[id as FormSection].isDirty
  const { leavingTo, stay } = useLeaveGuard(TABS.some((tab) => isUnsaved(tab.id)))

  const [isAsking, setIsAsking] = useState(false)
  // Kept while the dialog is open: the changes it is about are gone once they are saved.
  const [question, setQuestion] = useState<AccessQuestion>({ title: '' })
  const askOrSaveProduct = async () => {
    const needed = accessQuestion(forms.product.changes)
    if (!needed) return forms.product.save()
    setQuestion(needed)
    setIsAsking(true)
  }

  const [flags, setFlags] = useState(data['feature-flags'])
  const [loadedFlags, setLoadedFlags] = useState(flags)
  if (data['feature-flags'] !== loadedFlags) {
    setLoadedFlags(data['feature-flags'])
    setFlags(data['feature-flags'])
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Settings"
        description="How the learner site behaves: access, XP, email, onboarding and feature flags."
        icon={Settings}
      />
      <AdminTabs
        label="Settings sections"
        idBase={TABS_ID}
        active={active}
        // Every section is an entry in the browser history, so arrow keys only move focus.
        activation="manual"
        onChange={(section) => {
          if (section !== active) openSection(section)
        }}
        tabs={TABS.map((tab) => ({ ...tab, marker: isUnsaved(tab.id) ? 'Unsaved changes' : undefined }))}
      />
      <AdminTabPanel idBase={TABS_ID} id={active}>
        {failedSections.includes(active) ? (
          // Never the form: saving its defaults would overwrite the stored values.
          <AdminErrorState
            title="These settings could not be loaded"
            description="The saved values are unchanged. You can edit them once they load."
          />
        ) : (
          // The margin keeps the field in focus clear of the save bar over the bottom of the page.
          <div className="[&_:is(input,textarea)]:scroll-mb-44 md:[&_:is(input,textarea)]:scroll-mb-28">
            {active === 'product' && <ProductSettingsSection form={{ ...forms.product, save: askOrSaveProduct }} />}
            {active === 'learning' && <LearningSettingsSection form={forms.learning} />}
            {active === 'email' && <EmailSettingsSection form={forms.email} />}
            {active === 'notifications' && <NotificationSettingsSection />}
            {active === 'onboarding' && <OnboardingSettingsSection form={forms.onboarding} />}
            {active === 'feature-flags' && (
              <FeatureFlagsSection
                flags={flags}
                onChange={(changed) =>
                  setFlags((all) => all.map((flag) => (flag.key === changed.key ? changed : flag)))
                }
              />
            )}
          </div>
        )}
      </AdminTabPanel>
      <AdminConfirmDialog {...question} open={isAsking} onOpenChange={setIsAsking} onConfirm={forms.product.save} />
      <AdminConfirmDialog
        open={leavingTo !== null}
        onOpenChange={stay}
        title="Leave without saving?"
        description="Your unsaved changes on this page will be lost."
        confirmLabel="Leave"
        cancelLabel="Stay"
        tone="danger"
        onConfirm={() => {
          if (leavingTo) router.push(leavingTo)
        }}
      />
    </div>
  )
}
