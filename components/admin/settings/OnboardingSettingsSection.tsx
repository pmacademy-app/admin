'use client'

import React, { useState } from 'react'
import { Plus, UserCheck } from 'lucide-react'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminTabPanel, AdminTabs } from '@/components/admin/ui/AdminTabs'
import { OnboardingOptionCard } from '@/components/admin/settings/OnboardingOptionCard'
import { OnboardingPreview } from '@/components/admin/settings/OnboardingPreview'
import { SettingsActions } from '@/components/admin/settings/SettingsActions'
import { moved, newOption, optionsOf, type OptionGroup } from '@/components/admin/settings/onboarding-options'
import type { SectionForm } from '@/components/admin/settings/use-settings-forms'
import type { OnboardingFieldOption, OnboardingSettings } from '@/lib/admin/types'

const TABS_ID = 'onboarding-choices'

export function OnboardingSettingsSection({ form }: { form: SectionForm<OnboardingSettings> }) {
  const [group, setGroup] = useState<OptionGroup>('goal')
  const [addedId, setAddedId] = useState<string | null>(null)
  const goals = optionsOf(form.values, 'goal')
  const experience = optionsOf(form.values, 'experience_level')
  const options = group === 'goal' ? goals : experience

  const update = (next: OnboardingFieldOption[]) =>
    form.set({ fieldOptions: { ...form.values.fieldOptions, [group]: next } })

  const handleAdd = () => {
    const option = newOption()
    setAddedId(option.id)
    update([...options, option])
  }

  return (
    <div className="space-y-4">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <AdminSection
          title="Onboarding choices"
          description="New learners answer these two questions before they start. Changes show up for the next person who signs up."
          icon={UserCheck}
        >
          <AdminTabs
            label="Onboarding questions"
            idBase={TABS_ID}
            active={group}
            onChange={setGroup}
            tabs={[
              { id: 'goal', label: 'Goals', count: goals.length },
              { id: 'experience_level', label: 'Experience levels', count: experience.length },
            ]}
          />
          <AdminTabPanel idBase={TABS_ID} id={group} className="space-y-3">
            <ol className="space-y-3">
              {options.map((option, index) => (
                <OnboardingOptionCard
                  key={option.id}
                  option={option}
                  position={index + 1}
                  total={options.length}
                  disabled={form.isSaving}
                  autoFocus={option.id === addedId}
                  onChange={(change) =>
                    update(options.map((item, i) => (i === index ? { ...item, ...change } : item)))
                  }
                  onMove={(by) => update(moved(options, index, by))}
                  onRemove={() => update(options.filter((_, i) => i !== index))}
                />
              ))}
            </ol>
            <AdminButton icon={Plus} disabled={form.isSaving} onClick={handleAdd}>
              Add a choice
            </AdminButton>
          </AdminTabPanel>
        </AdminSection>
        <OnboardingPreview goals={goals} experience={experience} />
      </div>
      <SettingsActions form={form} />
    </div>
  )
}
