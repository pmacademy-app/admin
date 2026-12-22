'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import { AdminAlert } from '@/components/admin/ui/AdminAlert'
import { AdminButton } from '@/components/admin/ui/AdminButton'
import { AdminConfirmDialog } from '@/components/admin/ui/AdminConfirmDialog'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { apiPost } from '@/lib/api/client'

interface TestCertificate {
  certificateCode: string
  verificationUrl: string
}

/** For development only. The route refuses to run anywhere else. */
export function TestCertificateSection({ userId, email }: { userId: string; email: string }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [created, setCreated] = React.useState<TestCertificate | null>(null)

  const create = async () => {
    const result = await apiPost<TestCertificate>('/api/admin/dev/generate-test-certificate', {
      targetUserId: userId,
      type: 'full_curriculum',
    })
    if (result.ok) {
      setCreated(result.data)
      router.refresh()
    }
    return result
  }

  return (
    <AdminSection
      title="Test certificate"
      description="Development only. Test certificates are marked and left out of every total."
    >
      <AdminButton size="sm" onClick={() => setOpen(true)}>
        Create test certificate
      </AdminButton>
      {created && (
        <AdminAlert
          variant="success"
          announce
          title={`Created ${created.certificateCode}`}
          description={
            <a href={created.verificationUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline">
              Open its verification page
            </a>
          }
        />
      )}
      <AdminConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Create a test certificate for ${email}?`}
        description="It is saved to this account and marked as a test. The email and the notification go to you, not to the learner."
        confirmLabel="Create"
        onConfirm={create}
      />
    </AdminSection>
  )
}
