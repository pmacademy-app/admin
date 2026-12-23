'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Play } from 'lucide-react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { apiPost } from '@/lib/api/client'

interface QueueRun {
  state: 'finished' | 'running' | 'not_started'
  message: string
}

/**
 * Asks the learner site to send what is waiting. It does so by itself every 5 minutes, so this
 * only saves the wait.
 */
export function ProcessEmailQueueButton() {
  const router = useRouter()
  const { toast } = useAdminToast()
  const [isRunning, setIsRunning] = React.useState(false)

  const run = async () => {
    if (isRunning) return
    setIsRunning(true)
    const result = await apiPost<QueueRun>('/api/admin/emails/queue', {})
    setIsRunning(false)
    if (!result.ok) {
      toast(result.error.message, 'error')
      return
    }
    toast(result.data.message, result.data.state === 'finished' ? 'success' : 'info')
    router.refresh()
  }

  return (
    <AdminButton size="sm" icon={Play} busy={isRunning} onClick={() => void run()}>
      Process queue now
    </AdminButton>
  )
}
