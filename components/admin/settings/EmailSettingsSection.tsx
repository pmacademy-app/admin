'use client'

import React from 'react'
import Link from 'next/link'
import { Mail, Send } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { NumberInput } from '@/components/admin/ui/NumberInput'
import { SettingRow } from '@/components/admin/settings/SettingRow'
import { SettingsActions } from '@/components/admin/settings/SettingsActions'
import { SETTING_LABELS } from '@/components/admin/settings/setting-labels'
import type { SectionForm } from '@/components/admin/settings/use-settings-forms'
import { SETTING_RANGES } from '@/lib/admin/settings-schema'
import type { EmailSettings } from '@/lib/admin/types'

export function EmailSettingsSection({ form }: { form: SectionForm<EmailSettings> }) {
  return (
    <div className="space-y-4">
      <AdminSection title="Queued email" icon={Mail} bodyClassName="space-y-0">
        <SettingRow
          label={SETTING_LABELS.dailySendLimit}
          description="The most queued emails that can go out in a day. Password resets and verification emails do not count. The email providers stop at their own limits first, 400 a day together unless changed, so a lower number here holds nothing back. New accounts per hour are capped at 1/24 of this number, and never below 15."
          error={form.errors.dailySendLimit}
        >
          <NumberInput
            {...SETTING_RANGES.dailySendLimit}
            inputMode="numeric"
            value={form.values.dailySendLimit}
            onChange={(event) => form.set({ dailySendLimit: event.target.value })}
            disabled={form.isSaving}
          />
        </SettingRow>
        <SettingRow
          label={`${SETTING_LABELS.retryDelayMinutes} (minutes)`}
          description="A failed email is tried again after about twice this long. Each further wait doubles, up to 2 hours."
          error={form.errors.retryDelayMinutes}
        >
          <NumberInput
            {...SETTING_RANGES.retryDelayMinutes}
            inputMode="numeric"
            value={form.values.retryDelayMinutes}
            onChange={(event) => form.set({ retryDelayMinutes: event.target.value })}
            disabled={form.isSaving}
          />
        </SettingRow>
      </AdminSection>

      <AdminSection title="Sender and email providers" icon={Send}>
        <p className="max-w-[65ch] text-sm leading-relaxed text-admin-fg-muted">
          The sender name, the address and the provider keys come from the deployment environment and
          cannot be changed here.{' '}
          <Link href="/admin/system" className="font-semibold text-admin-accent underline underline-offset-2">
            System health
          </Link>{' '}
          shows what is configured.
        </p>
      </AdminSection>
      <SettingsActions form={form} />
    </div>
  )
}
