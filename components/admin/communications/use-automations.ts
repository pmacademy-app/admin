'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { emailName } from '@/components/admin/communications/automation-copy'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { apiPost, type ApiResult } from '@/lib/api/client'
import type { EmailAutomationKey, EmailAutomationsState, EmailDigestSchedules } from '@/lib/notifications/automations/types'

const ROUTE = '/api/admin/emails/automations'

/** The digests have a schedule of their own that can switch them off as well. */
const SCHEDULE_OF: Partial<Record<EmailAutomationKey, keyof EmailDigestSchedules>> = {
  'learning.weekly_recap': 'weeklyRecap',
  'learning.daily_reminder': 'dailyReminder',
}

/** On means that learners really get it: for a digest both of its settings have to be on. */
export function isEmailOn({ automations, digestSchedules }: EmailAutomationsState, key: EmailAutomationKey): boolean {
  const schedule = SCHEDULE_OF[key]
  const isEnabled = Boolean(automations.find((automation) => automation.key === key)?.enabled)
  return isEnabled && (!schedule || digestSchedules[schedule].enabled)
}

/** The email settings and the ways to change them. Shows only what the server confirmed. */
export function useAutomations(loaded: EmailAutomationsState) {
  const router = useRouter()
  const { toast } = useAdminToast()
  const [saved, setSaved] = React.useState({ from: loaded, state: loaded })
  /** The switch that is being saved. */
  const [busyKey, setBusyKey] = React.useState<string | null>(null)
  // A reload of the page brings newer settings than the last answer.
  const state = saved.from === loaded ? saved.state : loaded

  const saveSwitch = async (key: EmailAutomationKey, enabled: boolean): Promise<ApiResult<unknown>> => {
    const result = await apiPost<{ state: EmailAutomationsState }>(ROUTE, {
      settingKey: 'toggle',
      payload: { automationKey: key, enabled },
    })
    if (!result.ok) return result
    const schedule = SCHEDULE_OF[key]
    if (!enabled || !schedule || result.data.state.digestSchedules[schedule].enabled) {
      setSaved({ from: loaded, state: result.data.state })
      return result
    }
    const scheduled = await apiPost<{ schedules: EmailDigestSchedules }>(`${ROUTE}/schedule`, {
      [schedule]: { enabled: true },
    })
    const digestSchedules = scheduled.ok ? scheduled.data.schedules : result.data.state.digestSchedules
    setSaved({ from: loaded, state: { ...result.data.state, digestSchedules } })
    return scheduled
  }

  const switchEmail = async (key: EmailAutomationKey, enabled: boolean) => {
    if (busyKey) return
    setBusyKey(key)
    const result = await saveSwitch(key, enabled)
    setBusyKey(null)
    if (!result.ok) toast(result.error.message, 'error')
    else toast(`${emailName(key)} is ${enabled ? 'on' : 'off. Ones still waiting in the queue are dropped'}.`, 'success')
  }

  const setPaused = async (enabled: boolean): Promise<ApiResult<unknown>> => {
    const result = await apiPost<{ state: EmailAutomationsState }>(ROUTE, {
      settingKey: 'global_pause',
      payload: { enabled },
    })
    if (result.ok) {
      setSaved({ from: loaded, state: result.data.state })
      toast(enabled ? 'Optional email is paused.' : 'Optional email is going out again.', 'success')
      router.refresh()
    }
    return result
  }

  return { state, busyKey, switchEmail, setPaused }
}
