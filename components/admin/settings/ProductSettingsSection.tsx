'use client'

import React from 'react'
import { DoorOpen } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminToggle } from '@/components/admin/ui/AdminToggle'
import { SettingRow } from '@/components/admin/settings/SettingRow'
import { SettingsActions } from '@/components/admin/settings/SettingsActions'
import { SETTING_LABELS } from '@/components/admin/settings/setting-labels'
import type { SectionForm } from '@/components/admin/settings/use-settings-forms'
import type { ProductSettings } from '@/lib/admin/types'

export function ProductSettingsSection({ form }: { form: SectionForm<ProductSettings> }) {
  return (
    <div className="space-y-4">
      <AdminSection
        title="Access to the learner site"
        description="Both switches change what learners see."
        icon={DoorOpen}
        bodyClassName="space-y-0"
      >
        <SettingRow
          label={SETTING_LABELS.maintenanceMode}
          description="When on, signed-in learners get a maintenance page instead of the site. Admins can still use everything."
        >
          <AdminToggle
            pressed={form.values.maintenanceMode}
            onPressedChange={(maintenanceMode) => form.set({ maintenanceMode })}
            disabled={form.isSaving}
          />
        </SettingRow>
        <SettingRow
          label={SETTING_LABELS.allowSignups}
          description="When off, nobody can create an account, by email or with Google. Existing learners can still sign in."
        >
          <AdminToggle
            pressed={form.values.allowSignups}
            onPressedChange={(allowSignups) => form.set({ allowSignups })}
            disabled={form.isSaving}
          />
        </SettingRow>
      </AdminSection>
      <SettingsActions form={form} />
    </div>
  )
}
