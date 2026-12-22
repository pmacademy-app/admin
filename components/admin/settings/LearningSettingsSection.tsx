'use client'

import React from 'react'
import { Zap } from 'lucide-react'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { NumberInput } from '@/components/admin/ui/NumberInput'
import { SettingRow } from '@/components/admin/settings/SettingRow'
import { SettingsActions } from '@/components/admin/settings/SettingsActions'
import { SETTING_LABELS } from '@/components/admin/settings/setting-labels'
import type { SectionForm } from '@/components/admin/settings/use-settings-forms'
import { SETTING_RANGES } from '@/lib/admin/settings-schema'
import type { LearningSettings } from '@/lib/admin/types'

const XP_SETTINGS = [
  { key: 'xpPerLessonComplete', description: 'Once per lesson, when a learner reads it.' },
  { key: 'xpPerQuizPass', description: 'For each correct answer in a lesson quiz.' },
  { key: 'xpQuizPerfectBonus', description: 'Extra XP for getting every answer right on the first try. 0 turns it off.' },
  { key: 'xpPerFlashcardReview', description: 'For each flashcard a learner reviews.' },
  { key: 'xpPerReflection', description: 'When a learner submits a reflection.' },
  { key: 'xpPerCapstoneSubmitted', description: 'When a learner submits a capstone.' },
  { key: 'xpStreakBaseReward', description: 'Once a day, when a learner keeps the daily streak going.' },
  {
    key: 'xpReferralReward',
    description: 'For the person who invited someone, once the invited learner finishes a first lesson.',
  },
] as const satisfies ReadonlyArray<{ key: keyof LearningSettings; description: string }>

export function LearningSettingsSection({ form }: { form: SectionForm<LearningSettings> }) {
  return (
    <div className="space-y-4">
      <AdminSection
        title="XP rewards"
        description="Learners see these numbers on the site. A change counts from now on and does not touch XP they already have."
        icon={Zap}
        bodyClassName="space-y-0"
      >
        {XP_SETTINGS.map(({ key, description }) => (
          <SettingRow key={key} label={SETTING_LABELS[key]} description={description} error={form.errors[key]}>
            <NumberInput
              {...SETTING_RANGES[key]}
              inputMode="numeric"
              value={form.values[key]}
              onChange={(event) => form.set({ [key]: event.target.value })}
              disabled={form.isSaving}
            />
          </SettingRow>
        ))}
      </AdminSection>
      <SettingsActions form={form} />
    </div>
  )
}
