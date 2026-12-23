'use client'

import React, { useState } from 'react'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminToggle } from '@/components/admin/ui/AdminToggle'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import type { AdminFeatureFlag } from '@/lib/admin/feature-flags'
import { apiGet, apiPatch } from '@/lib/api/client'

/**
 * The switch of one flag. Learners notice every flag listed here, so it always asks first. It
 * moves only once the server has saved the change, and after a failure it shows what the server
 * has now.
 */
export function FeatureFlagToggle({
  flag,
  name,
  onChange,
}: {
  flag: AdminFeatureFlag
  name: string
  onChange: (flag: AdminFeatureFlag) => void
}) {
  const { toast } = useAdminToast()
  const [isAsking, setIsAsking] = useState(false)
  // Fixed while the question is open, so its words do not change once the flag has.
  const [turnOn, setTurnOn] = useState(false)

  const showCurrentState = async () => {
    const result = await apiGet<{ flags: AdminFeatureFlag[] }>('/api/admin/feature-flags')
    const current = result.ok && result.data.flags.find((item) => item.key === flag.key)
    if (current) onChange(current)
  }

  const handleConfirm = async () => {
    const result = await apiPatch<{ flag: AdminFeatureFlag }>('/api/admin/feature-flags', {
      key: flag.key,
      enabled: turnOn,
    })
    if (!result.ok) {
      await showCurrentState()
      return result
    }
    onChange(result.data.flag)
    toast(`${name} is ${result.data.flag.enabled ? 'on' : 'off'}.`, 'success')
  }

  return (
    <>
      <AdminToggle
        pressed={flag.enabled}
        onPressedChange={(next) => {
          setTurnOn(next)
          setIsAsking(true)
        }}
        aria-label={name}
        aria-describedby={`flag-${flag.key}`}
      />
      <AdminConfirmDialog
        open={isAsking}
        onOpenChange={setIsAsking}
        title={`Switch ${turnOn ? 'on' : 'off'} ${name}?`}
        description={`This changes the live site for every learner. ${flag.description}`}
        confirmLabel={turnOn ? 'Switch on' : 'Switch off'}
        tone={turnOn ? 'default' : 'danger'}
        onConfirm={handleConfirm}
      />
    </>
  )
}
